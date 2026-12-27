import { useState, useEffect } from 'react';
import { supabase } from '../services/supabaseClient';
import { Printer, Search, UserCheck, ArrowRightLeft, FileSignature, GraduationCap, Mail, Plus, RefreshCw, ArrowLeft, Trash2, Edit, Save } from 'lucide-react';
import Swal from 'sweetalert2';
import { useLocation, useNavigate } from 'react-router-dom';
import KopSurat from '../components/KopSurat';
import { getSapaanPegawai } from '../utils/sapaanHelper';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

export default function SuratKesiswaan() {
  const stickyHeaderRef = useStickyPageHeader();
  const location = useLocation();
  const navigate = useNavigate();

  const [dataLembaga, setDataLembaga] = useState(null);
  const [isCreating, setIsCreating] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [dataSurat, setDataSurat] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  const [currentTab, setCurrentTab] = useState('penerimaan');
  const [selectedSiswa, setSelectedSiswa] = useState(null);

  // Form State - Surat
  const [noSurat, setNoSurat] = useState('');
  const [tglSurat, setTglSurat] = useState(new Date().toISOString().split('T')[0]);
  const [nextNumber, setNextNumber] = useState(1);

  // Form State - Penerimaan
  const [penerimaanAsal, setPenerimaanAsal] = useState('');
  const [penerimaanNoSuratAsal, setPenerimaanNoSuratAsal] = useState('');
  const [penerimaanTglSuratAsal, setPenerimaanTglSuratAsal] = useState('');

  // Form State - Pindah
  const [pindahTujuan, setPindahTujuan] = useState('');
  const [pindahAlamatTujuan, setPindahAlamatTujuan] = useState('');
  const [pindahAlasan, setPindahAlasan] = useState('');

  // Form State - Kelulusan
  const [lulusTahunAjaran, setLulusTahunAjaran] = useState(() => {
    const y = new Date().getFullYear();
    return `${y-1}/${y}`;
  });
  const [daftarSiswaLulus, setDaftarSiswaLulus] = useState([]);

  // Options State
  const [daftarKelas, setDaftarKelas] = useState([]);
  const [filterKelas, setFilterKelas] = useState('');
  const [daftarSiswaKelas, setDaftarSiswaKelas] = useState([]);
  const [selectSiswaIdx, setSelectSiswaIdx] = useState('');

  // Search state
  const [searchKeyword, setSearchKeyword] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);

  const fetchTableData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('data_surat')
        .select('*')
        .in('jenis_surat', ['PENERIMAAN', 'PINDAH', 'KELULUSAN'])
        .order('created_at', { ascending: false });

      if (error) throw error;
      
      // Ambil data siswa untuk mapping nama
      const { data: dataSiswa } = await supabase.from('data_siswa').select('nipd, nama, id');
      const mapSiswa = {};
      if (dataSiswa) {
        dataSiswa.forEach(s => {
          if (s.nipd) mapSiswa[s.nipd] = s.nama;
          mapSiswa[s.id] = s.nama;
        });
      }
      
      const mappedData = (data || []).map(item => ({
        ...item,
        nama_siswa: mapSiswa[item.nipd] || item.nipd || '-'
      }));

      setDataSurat(mappedData);
    } catch (err) {
      console.error(err);
      setDataSurat([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const fetchLembaga = async () => {
      const { data } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
      if (data) setDataLembaga(data);
    };
    fetchLembaga();
    fetchTableData();
    fetchKelas();
  }, []);

  useEffect(() => {
    // Check if navigated from DataSiswa with pindah state
    if (location.state && location.state.type === 'pindah' && location.state.siswa) {
      setIsCreating(true);
      setCurrentTab('pindah');
      const siswa = location.state.siswa;
      setSelectedSiswa(siswa);

      if (siswa.kelas) {
        setFilterKelas(siswa.kelas);
        loadSiswaKelas(siswa.kelas).then(data => {
          const idx = data.findIndex(s => s.nipd === siswa.nipd);
          if (idx !== -1) setSelectSiswaIdx(idx);
        });
      }
      generateNomorSurat('pindah');

      // Bersihkan state agar tidak langsung isCreating jika direfresh
      navigate(location.pathname, { replace: true, state: {} });
    }
  }, [location.state]);

  // Effect untuk Kelulusan Masal
  useEffect(() => {
    if (currentTab === 'lulus' && !editingId) {
      const fetchLulus = async () => {
        let query = supabase.from('data_siswa').select('*').eq('status_keaktifan', 'Aktif');
        if (filterKelas && filterKelas !== 'Semua') {
          query = query.eq('kelas', filterKelas);
        } else {
          // Asumsi kelas 9 berawalan IX atau 9, tapi untuk amannya ambil semua atau yang difilter.
          // Secara default tampilkan yang kelasnya mengandung 'IX' atau '9'
          query = query.or('kelas.ilike.IX%,kelas.ilike.9%');
        }
        const { data } = await query.order('nama');
        setDaftarSiswaLulus(data || []);
      };
      fetchLulus();
    }
  }, [filterKelas, currentTab, editingId]);

  const fetchKelas = async () => {
    const { data } = await supabase.from('data_kelas').select('nama_kelas').neq('nama_kelas', 'Calon Siswa').order('nama_kelas');
    if (data) setDaftarKelas(data);
  };

  const getLatestNomorSurat = async (year) => {
    const { data } = await supabase
      .from('data_surat')
      .select('nomor_urut')
      .eq('tahun', year)
      .not('nomor_urut', 'is', null)
      .order('nomor_urut', { ascending: false })
      .limit(1);
    
    if (data && data.length > 0 && data[0].nomor_urut) {
      return data[0].nomor_urut + 1;
    }
    return 1;
  };

  const generateNomorSurat = async (tab) => {
    const year = new Date().getFullYear();
    const code = tab === 'penerimaan' ? 'PPDB' : tab === 'pindah' ? 'KS' : 'SKL';

    try {
      const nextNum = await getLatestNomorSurat(year);
      setNextNumber(nextNum);
      const formattedNum = String(nextNum).padStart(3, '0');
      const fullNo = `421.3/${formattedNum}/SMP-HM/${code}/${year}`;
      setNoSurat(fullNo);
    } catch (e) {
      console.error(e);
    }
  };

  const handleTabSwitch = (tab) => {
    setCurrentTab(tab);
    setSelectedSiswa(null);
    setSearchKeyword('');
    setFilterKelas('');
    setSelectSiswaIdx('');
    generateNomorSurat(tab);
  };

  const handleSearchSiswa = async (e) => {
    const keyword = e.target.value;
    setSearchKeyword(keyword);
    if (keyword.length < 2) {
      setSearchResults([]);
      setShowSearchDropdown(false);
      return;
    }

    if (currentTab === 'penerimaan') {
      const { data } = await supabase
        .from('ppdb_pendaftar')
        .select('*')
        .or(`nama.ilike.%${keyword}%,nisn.ilike.%${keyword}%,nik.ilike.%${keyword}%`)
        .order('created_at', { ascending: false })
        .limit(10);
      setSearchResults(data || []);
      setShowSearchDropdown(true);
      return;
    }

    const { data } = await supabase
      .from('data_siswa')
      .select('*')
      .eq('status_keaktifan', 'Aktif')
      .or(`nama.ilike.%${keyword}%,nisn.ilike.%${keyword}%`)
      .limit(10);
    setSearchResults(data || []);
    setShowSearchDropdown(true);
  };

  const selectSiswaFromSearch = (s) => {
    setSelectedSiswa(s);
    setSearchKeyword(s.nama);
    if (currentTab === 'penerimaan' && s.sekolah_asal && !penerimaanAsal) {
      setPenerimaanAsal(s.sekolah_asal);
    }
    setShowSearchDropdown(false);
  };

  const loadSiswaKelas = async (kelas) => {
    if (!kelas) {
      setDaftarSiswaKelas([]);
      return [];
    }
    const { data } = await supabase.from('data_siswa').select('*').eq('status_keaktifan', 'Aktif').eq('kelas', kelas).order('nama');
    const result = data || [];
    setDaftarSiswaKelas(result);
    return result;
  };

  const handleFilterKelasChange = async (e) => {
    const kls = e.target.value;
    setFilterKelas(kls);
    setSelectSiswaIdx('');
    setSelectedSiswa(null);
    await loadSiswaKelas(kls);
  };

  const handleSelectSiswaPindah = (e) => {
    const idx = e.target.value;
    setSelectSiswaIdx(idx);
    if (idx !== '') {
      setSelectedSiswa(daftarSiswaKelas[idx]);
    } else {
      setSelectedSiswa(null);
    }
  };

  const handleEditCetak = async (item) => {
    setIsLoading(true);
    try {
      let siswaData = null;
      if (item.nipd) {
        const { data: sData } = await supabase.from('data_siswa').select('*').eq('nipd', item.nipd).maybeSingle();
        siswaData = sData;
      }
      
      const tab = item.jenis_surat === 'PENERIMAAN' ? 'penerimaan' : item.jenis_surat === 'PINDAH' ? 'pindah' : 'lulus';
      setCurrentTab(tab);
      setSelectedSiswa(siswaData);
      setEditingId(item.id);
      
      setNoSurat(item.meta_data?.no_surat || '');
      setTglSurat(item.meta_data?.tgl_surat || new Date().toISOString().split('T')[0]);
      
      if (tab === 'penerimaan') {
        setPenerimaanAsal(item.meta_data?.detail?.asal || '');
        setPenerimaanNoSuratAsal(item.meta_data?.detail?.no_asal || '');
        setPenerimaanTglSuratAsal(item.meta_data?.detail?.tgl_asal || '');
      } else if (tab === 'pindah') {
        setPindahTujuan(item.meta_data?.detail?.tujuan || '');
        setPindahAlasan(item.meta_data?.detail?.alasan || '');
      } else {
        setLulusTahunAjaran(item.meta_data?.detail?.tahun_ajaran || '');
      }
      
      setIsCreating(true);
    } catch(e) {
      console.error(e);
      Swal.fire('Error', 'Gagal memuat data surat.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const prosesKelulusanMasal = async () => {
    if (daftarSiswaLulus.length === 0) {
      Swal.fire('Peringatan', 'Tidak ada siswa aktif yang ditemukan untuk kelas ini.', 'warning');
      return;
    }

    Swal.fire({
      title: 'Konfirmasi Kelulusan',
      text: `${getSapaanPegawai()} akan meluluskan ${daftarSiswaLulus.length} siswa dan membuatkan ${daftarSiswaLulus.length} Surat Keterangan Lulus (SKL). Lanjutkan?`,
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Ya, Luluskan!',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#1E257F'
    }).then(async (result) => {
      if (result.isConfirmed) {
        try {
          Swal.fire({ title: 'Memproses...', text: 'Mohon tunggu, sedang men-generate surat dan mengupdate status.', allowOutsideClick: false, didOpen: () => { Swal.showLoading() } });

          const year = new Date().getFullYear();
          let currentNum = await getLatestNomorSurat(year);
          
          const lettersToInsert = daftarSiswaLulus.map((siswa, idx) => {
            const formattedNum = String(currentNum + idx).padStart(3, '0');
            const generatedNoSurat = `421.3/${formattedNum}/SMP-HM/SKL/${year}`;
            return {
              jenis_surat: 'KELULUSAN',
              nomor_urut: currentNum + idx,
              tahun: year,
              nipd: siswa.nipd || siswa.id,
              meta_data: {
                no_surat: generatedNoSurat,
                tgl_surat: tglSurat,
                detail: {
                  tahun_ajaran: lulusTahunAjaran
                }
              }
            };
          });

          // 1. Bulk Insert Letters
          const { error: errInsert } = await supabase.from('data_surat').insert(lettersToInsert);
          if (errInsert) throw errInsert;

          // 2. Bulk Update Siswa Status
          const studentIds = daftarSiswaLulus.map(s => s.id);
          // Supabase JS doesn't support bulk update with array in a single simple query via .update().in(), 
          // wait, actually .update().in('id', array) IS supported in PostgREST!
          const { error: errUpdate } = await supabase
            .from('data_siswa')
            .update({ status_keaktifan: 'Lulus', tanggal_non_aktif: tglSurat })
            .in('id', studentIds);
            
          if (errUpdate) throw errUpdate;

          Swal.fire('Berhasil!', `${daftarSiswaLulus.length} SKL berhasil dibuat dan status siswa menjadi Lulus.`, 'success');
          resetForm();
        } catch (e) {
          console.error(e);
          Swal.fire('Error', 'Terjadi kesalahan saat memproses kelulusan masal.', 'error');
        }
      }
    });
  };

  const simpanDanCetak = async () => {
    if (!selectedSiswa) {
      Swal.fire('Peringatan', 'Pilih siswa terlebih dahulu!', 'warning');
      return;
    }

    const year = new Date().getFullYear();
    const jenis = currentTab === 'penerimaan' ? 'PENERIMAAN' : currentTab === 'pindah' ? 'PINDAH' : 'KELULUSAN';

    try {
      Swal.fire({ title: 'Memproses...', allowOutsideClick: false, didOpen: () => { Swal.showLoading() } });

      if (!editingId) {
        if (currentTab === 'lulus') {
            Swal.fire('Peringatan', 'Gunakan tombol Proses Kelulusan Masal.', 'warning');
            return;
        }

        const latestNumber = await getLatestNomorSurat(year);
        const code = currentTab === 'penerimaan' ? 'PPDB' : currentTab === 'pindah' ? 'KS' : 'SKL';
        const formattedNum = String(latestNumber).padStart(3, '0');
        const generatedNoSurat = `421.3/${formattedNum}/SMP-HM/${code}/${year}`;

        const { error } = await supabase
          .from('data_surat')
          .insert([{
            jenis_surat: jenis,
            nomor_urut: latestNumber,
            tahun: year,
            nipd: selectedSiswa.nipd || selectedSiswa.id,
            meta_data: {
              no_surat: generatedNoSurat,
              tgl_surat: tglSurat,
              detail: currentTab === 'penerimaan' ? {
                asal: penerimaanAsal,
                no_asal: penerimaanNoSuratAsal,
                tgl_asal: penerimaanTglSuratAsal
              } : {
                tujuan: pindahTujuan,
                alasan: pindahAlasan
              }
            }
          }]);

        if (error) throw error;

        if (currentTab === 'pindah' && selectedSiswa.id) {
          const { error: errUpdate } = await supabase
            .from('data_siswa')
            .update({ tanggal_non_aktif: tglSurat, status_keaktifan: 'Pindah' })
            .eq('id', selectedSiswa.id);
          if (errUpdate) console.warn('Gagal update status siswa:', errUpdate.message);
        }
      } else {
        // Mode Update / Cetak Ulang
        const { error } = await supabase
          .from('data_surat')
          .update({
            meta_data: {
              no_surat: noSurat,
              tgl_surat: tglSurat,
              detail: currentTab === 'penerimaan' ? {
                asal: penerimaanAsal,
                no_asal: penerimaanNoSuratAsal,
                tgl_asal: penerimaanTglSuratAsal
              } : currentTab === 'pindah' ? {
                tujuan: pindahTujuan,
                alasan: pindahAlasan
              } : {
                tahun_ajaran: lulusTahunAjaran
              }
            }
          })
          .eq('id', editingId);
          
        if (error) throw error;
      }

      Swal.close();

      executePrint();

    } catch (e) {
      console.error(e);
      Swal.fire('Error', 'Gagal menyimpan nomor surat: ' + e.message, 'error');
    }
  };

  const simpanSaja = async () => {
    if (!selectedSiswa) {
      Swal.fire('Peringatan', 'Pilih siswa terlebih dahulu!', 'warning');
      return;
    }

    const year = new Date().getFullYear();
    const jenis = currentTab === 'penerimaan' ? 'PENERIMAAN' : currentTab === 'pindah' ? 'PINDAH' : 'KELULUSAN';

    try {
      Swal.fire({ title: 'Menyimpan...', allowOutsideClick: false, didOpen: () => { Swal.showLoading() } });

      if (!editingId) {
        if (currentTab === 'lulus') {
            Swal.fire('Peringatan', 'Gunakan tombol Proses Kelulusan Masal.', 'warning');
            return;
        }

        const latestNumber = await getLatestNomorSurat(year);
        const code = currentTab === 'penerimaan' ? 'PPDB' : currentTab === 'pindah' ? 'KS' : 'SKL';
        const formattedNum = String(latestNumber).padStart(3, '0');
        const generatedNoSurat = `421.3/${formattedNum}/SMP-HM/${code}/${year}`;

        const { error } = await supabase
          .from('data_surat')
          .insert([{
            jenis_surat: jenis,
            nomor_urut: latestNumber,
            tahun: year,
            nipd: selectedSiswa.nipd || selectedSiswa.id,
            meta_data: {
              no_surat: generatedNoSurat,
              tgl_surat: tglSurat,
              detail: currentTab === 'penerimaan' ? {
                asal: penerimaanAsal,
                no_asal: penerimaanNoSuratAsal,
                tgl_asal: penerimaanTglSuratAsal
              } : {
                tujuan: pindahTujuan,
                alasan: pindahAlasan
              }
            }
          }]);

        if (error) throw error;

        if (currentTab === 'pindah' && selectedSiswa.id) {
          const { error: errUpdate } = await supabase
            .from('data_siswa')
            .update({ tanggal_non_aktif: tglSurat, status_keaktifan: 'Pindah' })
            .eq('id', selectedSiswa.id);
        }
      } else {
        const { error } = await supabase
          .from('data_surat')
          .update({
            meta_data: {
              no_surat: noSurat,
              tgl_surat: tglSurat,
              detail: currentTab === 'penerimaan' ? {
                asal: penerimaanAsal,
                no_asal: penerimaanNoSuratAsal,
                tgl_asal: penerimaanTglSuratAsal
              } : currentTab === 'pindah' ? {
                tujuan: pindahTujuan,
                alasan: pindahAlasan
              } : {
                tahun_ajaran: lulusTahunAjaran
              }
            }
          })
          .eq('id', editingId);
          
        if (error) throw error;
      }

      Swal.fire('Berhasil!', 'Data surat berhasil disimpan.', 'success');
      resetForm();

    } catch (e) {
      console.error(e);
      Swal.fire('Error', 'Gagal menyimpan surat: ' + e.message, 'error');
    }
  };

  const handleDelete = async (id) => {
    Swal.fire({
      title: 'Hapus Surat?',
      text: 'Data surat ini akan dihapus secara permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#d33'
    }).then(async (result) => {
      if (result.isConfirmed) {
        const { error } = await supabase.from('data_surat').delete().eq('id', id);
        if (!error) {
          Swal.fire('Terhapus!', 'Data surat telah dihapus.', 'success');
          fetchTableData();
        } else {
          Swal.fire('Gagal!', 'Terjadi kesalahan saat menghapus.', 'error');
        }
      }
    });
  };

  const executePrint = () => {
    const printArea = document.getElementById('printableArea');
    const rootArea = document.getElementById('root');
    
    if (!printArea || !rootArea) {
      window.print();
      resetForm();
      return;
    }

    // Save original position
    const parent = printArea.parentNode;
    const nextSibling = printArea.nextSibling;
    
    // Move to body and hide root
    document.body.appendChild(printArea);
    rootArea.style.display = 'none';
    
    const cleanup = () => {
      rootArea.style.display = '';
      if (nextSibling) {
        parent.insertBefore(printArea, nextSibling);
      } else {
        parent.appendChild(printArea);
      }
      window.removeEventListener('afterprint', cleanup);
      resetForm();
    };
    
    window.addEventListener('afterprint', cleanup);
    
    setTimeout(() => {
      window.print();
    }, 50);
  };

  const resetForm = () => {
    fetchTableData();
    generateNomorSurat(currentTab);
    setIsCreating(false);
    setEditingId(null);
  };

  // Rendering Helpers
  const renderTglLahirSiswa = () => {
    if (!selectedSiswa || !selectedSiswa.tanggal_lahir) return '-';
    const d = new Date(selectedSiswa.tanggal_lahir);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return `${d.getDate().toString().padStart(2, '0')} ${months[d.getMonth()]} ${d.getFullYear()}`;
  };

  const renderKelasTingkat = () => {
    if (!selectedSiswa || !selectedSiswa.kelas) return '-';
    let k = String(selectedSiswa.kelas).toUpperCase();
    let tingkat = '';
    if (k.includes('VIII') || k.includes('8')) tingkat = 'Delapan';
    else if (k.includes('VII') || k.includes('7')) tingkat = 'Tujuh';
    else if (k.includes('IX') || k.includes('9')) tingkat = 'Sembilan';
    return `${selectedSiswa.kelas} (${tingkat})`;
  };

  const renderOrtu = () => {
    if (!selectedSiswa) return '-';
    return selectedSiswa.nama_ayah || selectedSiswa.nama_ibu || selectedSiswa.nama_wali || '-';
  };

  const renderAlamat = () => {
    if (!selectedSiswa) return '-';
    const parts = [];
    if (selectedSiswa.alamat_detail) parts.push(selectedSiswa.alamat_detail);
    if (selectedSiswa.rt && selectedSiswa.rw) parts.push(`RT ${String(selectedSiswa.rt).padStart(3, '0')} RW ${String(selectedSiswa.rw).padStart(3, '0')}`);
    if (selectedSiswa.desa) parts.push(`Desa ${selectedSiswa.desa}`);
    if (selectedSiswa.kecamatan) parts.push(`Kecamatan ${selectedSiswa.kecamatan}`);
    if (selectedSiswa.kabupaten) parts.push(`Kabupaten ${selectedSiswa.kabupaten}`);
    return parts.length > 0 ? parts.join(', ') : '-';
  };

  const renderTglSuratFormatted = () => {
    if (!tglSurat) return '...................';
    const d = new Date(tglSurat);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  };

  // ==== TAMPILAN TABLE (ARCHIVE) ====
  if (!isCreating) {
    return (
      <div className="space-y-[26px]">
        {/* Sticky Page Header */}
        <header
          ref={stickyHeaderRef}
          className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
        >
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
            <div className="flex items-center gap-[10px] min-w-0">
              <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <Mail size={20} />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                  Surat Kesiswaan
                </h2>
                <p className="text-[13px] text-gray-500 mt-0.5">
                  Kelola &amp; cetak surat penerimaan, mutasi/pindah, dan kelulusan siswa ({dataSurat.length} arsip).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-[10px]">
              <button
                onClick={fetchTableData}
                disabled={isLoading}
                className="bg-white border border-gray-200 text-gray-700 px-[16px] py-[10px] rounded-[10px] font-bold hover:bg-gray-50 transition flex items-center gap-[6px] text-xs disabled:opacity-50"
              >
                <RefreshCw size={14} className={isLoading ? 'animate-spin' : ''} /> Refresh
              </button>
              <button
                onClick={() => {
                  setEditingId(null);
                  setIsCreating(true);
                  generateNomorSurat(currentTab);
                }}
                className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] font-bold shadow-sm transition flex items-center gap-[6px] text-xs"
              >
                <Plus size={15} /> Buat Surat
              </button>
            </div>
          </div>
        </header>

        {/* Main Table (Pola 1 Sticky Header) */}
        <div className="bg-white rounded-[16px] shadow-sm border border-gray-200 overflow-clip">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nomor Surat</th>
                <th className="px-[16px] py-3 text-center font-bold uppercase tracking-wider border-b border-indigo-900/40">Tipe Surat</th>
                <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Nama Siswa</th>
                <th className="px-[16px] py-3 text-left font-bold uppercase tracking-wider border-b border-indigo-900/40">Tanggal</th>
                <th className="px-[16px] py-3 text-center w-44 font-bold uppercase tracking-wider border-b border-indigo-900/40">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-[13px]">
              {isLoading ? (
                Array.from({ length: 5 }).map((_, i) => (
                  <tr key={i}>
                    <td className="px-[16px] py-3.5"><div className="h-4 w-44 bg-gray-200 rounded animate-pulse" /></td>
                    <td className="px-[16px] py-3.5 text-center"><div className="h-5 w-28 bg-gray-200 rounded-full animate-pulse mx-auto" /></td>
                    <td className="px-[16px] py-3.5"><div className="h-4 w-40 bg-gray-200 rounded animate-pulse" /></td>
                    <td className="px-[16px] py-3.5"><div className="h-4 w-24 bg-gray-200 rounded animate-pulse" /></td>
                    <td className="px-[16px] py-3.5 text-center"><div className="h-7 w-32 bg-gray-200 rounded-[10px] animate-pulse mx-auto" /></td>
                  </tr>
                ))
              ) : dataSurat.length === 0 ? (
                <tr>
                  <td colSpan="5" className="px-6 py-12 text-center text-gray-500 font-medium">
                    Belum ada arsip surat kesiswaan.
                  </td>
                </tr>
              ) : (
                dataSurat.map((item, idx) => (
                  <tr key={item.id || idx} className="hover:bg-slate-50 transition-colors">
                    <td className="px-[16px] py-3 font-bold text-gray-800 font-mono text-xs">{item.meta_data?.no_surat || '-'}</td>
                    <td className="px-[16px] py-3 text-center">
                      <span className={`inline-flex px-[10px] py-[4px] rounded-full text-[11px] font-bold border ${
                        item.jenis_surat === 'KELULUSAN'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : item.jenis_surat === 'PINDAH'
                          ? 'bg-amber-50 text-amber-800 border-amber-200'
                          : 'bg-primaryContainer text-primary border-indigo-200'
                      }`}>
                        {item.jenis_surat === 'PENERIMAAN' ? 'Surat Penerimaan' : item.jenis_surat === 'KELULUSAN' ? 'Surat Kelulusan' : 'Surat Pindah'}
                      </span>
                    </td>
                    <td className="px-[16px] py-3 text-gray-700 font-medium">{item.nama_siswa}</td>
                    <td className="px-[16px] py-3 text-gray-600">{item.meta_data?.tgl_surat || '-'}</td>
                    <td className="px-[16px] py-3 text-center">
                      <div className="inline-flex items-center justify-center gap-[6px]">
                        <button
                          onClick={() => handleEditCetak(item)}
                          className="text-primary hover:text-white hover:bg-primary font-bold bg-primaryContainer px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-indigo-200 hover:border-transparent"
                          title="Edit & Cetak"
                        >
                          <Edit size={13} /> Edit
                        </button>
                        <button
                          onClick={() => handleDelete(item.id)}
                          className="text-red-700 hover:text-white hover:bg-red-600 font-bold bg-red-50 px-[10px] py-[6px] rounded-[10px] transition inline-flex items-center gap-[4px] text-xs border border-red-200 hover:border-transparent"
                          title="Hapus"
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
      </div>
    );
  }

  // ==== TAMPILAN FORM (BUAT SURAT) ====
  return (
    <div className="space-y-[26px]">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <button
              onClick={() => { setIsCreating(false); setEditingId(null); }}
              className="w-9 h-9 rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-700 flex items-center justify-center shrink-0 transition"
              title="Kembali ke Arsip"
            >
              <ArrowLeft size={18} />
            </button>
            <div className="w-10 h-10 rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileSignature size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight">
                {editingId ? 'Cetak Ulang Surat Kesiswaan' : 'Buat Surat Kesiswaan'}
              </h2>
              <p className="text-[13px] text-gray-500 mt-0.5">
                Cetak Surat Penerimaan, Surat Pindah, dan Surat Kelulusan (SKL).
              </p>
            </div>
          </div>

          <div className="flex items-center gap-[10px] flex-wrap justify-end">
            {currentTab === 'lulus' && !editingId ? (
              <button
                onClick={prosesKelulusanMasal}
                className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition shadow-sm"
              >
                <GraduationCap size={15} /> Proses Kelulusan Massal
              </button>
            ) : (
              <>
                <button
                  onClick={simpanSaja}
                  className="bg-primaryContainer hover:bg-indigo-100 text-primary border border-indigo-200 px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition"
                >
                  <Save size={14} /> Simpan Saja
                </button>
                <button
                  onClick={simpanDanCetak}
                  className="bg-primary hover:bg-primary/90 text-white px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition shadow-sm"
                >
                  <Printer size={14} /> Simpan &amp; Cetak
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Tabs */}
      <div className="bg-white p-[16px] rounded-[16px] border border-gray-200 shadow-sm flex flex-wrap gap-[10px] print:hidden">
        <button
          onClick={() => handleTabSwitch('penerimaan')}
          className={`px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition-colors ${currentTab === 'penerimaan' ? 'bg-primary text-white shadow-sm' : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'}`}
        >
          <UserCheck size={14} /> Surat Penerimaan
        </button>
        <button
          onClick={() => handleTabSwitch('pindah')}
          className={`px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition-colors ${currentTab === 'pindah' ? 'bg-primary text-white shadow-sm' : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'}`}
        >
          <ArrowRightLeft size={14} /> Surat Pindah
        </button>
        <button
          onClick={() => handleTabSwitch('lulus')}
          className={`px-[16px] py-[10px] rounded-[10px] text-xs font-bold flex items-center gap-[6px] transition-colors ${currentTab === 'lulus' ? 'bg-primary text-white shadow-sm' : 'bg-gray-50 text-gray-700 border border-gray-200 hover:bg-gray-100'}`}
        >
          <GraduationCap size={14} /> Surat Kelulusan (SKL)
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_1.618fr] gap-[26px] items-start pb-10 print:block">
        {/* Left Control Panel (38.2%) */}
        <div className="min-w-0 flex flex-col gap-[16px] print:hidden">
          {/* Data Siswa */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h3 className="font-bold text-gray-700 mb-4 flex items-center gap-2">
              <GraduationCap className="text-primary" size={20} /> Data Siswa
            </h3>

            {(currentTab === 'penerimaan' || (currentTab === 'lulus' && editingId)) && (
              <div className="relative">
                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Cari Nama Siswa</label>
                <div className="relative">
                  <Search size={16} className="absolute left-3 top-1/2 transform -translate-y-1/2 text-gray-400" />
                  <input
                    type="text"
                    value={searchKeyword}
                    onChange={handleSearchSiswa}
                    placeholder="Ketik nama siswa..."
                    className="w-full border-gray-200 border rounded-xl pl-10 pr-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50 focus:bg-white"
                  />
                </div>
                {showSearchDropdown && searchResults.length > 0 && (
                  <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-100 rounded-xl shadow-xl max-h-48 overflow-y-auto z-50">
                    {searchResults.map((s, idx) => (
                      <div key={idx} onClick={() => selectSiswaFromSearch(s)} className="p-3 hover:bg-blue-50 cursor-pointer border-b border-gray-50">
                        <p className="text-sm font-bold text-gray-800">{s.nama}</p>
                        <p className="text-xs text-gray-500">NISN: {s.nisn || '-'} | Asal: {s.sekolah_asal || '-'}</p>
                      </div>
                    ))}
                  </div>
                )}
                {showSearchDropdown && searchResults.length === 0 && (
                  <div className="absolute left-0 right-0 mt-2 bg-white border border-gray-100 rounded-xl shadow-xl z-50 p-3">
                    <p className="text-xs italic text-gray-500 text-center">Siswa tidak ditemukan</p>
                  </div>
                )}
              </div>
            )}

            {(currentTab === 'pindah' || (currentTab === 'lulus' && !editingId)) && (
              <div className="space-y-4">
                <div>
                  <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">{currentTab === 'lulus' ? 'Target Kelas (Untuk Diluluskan)' : 'Pilih Kelas'}</label>
                  <select value={filterKelas} onChange={handleFilterKelasChange} className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50 focus:bg-white">
                    <option value="">{currentTab === 'lulus' ? 'Semua Kelas 9' : 'Pilih Kelas...'}</option>
                    {daftarKelas.map((k, i) => <option key={i} value={k.nama_kelas}>{k.nama_kelas}</option>)}
                  </select>
                </div>
                {currentTab !== 'lulus' && (
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Pilih Siswa</label>
                    <select value={selectSiswaIdx} onChange={handleSelectSiswaPindah} disabled={!filterKelas} className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50 focus:bg-white disabled:opacity-50">
                      <option value="">Pilih Siswa...</option>
                      {daftarSiswaKelas.map((s, idx) => (
                        <option key={idx} value={idx}>{s.nama}</option>
                      ))}
                    </select>
                  </div>
                )}
                {currentTab === 'lulus' && !editingId && (
                  <div className="bg-blue-50 border border-blue-100 text-blue-700 p-3 rounded-lg text-xs mt-2">
                    Ditemukan <strong>{daftarSiswaLulus.length}</strong> siswa aktif untuk diluluskan secara masal.
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Detail Surat */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h3 className="font-bold text-gray-700 mb-4 flex items-center gap-2">
              <FileSignature className="text-primary" size={20} /> Detail Surat
            </h3>
            <div className="space-y-4">
              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Nomor Surat</label>
                <div className="flex gap-2">
                  <input type="text" value={noSurat || 'Memuat...'} readOnly className="flex-1 bg-gray-100 border-gray-200 border rounded-xl px-4 py-2.5 text-sm text-gray-600 font-mono" />
                  <button onClick={() => generateNomorSurat(currentTab)} className="text-primary hover:text-blue-700 p-2 bg-blue-50 rounded-lg"><RefreshCw size={18} /></button>
                </div>
              </div>

              {currentTab === 'penerimaan' && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Sekolah Asal</label>
                    <input type="text" value={penerimaanAsal} onChange={e => setPenerimaanAsal(e.target.value)} placeholder="Mis: SMPN 1 Contoh" className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">No Surat Asal</label>
                    <input type="text" value={penerimaanNoSuratAsal} onChange={e => setPenerimaanNoSuratAsal(e.target.value)} placeholder="Nomor Surat Pindah dari Asal" className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Tgl Surat Asal</label>
                    <input type="date" value={penerimaanTglSuratAsal} onChange={e => setPenerimaanTglSuratAsal(e.target.value)} className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                  </div>
                </>
              )}

              {currentTab === 'pindah' && (
                <>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Sekolah Tujuan</label>
                    <input type="text" value={pindahTujuan} onChange={e => setPindahTujuan(e.target.value)} placeholder="Nama Sekolah Tujuan" className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Alamat Tujuan</label>
                    <textarea value={pindahAlamatTujuan} onChange={e => setPindahAlamatTujuan(e.target.value)} placeholder="Alamat Sekolah Tujuan" rows="2" className="w-full border-gray-200 border rounded-xl px-4 py-2 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50"></textarea>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Alasan Pindah</label>
                    <input type="text" value={pindahAlasan} onChange={e => setPindahAlasan(e.target.value)} placeholder="Mengikuti Orang Tua, dll." className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                  </div>
                </>
              )}
              
              {currentTab === 'lulus' && (
                <div>
                  <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Tahun Ajaran</label>
                  <input type="text" value={lulusTahunAjaran} onChange={e => setLulusTahunAjaran(e.target.value)} placeholder="2023/2024" className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
                </div>
              )}

              <div>
                <label className="text-[10px] font-bold text-gray-400 uppercase block mb-1">Tanggal Surat Dicetak</label>
                <input type="date" value={tglSurat} onChange={e => setTglSurat(e.target.value)} className="w-full border-gray-200 border rounded-xl px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary bg-gray-50" />
              </div>
            </div>
          </div>
        </div>

        {/* Right Preview Panel */}
        <div className="flex-1 overflow-y-auto bg-gray-200 p-4 lg:p-8 rounded-2xl border-4 border-dashed border-gray-300 flex items-start justify-center print:border-none print:bg-white print:p-0 print:overflow-visible">

          <style>{`
            @media print {
              html, body { 
                  height: auto !important; 
                  background-color: white !important; 
                  -webkit-print-color-adjust: exact !important;
                  print-color-adjust: exact !important;
              }
              #printableArea {
                  position: absolute !important;
                  top: 0 !important;
                  left: 0 !important;
                  right: 0 !important;
                  margin: 0 auto !important;
              }
              @page { size: A4 portrait; margin: 0; }
            }
          `}</style>

          <div
            id="printableArea"
            className="w-[210mm] min-h-[297mm] bg-white shadow-xl mx-auto py-[1.5cm] px-[2cm] text-black relative"
            style={{ fontFamily: "'Times New Roman', Times, serif", fontSize: '12pt' }}
          >

            <div className="mb-6">
              <KopSurat dataLembaga={dataLembaga} />
            </div>

            {currentTab === 'penerimaan' ? (
              <div className="content">
                <div className="text-center mb-8">
                  <h2 className="text-lg font-bold underline decoration-2 uppercase">SURAT KETERANGAN PENERIMAAN</h2>
                  <p className="text-sm italic">Nomor : {noSurat || '........................'}</p>
                </div>
                <div className="space-y-4 text-[15px] leading-relaxed text-justify px-4">
                  <p className="indent-8">Yang bertanda tangan di bawah ini Kepala Sekolah {dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien'}. Dengan ini menerangkan bahwa :</p>

                  <table className="w-full ml-12 mt-4">
                    <tbody>
                      <tr><td className="w-[35%] py-1">N a m a</td><td>: {selectedSiswa?.nama || '-'}</td></tr>
                      <tr><td className="py-1">Tempat, tanggal lahir</td><td>: {selectedSiswa?.tempat_lahir || '-'}, {renderTglLahirSiswa()}</td></tr>
                      <tr><td className="py-1">Kelas</td><td>: {renderKelasTingkat()}</td></tr>
                      <tr><td className="py-1">Sekolah Asal</td><td>: {penerimaanAsal || '............................................'}</td></tr>
                      <tr><td className="py-1">NISN</td><td>: {selectedSiswa?.nisn || '-'}</td></tr>
                    </tbody>
                  </table>

                  <p className="mt-4">Anak dari Orang Tua :</p>
                  <table className="w-full ml-12">
                    <tbody>
                      <tr><td className="w-[35%] py-1">Orang tua / Wali</td><td>: {renderOrtu()}</td></tr>
                      <tr><td className="py-1 align-top">Alamat</td><td className="align-top">: {renderAlamat()}</td></tr>
                    </tbody>
                  </table>

                  <p className="indent-8 mt-6">Telah diterima di SMP IT Hidayatul Mubtadi-ien pada tanggal {renderTglSuratFormatted()}. Dengan syarat melampirkan surat keterangan berkelakuan baik dari sekolah asal.</p>
                  <p className="indent-8 mt-4">Demikian surat keterangan penerimaan siswa pindahan ini dibuat, untuk dapat dipergunakan sebagaimana mestinya.</p>
                </div>
              </div>
            ) : currentTab === 'pindah' ? (
              <div className="content">
                <div className="text-center mb-8">
                  <h2 className="text-lg font-bold underline decoration-2 uppercase">SURAT KETERANGAN PINDAH SEKOLAH</h2>
                  <p className="text-sm">Nomor : {noSurat || '........................'}</p>
                </div>
                <div className="space-y-2 text-[15px] leading-relaxed text-justify px-4">
                  <p>Yang bertandatangan di bawah ini :</p>
                  <table className="w-full ml-12 mb-4">
                    <tbody>
                      <tr><td className="w-[35%] py-1">Nama</td><td>: <span className="font-bold">ABDUL MANAF, S.Pd</span></td></tr>
                      <tr><td className="py-1">NIP</td><td>: -</td></tr>
                      <tr><td className="py-1">Jabatan</td><td>: Kepala Sekolah</td></tr>
                      <tr><td className="py-1">Unit Kerja</td><td>: SMP IT Hidayatul Mubtadi-ien</td></tr>
                    </tbody>
                  </table>

                  <p>Dengan ini menerangkan bahwa :</p>
                  <table className="w-full ml-12 mb-4">
                    <tbody>
                      <tr><td className="w-[35%] py-1">Nama</td><td>: <span className="font-bold">{selectedSiswa?.nama || '-'}</span></td></tr>
                      <tr><td className="py-1">Tempat Tanggal Lahir</td><td>: {selectedSiswa?.tempat_lahir || '-'}, {renderTglLahirSiswa()}</td></tr>
                      <tr><td className="py-1">Kelas/Tingkat</td><td>: {renderKelasTingkat()}</td></tr>
                      <tr><td className="py-1">Nomor Induk Sekolah/NISN</td><td>: {selectedSiswa?.nipd || '-'} / {selectedSiswa?.nisn || '-'}</td></tr>
                      <tr><td className="py-1">Jenis Kelamin</td><td>: {selectedSiswa?.jenis_kelamin || '-'}</td></tr>
                      <tr><td className="py-1">Nama Orang Tua/Wali</td><td>: {renderOrtu()}</td></tr>
                    </tbody>
                  </table>

                  <p className="mt-4">Sesuai permohonan pindah ke <span className="font-bold uppercase">{pindahTujuan || '............................................'}</span> atas permintaan dari orang tua.</p>
                  <p className="mt-4">Demikian Surat Keterangan ini diberikan agar dapat dipergunakan sebagaimana mestinya.</p>
                </div>
              </div>
            ) : (
              <div className="content">
                <div className="text-center mb-8">
                  <h2 className="text-lg font-bold underline decoration-2 uppercase">SURAT KETERANGAN LULUS</h2>
                  <p className="text-sm">Nomor : {noSurat || '........................'}</p>
                </div>
                <div className="space-y-2 text-[15px] leading-relaxed text-justify px-4">
                  <p className="indent-8 mb-4">Yang bertanda tangan di bawah ini Kepala Sekolah SMP IT Hidayatul Mubtadi-ien, dengan ini menerangkan bahwa :</p>
                  <table className="w-full ml-12 mb-4">
                    <tbody>
                      <tr><td className="w-[35%] py-1">Nama Lengkap</td><td>: <span className="font-bold">{selectedSiswa?.nama || (daftarSiswaLulus[0]?.nama || '......................................')}</span></td></tr>
                      <tr><td className="py-1">Tempat, Tanggal Lahir</td><td>: {selectedSiswa?.tempat_lahir || (daftarSiswaLulus[0]?.tempat_lahir || '.....................')}, {selectedSiswa ? renderTglLahirSiswa() : (daftarSiswaLulus[0]?.tanggal_lahir || '.........................')}</td></tr>
                      <tr><td className="py-1">Nomor Induk Siswa</td><td>: {selectedSiswa?.nipd || (daftarSiswaLulus[0]?.nipd || '.....................')}</td></tr>
                      <tr><td className="py-1">NISN</td><td>: {selectedSiswa?.nisn || (daftarSiswaLulus[0]?.nisn || '.....................')}</td></tr>
                      <tr><td className="py-1">Kelas Terakhir</td><td>: {selectedSiswa ? renderKelasTingkat() : (filterKelas || 'IX (Sembilan)')}</td></tr>
                    </tbody>
                  </table>

                  <p className="mt-4 indent-8">Telah mengikuti serangkaian proses pembelajaran dan evaluasi. Berdasarkan hasil Keputusan Rapat Pleno Dewan Guru, siswa tersebut dinyatakan :</p>
                  
                  <div className="text-center my-8">
                     <span className="text-2xl font-bold border-[3px] border-black px-10 py-2 tracking-[0.3em]">LULUS</span>
                  </div>

                  <p className="mt-4 indent-8">dari SMP IT Hidayatul Mubtadi-ien pada Tahun Ajaran <span className="font-bold">{lulusTahunAjaran}</span>.</p>
                  <p className="mt-4 indent-8">Demikian Surat Keterangan Lulus ini dibuat dengan sesungguhnya untuk dapat dipergunakan sebagaimana mestinya.</p>
                </div>
              </div>
            )}

            {/* Tanda Tangan */}
            <div className="mt-12 flex justify-end">
              <div className="text-center w-[250px] text-[15px]">
                <p>Compreng, {renderTglSuratFormatted()}</p>
                <p>Kepala Sekolah,</p>
                <div className="h-24"></div>
                <p className="font-bold underline uppercase">{dataLembaga?.kepala_sekolah || 'ABDUL MANAF, S.Pd.'}</p>
                <p>NIP. {dataLembaga?.nip_kepsek || '-'}</p>
              </div>
            </div>

          </div>
        </div>

      </div>
    </div>
  );
}
