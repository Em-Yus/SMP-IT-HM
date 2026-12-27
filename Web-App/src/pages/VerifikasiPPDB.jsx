import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Users, CheckCircle, XCircle, Clock, Search, RefreshCw, FileSignature, Edit, Trash2, Save, FileDown, Printer, Loader2, Calendar } from 'lucide-react';
import Swal from 'sweetalert2';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function VerifikasiPPDB() {
  const stickyHeaderRef = useStickyPageHeader();
  const [dataPendaftar, setDataPendaftar] = useState([]);
  const [dataKelas, setDataKelas] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [sortOption, setSortOption] = useState('terbaru');
  
  // Stats
  const [stats, setStats] = useState({
    total: 0,
    lengkap: 0,
    kurang: 0,
    belum: 0
  });

  // Edit Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [editCeklis, setEditCeklis] = useState({
    formulir: false, ijazah: false, pindah: false, kk: false,
    akta: false, rapor: false, ktp: false, foto: false, pip: false
  });

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const [resPendaftar, resKelas] = await Promise.all([
        supabase.from('ppdb_pendaftar').select('*').order('created_at', { ascending: false }),
        supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true })
      ]);

      if (resPendaftar.error) throw resPendaftar.error;
      const processedData = resPendaftar.data;

      setDataPendaftar(processedData || []);
      setDataKelas(resKelas.data || []);
      
      // Calculate stats
      const lengkap = processedData.filter(d => d.status_berkas === 'Lengkap').length;
      const kurang = processedData.filter(d => d.status_berkas === 'Kurang').length;
      const belum = processedData.filter(d => d.status_berkas === 'Belum Verifikasi').length;
      
      setStats({
        total: processedData.length,
        lengkap,
        kurang,
        belum
      });
      
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data pendaftar' });
    } finally {
      setIsLoading(false);
    }
  };

  const handleAturJadwalVerifikasi = async () => {
    let current = {
      tanggal_mulai: '',
      jam_pelayanan: '08.00 – 13.00 WIB',
      lokasi: 'Ruang Panitia SPMB / Tata Usaha Sekolah',
      catatan: 'Harap membawa berkas fisik asli dan fotokopi untuk proses verifikasi dan penerbitan NIPD.',
    };

    try {
      const { data: spmbCfg, error: spmbErr } = await supabase
        .from('pengaturan_spmb')
        .select('tanggal_mulai_verifikasi, jam_pelayanan, lokasi_verifikasi, catatan_verifikasi')
        .eq('id', 1)
        .maybeSingle();
      if (!spmbErr && spmbCfg) {
        current = {
          tanggal_mulai: spmbCfg.tanggal_mulai_verifikasi || '',
          jam_pelayanan: spmbCfg.jam_pelayanan || current.jam_pelayanan,
          lokasi: spmbCfg.lokasi_verifikasi || current.lokasi,
          catatan: spmbCfg.catatan_verifikasi || current.catatan,
        };
      } else {
        const saved = localStorage.getItem('spmb_jadwal_verifikasi');
        if (saved) current = { ...current, ...JSON.parse(saved) };
      }
    } catch {
      const saved = localStorage.getItem('spmb_jadwal_verifikasi');
      if (saved) current = { ...current, ...JSON.parse(saved) };
    }

    const result = await Swal.fire({
      title: 'Atur Jadwal Mulai Verifikasi SPMB',
      html: `
        <div style="text-align:left; font-size:13px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Tanggal Mulai Verifikasi</label>
          <input id="swal-spmb-tgl" type="date" value="${current.tanggal_mulai || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Jam Pelayanan</label>
          <input id="swal-spmb-jam" type="text" value="${current.jam_pelayanan || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Lokasi Verifikasi</label>
          <input id="swal-spmb-lok" type="text" value="${current.lokasi || ''}" class="swal2-input" style="margin:0 0 12px 0; width:100%; box-sizing:border-box; height:42px;">
          <label style="font-weight:700; display:block; margin-bottom:4px;">Catatan untuk Calon Siswa</label>
          <textarea id="swal-spmb-cat" class="swal2-textarea" style="margin:0; width:100%; box-sizing:border-box; height:76px;">${current.catatan || ''}</textarea>
        </div>
      `,
      showCancelButton: true,
      confirmButtonText: 'Simpan Jadwal',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F',
      preConfirm: () => ({
        tanggal_mulai: document.getElementById('swal-spmb-tgl').value,
        jam_pelayanan: document.getElementById('swal-spmb-jam').value.trim(),
        lokasi: document.getElementById('swal-spmb-lok').value.trim(),
        catatan: document.getElementById('swal-spmb-cat').value.trim(),
      }),
    });

    if (!result.isConfirmed) return;
    const val = result.value;
    localStorage.setItem('spmb_jadwal_verifikasi', JSON.stringify(val));

    try {
      await supabase.from('pengaturan_spmb').upsert(
        {
          id: 1,
          tanggal_mulai_verifikasi: val.tanggal_mulai || null,
          jam_pelayanan: val.jam_pelayanan,
          lokasi_verifikasi: val.lokasi,
          catatan_verifikasi: val.catatan,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'id' }
      );
    } catch {
      // tetap tersimpan di localStorage jika tabel belum dibuat
    }

    Swal.fire({
      icon: 'success',
      title: 'Tersimpan',
      text: 'Jadwal mulai verifikasi SPMB berhasil diperbarui.',
      confirmButtonColor: '#1E257F',
    });
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleTerimaSiswa = async (item) => {
    if (item.status_berkas !== 'Lengkap') {
      Swal.fire({
        icon: 'warning',
        title: 'Berkas Belum Lengkap',
        text: 'Pastikan berkas fisik calon siswa sudah lengkap sebelum diterima menjadi siswa aktif.'
      });
      return;
    }

    const kelasOptions = dataKelas.map(k => `<option value="${k.nama_kelas}">${k.nama_kelas}</option>`).join('');

    const result = await Swal.fire({
      title: 'Terima Calon Siswa?',
      html: `
        <div style="text-align: left;">
          <p style="margin-bottom: 15px;">${getSapaanPegawai()} akan menerima <b>${item.nama}</b> sebagai siswa aktif.</p>
          
          <label style="font-size: 14px; font-weight: bold; color: #4b5563;">NIPD (Nomor Induk Peserta Didik)</label>
          <input id="swal-nipd-siswa" class="swal2-input" placeholder="Masukkan NIPD..." style="margin: 5px 0 15px 0; width: 100%; box-sizing: border-box; height: 45px;">

          <label style="font-size: 14px; font-weight: bold; color: #4b5563;">Pilih Kelas / Rombel</label>
          <select id="swal-kelas-siswa" class="swal2-input" style="margin: 5px 0 0 0; width: 100%; box-sizing: border-box; height: 45px;">
            <option value="">-- Pilih Kelas --</option>
            ${kelasOptions}
          </select>
        </div>
      `,
      icon: 'question',
      showCancelButton: true,
      confirmButtonColor: '#3085d6',
      cancelButtonColor: '#d33',
      confirmButtonText: 'Ya, Terima Siswa!',
      preConfirm: () => {
        const selectedKelas = document.getElementById('swal-kelas-siswa').value;
        const nipd = document.getElementById('swal-nipd-siswa').value;
        if (!nipd) {
          Swal.showValidationMessage('NIPD harus diisi!');
          return false;
        }
        if (!selectedKelas) {
          Swal.showValidationMessage(`${getSapaanPegawai()} harus memilih kelas untuk siswa ini`);
          return false;
        }
        return { kelas: selectedKelas, nipd: nipd };
      }
    });

    if (result.isConfirmed) {
      try {
        const { data: checkPendaftar, error: checkErr } = await supabase
          .from('ppdb_pendaftar')
          .select('id')
          .eq('id', item.id)
          .maybeSingle();

        if (checkErr) throw checkErr;
        
        if (!checkPendaftar) {
          Swal.fire('Gagal', 'Pendaftar ini mungkin sudah diverifikasi oleh operator lain.', 'error');
          fetchData();
          return;
        }

        const payloadSiswa = {
          nipd: result.value.nipd,
          nik: item.nik,
          nisn: item.nisn,
          nama: item.nama,
          tempat_lahir: item.tempat_lahir,
          tanggal_lahir: item.tanggal_lahir,
          jenis_kelamin: item.jenis_kelamin,
          alamat_detail: item.alamat_detail,
          rt: item.rt,
          rw: item.rw,
          desa: item.desa,
          kecamatan: item.kecamatan,
          kabupaten: item.kabupaten,
          provinsi: item.provinsi,
          wa_siswa: item.wa_siswa,
          wa_ortu: item.wa_ortu,
          kelas: result.value.kelas,
          angkatan: item.angkatan,
          tahun_ajaran: item.tahun_ajaran,
          tanggal_masuk: item.tanggal_masuk,
          status_siswa: item.status_siswa,
          sekolah_asal: item.sekolah_asal,
          nama_ayah: item.nama_ayah,
          nama_ibu: item.nama_ibu,
          nama_wali: item.nama_wali,
          foto_url: item.foto_url,
          status_keaktifan: 'Aktif'
        };

        const { error: insertErr } = await supabase
          .from('data_siswa')
          .insert([payloadSiswa]);

        if (insertErr) throw insertErr;

        // Setelah berhasil masuk ke data_siswa, hapus dari ppdb_pendaftar
        const { error: deleteErr } = await supabase
          .from('ppdb_pendaftar')
          .delete()
          .eq('id', item.id);
          
        if (deleteErr) throw deleteErr;

        Swal.fire('Berhasil!', `${item.nama} resmi menjadi siswa.`, 'success');
        fetchData();
      } catch (err) {
        console.error(err);
        let errorMessage = err.message || 'Terjadi kesalahan saat menerima siswa.';
        if (errorMessage.toLowerCase().includes('duplicate key value') || errorMessage.toLowerCase().includes('unique constraint')) {
          errorMessage = 'NIPD (Nomor Induk Peserta Didik) atau NISN ini sudah terdaftar di sistem. Data tidak boleh ganda (duplikat).';
        }
        Swal.fire('Gagal', errorMessage, 'error');
      }
    }
  };

  const handleDelete = async (id, nama) => {
    const result = await Swal.fire({
      title: 'Hapus Data?',
      text: `${getSapaanPegawai()} yakin ingin menghapus data pendaftaran ${nama}? Tindakan ini tidak dapat dibatalkan.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#d33',
      cancelButtonColor: '#3085d6',
      confirmButtonText: 'Ya, Hapus!'
    });

    if (result.isConfirmed) {
      try {
        const { error } = await supabase.from('ppdb_pendaftar').delete().eq('id', id);
        if (error) throw error;
        Swal.fire('Terhapus!', 'Data pendaftar telah dihapus.', 'success');
        fetchData();
      } catch (err) {
        console.error(err);
        Swal.fire('Gagal', 'Terjadi kesalahan saat menghapus data.', 'error');
      }
    }
  };

  const openEditModal = (item) => {
    setSelectedItem(item);
    setEditCeklis({
      formulir: item.ceklis_formulir === 'Ada',
      ijazah: item.ceklis_ijazah === 'Ada',
      pindah: item.ceklis_pindah === 'Ada',
      kk: item.ceklis_kk === 'Ada',
      akta: item.ceklis_akta === 'Ada',
      rapor: item.ceklis_rapor === 'Ada',
      ktp: item.ceklis_ktp === 'Ada',
      foto: item.ceklis_foto === 'Ada',
      pip: item.ceklis_pip === 'Ada'
    });
    setIsModalOpen(true);
  };

  const handleCeklisChange = (e) => {
    const { name, checked } = e.target;
    setEditCeklis(prev => ({ ...prev, [name]: checked }));
  };

  const saveVerifikasi = async () => {
    setIsLoading(true);
    try {
      const isLengkap = editCeklis.formulir && (editCeklis.ijazah || editCeklis.pindah) && editCeklis.kk && editCeklis.akta;
      const kesimpulanStatus = isLengkap ? "Lengkap" : "Kurang";

      const payload = {
        status_berkas: kesimpulanStatus,
        ceklis_formulir: editCeklis.formulir ? "Ada" : "Tidak",
        ceklis_ijazah: editCeklis.ijazah ? "Ada" : "Tidak",
        ceklis_pindah: editCeklis.pindah ? "Ada" : "Tidak",
        ceklis_kk: editCeklis.kk ? "Ada" : "Tidak",
        ceklis_akta: editCeklis.akta ? "Ada" : "Tidak",
        ceklis_rapor: editCeklis.rapor ? "Ada" : "Tidak",
        ceklis_ktp: editCeklis.ktp ? "Ada" : "Tidak",
        ceklis_foto: editCeklis.foto ? "Ada" : "Tidak",
        ceklis_pip: editCeklis.pip ? "Ada" : "Tidak"
      };

      const { error } = await supabase.from('ppdb_pendaftar').update(payload).eq('id', selectedItem.id);
      if (error) throw error;

      Swal.fire('Tersimpan', 'Verifikasi berkas berhasil diperbarui.', 'success');
      setIsModalOpen(false);
      fetchData();
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal', 'Terjadi kesalahan saat menyimpan verifikasi.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleExportExcel = () => {
    if (typeof window.XLSX === 'undefined') {
      Swal.fire('Error', `Library Excel (XLSX) gagal dimuat. Pastikan ${getSapaanPegawai()} terhubung ke internet.`, 'error');
      return;
    }

    if (dataPendaftar.length === 0) {
      Swal.fire('Kosong', 'Tidak ada data pendaftar untuk diekspor.', 'warning');
      return;
    }

    const excelData = dataPendaftar.map((p, index) => ({
      'No': index + 1,
      'Nama Calon Siswa': p.nama,
      'NIK': p.nik || '-',
      'NISN': p.nisn || '-',
      'Jenis Kelamin': p.jenis_kelamin === 'L' ? 'Laki-laki' : p.jenis_kelamin === 'P' ? 'Perempuan' : p.jenis_kelamin,
      'Tanggal Lahir': p.tanggal_lahir,
      'Asal Sekolah': p.sekolah_asal || '-',
      'Nama Ayah': p.nama_ayah || '-',
      'Nama Ibu': p.nama_ibu || '-',
      'No. WA Ortu': p.wa_ortu || '-',
      'Tanggal Daftar': new Date(p.created_at).toLocaleDateString('id-ID'),
      'Status Verifikasi': p.status_berkas || 'Belum Verifikasi',
      'Formulir': p.ceklis_formulir || 'Tidak',
      'Ijazah/SKL': p.ceklis_ijazah || 'Tidak',
      'Srt Pindah': p.ceklis_pindah || 'Tidak',
      'Kartu Keluarga': p.ceklis_kk || 'Tidak',
      'Akta Kelahiran': p.ceklis_akta || 'Tidak',
      'Rapor': p.ceklis_rapor || 'Tidak',
      'KTP Ortu': p.ceklis_ktp || 'Tidak',
      'Pas Foto': p.ceklis_foto || 'Tidak',
      'KIP/PIP': p.ceklis_pip || 'Tidak'
    }));

    const worksheet = window.XLSX.utils.json_to_sheet(excelData);
    const workbook = window.XLSX.utils.book_new();
    window.XLSX.utils.book_append_sheet(workbook, worksheet, "Data Pendaftar PPDB");
    window.XLSX.writeFile(workbook, "Verifikasi_Berkas_PPDB.xlsx");
  };

  const handleCetak = () => {
    window.print();
  };

  let filteredData = dataPendaftar.filter(item => 
    item.nama?.toLowerCase().includes(searchTerm.toLowerCase()) || 
    item.nisn?.includes(searchTerm)
  );

  filteredData = filteredData.sort((a, b) => {
    if (sortOption === 'nama-asc') {
      return (a.nama || '').localeCompare(b.nama || '');
    } else if (sortOption === 'nama-desc') {
      return (b.nama || '').localeCompare(a.nama || '');
    } else if (sortOption === 'terlama') {
      return new Date(a.created_at) - new Date(b.created_at);
    } else {
      // default 'terbaru'
      return new Date(b.created_at) - new Date(a.created_at);
    }
  });

  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileSignature size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                Verifikasi Berkas Fisik PPDB
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5">
                Kelola dan pastikan kelengkapan dokumen siswa baru & pindahan.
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
              onClick={handleAturJadwalVerifikasi}
              className="bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 hover:text-primary px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs"
            >
              <Calendar size={14} /> Jadwal Verifikasi
            </button>
            <button
              onClick={handleExportExcel}
              className="bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 px-4 py-2.5 rounded-[10px] font-bold transition flex items-center gap-1.5 text-xs"
            >
              <FileDown size={14} /> Ekspor Excel
            </button>
            <button
              onClick={handleCetak}
              className="bg-primary hover:bg-primary/90 text-white px-4 py-2.5 rounded-[10px] font-bold shadow-sm transition flex items-center gap-1.5 text-xs"
            >
              <Printer size={14} /> Cetak
            </button>
          </div>
        </div>
      </header>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex justify-between items-center gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Total Pendaftar</p>
            <h3 className="text-2xl font-extrabold text-primary tabular-nums mt-1">{stats.total}</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Users size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex justify-between items-center gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Sudah Lengkap</p>
            <h3 className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">{stats.lengkap}</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <CheckCircle size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex justify-between items-center gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Belum Lengkap</p>
            <h3 className="text-2xl font-extrabold text-red-700 tabular-nums mt-1">{stats.kurang}</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <XCircle size={20} />
          </div>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-sm flex justify-between items-center gap-3">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">Belum Verifikasi</p>
            <h3 className="text-2xl font-extrabold text-amber-800 tabular-nums mt-1">{stats.belum}</h3>
          </div>
          <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
            <Clock size={20} />
          </div>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="bg-white p-4 rounded-2xl shadow-sm border border-gray-200 flex flex-col md:flex-row gap-3 justify-between items-center print:hidden">
        <div className="flex-1 w-full relative">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Cari nama atau NISN calon siswa..."
            className="w-full pl-10 pr-4 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white outline-none text-sm font-medium transition text-gray-800"
          />
        </div>
        <div className="w-full md:w-auto">
          <select
            value={sortOption}
            onChange={(e) => setSortOption(e.target.value)}
            className="w-full md:w-auto px-3.5 py-2 bg-gray-50 border border-gray-200 rounded-xl focus:ring-2 focus:ring-primary focus:bg-white outline-none text-sm font-semibold transition text-gray-700 cursor-pointer"
          >
            <option value="terbaru">Terbaru</option>
            <option value="terlama">Terlama</option>
            <option value="nama-asc">Nama (A - Z)</option>
            <option value="nama-desc">Nama (Z - A)</option>
          </select>
        </div>
      </div>

      {/* Table (Pola 1 Sticky Header) */}
      <div className="bg-white rounded-2xl shadow-sm border border-gray-200 overflow-clip">
        <table className="w-full border-separate border-spacing-0 text-xs">
          <thead className="sticky-page-thead bg-primary text-white">
            <tr>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Lengkap & NISN</th>
              <th className="px-3 py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Asal Sekolah</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Formulir Pendaftaran">FMR</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Ijazah / SKL">IJZ</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Surat Pindah">PND</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Kartu Keluarga">KK</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Akta Kelahiran">AKT</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Rapor">RPR</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="KTP Orang Tua">KTP</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="Pas Foto">FTO</th>
              <th className="px-2 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40" title="KIP / PIP / KKS">PIP</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Status</th>
              <th className="px-3 py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40 print:hidden">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-xs">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <tr key={i}>
                  <td className="px-3 py-3.5"><div className="h-4 w-36 bg-gray-200 rounded animate-pulse" /></td>
                  <td className="px-3 py-3.5"><div className="h-4 w-28 bg-gray-200 rounded animate-pulse" /></td>
                  {Array.from({ length: 9 }).map((__, j) => (
                    <td key={j} className="px-2 py-3.5 text-center"><div className="h-4 w-4 bg-gray-200 rounded animate-pulse mx-auto" /></td>
                  ))}
                  <td className="px-3 py-3.5 text-center"><div className="h-5 w-20 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                  <td className="px-3 py-3.5 text-center print:hidden"><div className="h-7 w-32 bg-gray-200 rounded-lg animate-pulse mx-auto" /></td>
                </tr>
              ))
            ) : filteredData.length === 0 ? (
              <tr>
                <td colSpan="13" className="px-6 py-12 text-center text-gray-500 font-medium text-sm">
                  Tidak ada data pendaftar.
                </td>
              </tr>
            ) : (
              filteredData.map((item, idx) => (
                <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                  <td className="px-3 py-3">
                    <div className="font-bold text-gray-800">{item.nama}</div>
                    <div className="text-[11px] text-gray-500">{item.nisn || '-'}</div>
                  </td>
                  <td className="px-3 py-3 text-gray-600">{item.sekolah_asal || '-'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_formulir === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_ijazah === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_pindah === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_kk === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_akta === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_rapor === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_ktp === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_foto === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-2 py-3 text-center">{item.ceklis_pip === 'Ada' ? '✅' : '❌'}</td>
                  <td className="px-3 py-3 text-center">
                    <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${
                      item.status_berkas === 'Lengkap'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : item.status_berkas === 'Kurang'
                          ? 'bg-red-50 text-red-700 border-red-200'
                          : 'bg-amber-50 text-amber-800 border-amber-200'
                    }`}>
                      {item.status_berkas || 'Belum Verifikasi'}
                    </span>
                  </td>
                  <td className="px-3 py-3 print:hidden">
                    <div className="flex items-center justify-center gap-1.5 flex-wrap">
                      <button
                        onClick={() => openEditModal(item)}
                        className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-indigo-200 hover:border-transparent"
                        title="Verifikasi Ulang"
                      >
                        <Edit size={13} /> Verif
                      </button>

                      {item.status_berkas === 'Lengkap' && (
                        <button
                          onClick={() => handleTerimaSiswa(item)}
                          className="text-emerald-700 hover:text-white hover:bg-emerald-600 font-bold bg-emerald-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-emerald-200 hover:border-transparent"
                          title="Terima sebagai Siswa Aktif"
                        >
                          <CheckCircle size={13} /> Terima
                        </button>
                      )}

                      <button
                        onClick={() => handleDelete(item.id, item.nama)}
                        className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 text-xs border border-red-200 hover:border-transparent"
                        title="Hapus Data"
                      >
                        <Trash2 size={13} /> Hapus
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Edit Modal */}
      {isModalOpen && selectedItem && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md overflow-hidden flex flex-col max-h-[90vh]">
            <div className="p-4 border-b border-gray-200 bg-gray-50 flex justify-between items-center shrink-0">
              <h3 className="font-bold text-primary">Verifikasi Berkas Susulan</h3>
              <button onClick={() => setIsModalOpen(false)} disabled={isLoading} className="text-gray-400 hover:text-gray-600 disabled:opacity-50">
                <XCircle size={22} />
              </button>
            </div>
            
            <div className="p-4 overflow-y-auto flex-1">
              <p className="text-sm text-gray-600 mb-4">Centang dokumen yang diserahkan oleh <strong className="text-gray-900">{selectedItem.nama}</strong>:</p>
              
              <div className="space-y-2.5">
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="formulir" checked={editCeklis.formulir} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Formulir Pendaftaran <span className="text-red-500">*</span></span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="ijazah" checked={editCeklis.ijazah} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Ijazah / SKL <span className="text-red-500">*</span></span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="pindah" checked={editCeklis.pindah} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Surat Pindah Mutasi <span className="text-red-500">*</span></span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="kk" checked={editCeklis.kk} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">FC Kartu Keluarga <span className="text-red-500">*</span></span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="akta" checked={editCeklis.akta} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">FC Akta Kelahiran <span className="text-red-500">*</span></span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="rapor" checked={editCeklis.rapor} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Rapor Sekolah</span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="ktp" checked={editCeklis.ktp} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">FC KTP Orang Tua</span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="foto" checked={editCeklis.foto} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Pas Foto 3x4</span>
                </label>
                <label className="flex items-center space-x-3 p-3 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50">
                  <input type="checkbox" name="pip" checked={editCeklis.pip} onChange={handleCeklisChange} className="w-4 h-4 text-primary rounded focus:ring-primary" />
                  <span className="text-sm font-medium">Buku/Kartu PIP</span>
                </label>
              </div>
            </div>
            
            <div className="p-4 border-t border-gray-100 flex justify-end gap-2 shrink-0">
              <button
                onClick={() => setIsModalOpen(false)}
                disabled={isLoading}
                className="px-4 py-2 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 transition disabled:opacity-50"
              >
                Batal
              </button>
              <button
                onClick={saveVerifikasi}
                disabled={isLoading}
                className="bg-primary hover:bg-primary/90 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition disabled:opacity-50"
              >
                {isLoading ? (
                  <><Loader2 size={14} className="animate-spin" /> Menyimpan...</>
                ) : (
                  <><Save size={14} /> Simpan Perubahan</>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
