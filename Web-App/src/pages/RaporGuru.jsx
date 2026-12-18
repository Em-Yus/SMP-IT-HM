import { useState, useEffect, useMemo } from 'react';
import { Award, Printer, Search, RefreshCw, BookOpen, FileSpreadsheet } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import RaporPrintView, { buildRaporPrintStyles } from '../components/RaporPrintView';
import SampulIdentitasPrintView, { buildSampulIdentitasPrintStyles } from '../components/SampulIdentitasPrintView';
import SampulIdentitasModal from '../components/SampulIdentitasModal';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
  extractTpIdsFromNilaiRows,
  buildCapaianKompetensiFromNilaiMapel,
  buildCapaianKompetensiPartsFromNilaiMapel,
  extractRaporHarianDanPstsFromNilaiMapel,
  filterMapelForRapor,
  resolveMapelKkm,
  groupMapelForRapor,
  fetchAllNilaiForRapor,
} from '../utils/nilaiHelper';

const INCLUDE_HARIAN_PSTS_STORAGE_KEY = 'smpithm_rapor_include_harian_psts';

const readInitialIncludeHarianPsts = () => {
  try {
    const saved = localStorage.getItem(INCLUDE_HARIAN_PSTS_STORAGE_KEY);
    if (saved === null) return true; // Default aktif
    return saved !== 'false';
  } catch {
    return true;
  }
};

export default function RaporGuru() {
  const [dataKelas, setDataKelas] = useState([]);
  const [selectedKelasObj, setSelectedKelasObj] = useState(null);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [includeHarianPsts, setIncludeHarianPsts] = useState(readInitialIncludeHarianPsts);
  const supportsNativeSwitch = useMemo(
    () =>
      typeof window !== 'undefined' &&
      typeof HTMLInputElement !== 'undefined' &&
      'switch' in HTMLInputElement.prototype,
    []
  );

  const handleToggleIncludeHarianPsts = (checked) => {
    setIncludeHarianPsts(checked);
    try {
      localStorage.setItem(INCLUDE_HARIAN_PSTS_STORAGE_KEY, checked ? 'true' : 'false');
    } catch {
      // Abaikan jika penyimpanan lokal tidak tersedia
    }
  };
  
  const [dataSiswa, setDataSiswa] = useState([]);
  const [lembagaInfo, setLembagaInfo] = useState(null);
  const [isLoading, setIsLoading] = useState(false);

  // Print state
  const [printKind, setPrintKind] = useState('rapor'); // 'rapor' | 'sampul'
  const [isPrinting, setIsPrinting] = useState(false);
  const [isPrintingMassal, setIsPrintingMassal] = useState(false);
  const [printDataList, setPrintDataList] = useState([]); // Array to handle massal and single

  // Sampul & Identitas modal/print state
  const [sampulModal, setSampulModal] = useState({ isOpen: false, mode: 'single', siswa: null });
  const [sampulPrintPayload, setSampulPrintPayload] = useState({
    items: [],
    printScope: 'both',
    showFotoSiswa: true,
  });

  useEffect(() => {
    const fetchKelas = async () => {
      try {
        let { data } = await supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true });
        
        // Filter for Wali Kelas if login as guru
        const userSession = localStorage.getItem('user_guru');
        const userPerms = localStorage.getItem('user_permissions');
        let permissions = [];
        if (userPerms) {
          permissions = JSON.parse(userPerms);
        }

        if (userSession) {
          const userObj = JSON.parse(userSession);
          if (userObj && userObj.id) {
             const isAdmin = permissions.includes('*');
             if (!isAdmin) {
                data = data.filter(k => String(k.wali_kelas_id) === String(userObj.id));
             }
          }
        }
        setDataKelas(data || []);
      } catch (err) {
        console.error(err);
      }
    };
    fetchKelas();
  }, []);

  const handleFetchSiswa = async () => {
    if (!selectedKelasObj) {
      Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Pilih Kelas terlebih dahulu!' });
      return;
    }

    setIsLoading(true);
    try {
      const [siswaRes, lembagaRes] = await Promise.all([
        supabase
          .from('data_siswa')
          .select('*')
          .eq('kelas', selectedKelasObj.nama_kelas)
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
        lembagaInfo
          ? Promise.resolve({ data: lembagaInfo })
          : supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      ]);

      if (siswaRes.error) throw siswaRes.error;
      setDataSiswa(siswaRes.data || []);
      if (lembagaRes?.data) setLembagaInfo(lembagaRes.data);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data siswa', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const constructPrintData = (siswa, lembagaData, mapelData, nilaiData, tpData, ekskulData, kokuData, presensiData, catatanData) => {
    // Helper untuk merangkai satu object printData
    const targetNipd = String(siswa.nipd || '').trim();
    const nilaiSiswa = (nilaiData || []).filter(n => String(n.nipd || '').trim() === targetNipd);

    const filteredMapelData = filterMapelForRapor(mapelData);
    const mapelWithNilai = filteredMapelData.map(m => {
      const nilaiMapel = nilaiSiswa.filter(n => String(n.id_mapel || '').trim() === String(m.id));
      let total = 0;
      let count = 0;

      const slotGroups = [
        ['Tugas 1'],
        ['Tugas 2'],
        ['Tugas 3'],
        ['Tugas 4'],
        ['Tugas'],
        ['PTS', 'PSTS'],
        ['PAS', 'PAT', 'PSAS', 'PSAT', 'PSAJ'],
        ['Ujian Praktik', 'Ujian Praktek', 'Praktik', 'Praktek'],
      ];

      slotGroups.forEach(aliases => {
        const n = nilaiMapel.find(x => aliases.includes(x.jenis_nilai));
        if (n && n.nilai_siswa !== null && n.nilai_siswa !== undefined && n.nilai_siswa !== '') {
          total += Number(n.nilai_siswa);
          count++;
        }
      });

      const nilaiAkhir = count > 0 ? Math.round(total / count) : null;
      const { nh1, nh2, nh3, nh4, psts } = extractRaporHarianDanPstsFromNilaiMapel(nilaiMapel);
      const capaian_kompetensi_parts = buildCapaianKompetensiPartsFromNilaiMapel(nilaiMapel, tpData);
      const capaian_kompetensi = buildCapaianKompetensiFromNilaiMapel(nilaiMapel, tpData);

      return {
        ...m,
        kkm: resolveMapelKkm(m),
        nilai_harian_1: nh1,
        nilai_harian_2: nh2,
        nilai_harian_3: nh3,
        nilai_harian_4: nh4,
        nilai_psts: psts,
        nilai_akhir: nilaiAkhir,
        capaian_kompetensi,
        capaian_kompetensi_parts,
      };
    });

    const { mapelGroups, mapelWajib, mapelPilihan } = groupMapelForRapor(mapelWithNilai);

    const ekskulSiswa = ekskulData?.filter(e => Number(e.siswa_id) === Number(siswa.id)) || [];
    const formatEkskul = ekskulSiswa.map(e => {
      let desc = e.deskripsi || '';
      let predikatText = e.predikat ? `[Predikat: ${e.predikat}] ` : '';
      let fullKet = `${predikatText}${desc}`.trim();
      return {
        nama_ekskul: e.data_ekskul?.nama_ekskul || 'Ekstrakurikuler',
        keterangan: fullKet || (e.predikat ? `Predikat ${e.predikat}` : 'Aktif mengikuti kegiatan ekstrakurikuler.')
      };
    });

    const kokuSiswa = kokuData?.filter(k => Number(k.siswa_id) === Number(siswa.id)) || [];
    const formatKoku = kokuSiswa.map(k => ({
      nama_kegiatan: k.data_kokurikuler?.nama_projek || 'Kokurikuler'
    }));

    // presensi_siswa menggunakan kolom nipd (bukan siswa_id)
    const presensiSiswa = (presensiData || []).filter(p => String(p.nipd || '').trim() === targetNipd);
    const presensi = { sakit: 0, izin: 0, alpha: 0 };
    presensiSiswa.forEach(p => {
      const st = String(p.status || '').trim().toLowerCase();
      if (st === 'sakit') presensi.sakit++;
      if (st === 'izin') presensi.izin++;
      if (st === 'alpha' || st === 'alpa') presensi.alpha++;
    });

    const catatanSiswa = (catatanData || []).find(c => String(c.nipd || '').trim() === targetNipd);

    return {
      siswa,
      lembaga: lembagaData,
      kelas: selectedKelasObj,
      waliKelas: { nama: selectedKelasObj?.wali_kelas_nama },
      kepalaSekolah: { nama: lembagaData?.kepala_sekolah, nip: lembagaData?.nip_kepsek },
      tahunAjaran: filterTahun,
      semester: filterSemester,
      mapelGroups,
      mapelWajib,
      mapelPilihan,
      ekskul: formatEkskul,
      kokurikuler: formatKoku,
      presensi,
      catatanWali: catatanSiswa
    };
  };

  const fetchGlobalDataForPrint = async (targetNipds, targetSiswaIds) => {
    const cleanNipds = [...new Set((targetNipds || []).map(n => String(n || '').trim()).filter(Boolean))];
    const cleanSiswaIds = [...new Set((targetSiswaIds || []).filter(Boolean))];

    // 1. Fetch Lembaga, Mapel (+KKM & hanya yang punya urutan), dan seluruh Nilai (paginated)
    const [lembagaRes, mapelRes, nilaiData] = await Promise.all([
      supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
      supabase
        .from('data_mapel')
        .select('*, kkm_mapel(kkm_akademik)')
        .not('urutan', 'is', null)
        .order('urutan', { ascending: true }),
      fetchAllNilaiForRapor(supabase, { nipds: cleanNipds, tahunAjaran: filterTahun, semester: filterSemester }),
    ]);

    const lembagaData = lembagaRes.data || null;
    const mapelData = mapelRes.data || [];

    // 2. Fetch TP (membaca kolom `id_tujuan_pemb` format JSON { optimal, peningkatan } maupun fallback lama)
    const tpIds = extractTpIdsFromNilaiRows(nilaiData);

    // 3. Fetch TP, Ekskul, Kokurikuler, Presensi (via nipd), dan Catatan Wali secara paralel
    const [tpRes, ekskulRes, kokuRes, presensiRes, catatanRes] = await Promise.all([
      tpIds.length > 0
        ? supabase.from('tujuan_pembelajaran').select('id, tujuan_pembelajaran').in('id', tpIds)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_ekskul')
            .select(`siswa_id, predikat, deskripsi, data_ekskul!inner ( nama_ekskul, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_ekskul.tahun_ajaran', filterTahun)
            .eq('data_ekskul.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanSiswaIds.length > 0
        ? supabase.from('anggota_kokurikuler')
            .select(`siswa_id, predikat, deskripsi, data_kokurikuler!inner ( nama_projek, tahun_ajaran, semester )`)
            .in('siswa_id', cleanSiswaIds)
            .eq('data_kokurikuler.tahun_ajaran', filterTahun)
            .eq('data_kokurikuler.semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('presensi_siswa')
            .select('nipd, status')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
      cleanNipds.length > 0
        ? supabase.from('catatan_wali')
            .select('*')
            .in('nipd', cleanNipds)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : Promise.resolve({ data: [] }),
    ]);

    return {
      lembagaData,
      mapelData,
      nilaiData,
      tpData: tpRes.data || [],
      ekskulData: ekskulRes.data || [],
      kokuData: kokuRes.data || [],
      presensiData: presensiRes.data || [],
      catatanData: catatanRes.data || [],
    };
  };

  const handleCetakRapor = async (siswa) => {
    setIsPrinting(true);
    try {
      const globals = await fetchGlobalDataForPrint([siswa.nipd], [siswa.id]);
      const pData = constructPrintData(
        siswa, globals.lembagaData, globals.mapelData, globals.nilaiData, 
        globals.tpData, globals.ekskulData, globals.kokuData, globals.presensiData, globals.catatanData
      );
      
      setPrintKind('rapor');
      setPrintDataList([pData]);
      
      setTimeout(() => {
        window.print();
        setIsPrinting(false);
      }, 500);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data rapor lengkap', 'error');
      setIsPrinting(false);
    }
  };

  const handleCetakMassal = async () => {
    if (dataSiswa.length === 0) return;
    setIsPrintingMassal(true);
    
    // Kasih sedikit delay agar UI loading button terlihat
    await new Promise(r => setTimeout(r, 100));

    try {
      const targetNipds = dataSiswa.map(s => s.nipd);
      const targetSiswaIds = dataSiswa.map(s => s.id);
      
      const globals = await fetchGlobalDataForPrint(targetNipds, targetSiswaIds);
      
      const pDataList = dataSiswa.map(siswa => constructPrintData(
        siswa, globals.lembagaData, globals.mapelData, globals.nilaiData, 
        globals.tpData, globals.ekskulData, globals.kokuData, globals.presensiData, globals.catatanData
      ));
      
      setPrintKind('rapor');
      setPrintDataList(pDataList);
      
      setTimeout(() => {
        window.print();
        setIsPrintingMassal(false);
      }, 1000); // 1 detik karena banyak DOM yang harus di-render
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data rapor massal', 'error');
      setIsPrintingMassal(false);
    }
  };

  const handleOpenSampulModal = async (mode, siswa = null) => {
    if (!lembagaInfo) {
      try {
        const { data } = await supabase.from('data_lembaga').select('*').limit(1).maybeSingle();
        if (data) setLembagaInfo(data);
      } catch (err) {
        console.error(err);
      }
    }
    setSampulModal({ isOpen: true, mode, siswa });
  };

  const handleConfirmPrintSampul = ({ items, printScope, showFotoSiswa }) => {
    if (!items || items.length === 0) return;
    setPrintKind('sampul');
    setSampulPrintPayload({ items, printScope, showFotoSiswa });
    setSampulModal((prev) => ({ ...prev, isOpen: false }));
    setTimeout(() => {
      window.print();
    }, items.length > 5 ? 700 : 350);
  };

  return (
    <>
      <div className="print:hidden">
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
          <div>
            <h2 className="text-2xl font-bold text-primary flex items-center gap-2">
              <Award className="text-primary" /> Cetak Rapor Siswa
            </h2>
            <p className="text-gray-500 text-sm mt-1">Kelola catatan wali kelas dan cetak Laporan Hasil Belajar.</p>
          </div>
        </div>

        <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-100 mb-6 space-y-4">
          <div className="flex flex-col md:flex-row gap-4 flex-wrap">
            <select 
              className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold w-full md:w-auto"
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
            >
              {tahunOptions.map((tp) => (
                <option key={tp} value={tp}>{tp}</option>
              ))}
            </select>
            
            <select 
              className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold w-full md:w-auto"
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
            >
              <option value="Ganjil">Semester Ganjil</option>
              <option value="Genap">Semester Genap</option>
            </select>

            <select 
              className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold flex-1 min-w-[200px]"
              value={selectedKelasObj ? JSON.stringify(selectedKelasObj) : ''}
              onChange={(e) => setSelectedKelasObj(e.target.value ? JSON.parse(e.target.value) : null)}
            >
              <option value="">-- Pilih Kelas --</option>
              {dataKelas.map((k) => (
                <option key={k.id} value={JSON.stringify(k)}>Kelas {k.nama_kelas}</option>
              ))}
            </select>
            
            <button onClick={handleFetchSiswa} disabled={isLoading} className="bg-primary hover:bg-blue-900 text-white px-6 py-2 rounded-lg font-semibold transition flex items-center justify-center gap-2 w-full md:w-auto shadow-md">
              {isLoading ? <RefreshCw className="animate-spin" size={18} /> : <Search size={18} />} Tampilkan Siswa
            </button>
          </div>

          <div className="pt-3 border-t border-gray-100">
            <label
              htmlFor="toggle-harian-psts"
              className="flex items-center justify-between gap-4 p-3 rounded-xl bg-gray-50/80 border border-gray-200 hover:border-primary/40 transition cursor-pointer select-none"
            >
              <div className="flex items-start gap-3 min-w-0">
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center shrink-0 ${includeHarianPsts ? 'bg-primary/10 text-primary' : 'bg-gray-200/80 text-gray-500'}`}>
                  <FileSpreadsheet size={18} />
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-bold text-gray-800">
                      Sertakan Halaman Nilai Harian &amp; PSTS
                    </span>
                    <span
                      className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${
                        includeHarianPsts
                          ? 'bg-emerald-100 text-emerald-700'
                          : 'bg-gray-200 text-gray-600'
                      }`}
                    >
                      {includeHarianPsts ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {includeHarianPsts
                      ? 'Halaman 1 (Nilai Harian 1–4 & PSTS) akan diikutsertakan saat cetak rapor satuan maupun massal.'
                      : 'Halaman Nilai Harian & PSTS dilewati — cetakan langsung dimulai dari Laporan Hasil Belajar.'}
                  </p>
                </div>
              </div>

              {supportsNativeSwitch ? (
                <input
                  id="toggle-harian-psts"
                  type="checkbox"
                  {...{ switch: '' }}
                  checked={includeHarianPsts}
                  onChange={(e) => handleToggleIncludeHarianPsts(e.target.checked)}
                  style={{ accentColor: '#1E257F' }}
                  className="shrink-0 cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
                />
              ) : (
                <span className="relative inline-flex items-center shrink-0">
                  <input
                    id="toggle-harian-psts"
                    type="checkbox"
                    {...{ switch: '' }}
                    role="switch"
                    aria-checked={includeHarianPsts}
                    checked={includeHarianPsts}
                    onChange={(e) => handleToggleIncludeHarianPsts(e.target.checked)}
                    className="sr-only peer"
                  />
                  <span className="w-11 h-6 rounded-full bg-gray-300 peer-checked:bg-primary transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-primary peer-focus-visible:ring-offset-2 after:content-[''] after:absolute after:top-0.5 after:left-0.5 after:w-5 after:h-5 after:rounded-full after:bg-white after:shadow-sm after:transition-transform peer-checked:after:translate-x-5" />
                </span>
              )}
            </label>
          </div>
        </div>

        {dataSiswa.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden mb-6">
            <div className="p-4 border-b border-gray-100 flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 bg-gray-50/50">
              <h3 className="font-bold text-gray-700">Daftar Siswa - Kelas {selectedKelasObj?.nama_kelas}</h3>
              <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => handleOpenSampulModal('massal')}
                  className="bg-primary hover:bg-blue-900 text-white px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-2 shadow-sm flex-1 sm:flex-none"
                >
                  <BookOpen size={16} />
                  Cetak Massal Sampul &amp; Identitas
                </button>
                <button 
                  onClick={handleCetakMassal} 
                  disabled={isPrintingMassal}
                  className="bg-accent hover:bg-orange-600 text-white px-4 py-2 rounded-lg text-sm font-semibold transition flex items-center justify-center gap-2 shadow-sm flex-1 sm:flex-none"
                >
                  {isPrintingMassal ? <RefreshCw className="animate-spin" size={16} /> : <Printer size={16} />} 
                  {isPrintingMassal ? 'Menyiapkan Cetak...' : 'Cetak Massal Rapor'}
                </button>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-gray-50 border-b border-gray-100 text-gray-600">
                  <tr>
                    <th className="p-4 font-semibold text-center w-16">No</th>
                    <th className="p-4 font-semibold">Nama Siswa</th>
                    <th className="p-4 font-semibold">NIS/NISN</th>
                    <th className="p-4 font-semibold text-center w-80">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {dataSiswa.map((siswa, idx) => (
                    <tr key={siswa.id} className="hover:bg-blue-50/50 transition">
                      <td className="p-4 text-center font-medium">{idx + 1}</td>
                      <td className="p-4 font-bold text-gray-800">{siswa.nama}</td>
                      <td className="p-4 text-gray-500">{siswa.nipd} / {siswa.nisn}</td>
                      <td className="p-4 text-center">
                        <div className="flex flex-wrap justify-center gap-2">
                          <button
                            type="button"
                            onClick={() => handleOpenSampulModal('single', siswa)}
                            className="bg-indigo-50 hover:bg-indigo-100 text-primary px-3 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 border border-indigo-200"
                          >
                            <BookOpen size={15} /> Sampul &amp; Identitas
                          </button>
                          <button 
                            onClick={() => handleCetakRapor(siswa)} 
                            disabled={isPrinting}
                            className="bg-green-50 hover:bg-green-100 text-green-700 px-3 py-1.5 rounded-lg text-sm font-semibold transition flex items-center gap-1.5 border border-green-200"
                          >
                            {isPrinting ? <RefreshCw className="animate-spin" size={15} /> : <Printer size={15} />} Cetak Rapor
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Modal Pratinjau & Edit Cepat Sampul & Identitas */}
      <SampulIdentitasModal
        isOpen={sampulModal.isOpen}
        onClose={() => setSampulModal((prev) => ({ ...prev, isOpen: false }))}
        mode={sampulModal.mode}
        siswa={sampulModal.siswa}
        siswaList={dataSiswa}
        kelasObj={selectedKelasObj}
        lembaga={lembagaInfo}
        onConfirmPrint={handleConfirmPrintSampul}
      />

      {/* Hidden container for print view, visible only when printing */}
      {printKind === 'rapor' && printDataList.length > 0 && (
        <style>{buildRaporPrintStyles(printDataList)}</style>
      )}
      {printKind === 'sampul' && sampulPrintPayload.items.length > 0 && (
        <style>{buildSampulIdentitasPrintStyles()}</style>
      )}
      <div className="hidden print:block bg-white w-full">
        {printKind === 'rapor' ? (
          printDataList.map((data, idx) => (
            <RaporPrintView
              key={idx}
              data={data}
              studentIndex={idx}
              includeHarianPsts={includeHarianPsts}
            />
          ))
        ) : (
          <SampulIdentitasPrintView
            items={sampulPrintPayload.items}
            printScope={sampulPrintPayload.printScope}
            showFotoSiswa={sampulPrintPayload.showFotoSiswa}
          />
        )}
      </div>
    </>
  );
}
