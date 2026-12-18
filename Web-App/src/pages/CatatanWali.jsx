import { useState, useEffect, useMemo } from 'react';
import { FileText, Search, Save, RefreshCw, Sparkles } from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../utils/nilaiHelper';
import { generateCatatanWaliWithAI } from '../services/raporAiCatatanService';

export default function CatatanWali() {
  const [dataKelas, setDataKelas] = useState([]);
  const [selectedKelasObj, setSelectedKelasObj] = useState(null);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);

  const [dataSiswa, setDataSiswa] = useState([]);
  const [catatanData, setCatatanData] = useState({});
  const [aiDraftNipds, setAiDraftNipds] = useState({});
  const [isLoading, setIsLoading] = useState(false);
  const [isSavingCatatan, setIsSavingCatatan] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [aiGeneratingNipd, setAiGeneratingNipd] = useState(null);
  const [aiProgressText, setAiProgressText] = useState('');

  useEffect(() => {
    const fetchKelas = async () => {
      try {
        let { data } = await supabase.from('data_kelas').select('*').order('nama_kelas', { ascending: true });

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
              data = (data || []).filter(k => String(k.wali_kelas_id) === String(userObj.id));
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
      const { data: siswaData, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('kelas', selectedKelasObj.nama_kelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (error) throw error;

      const nipdList = (siswaData || []).map(s => String(s.nipd || '').trim()).filter(Boolean);

      // Fetch existing catatan
      const { data: catatanDb } = nipdList.length > 0
        ? await supabase
            .from('catatan_wali')
            .select('*')
            .in('nipd', nipdList)
            .eq('tahun_ajaran', filterTahun)
            .eq('semester', filterSemester)
        : { data: [] };

      const initialCatatan = {};
      (siswaData || []).forEach(s => {
        const cleanNipd = String(s.nipd || '').trim();
        const existing = catatanDb?.find(c => String(c.nipd || '').trim() === cleanNipd);
        initialCatatan[s.nipd] = {
          id: existing?.id || null,
          catatan: existing?.catatan || '',
          kenaikan_kelas: existing?.kenaikan_kelas || ''
        };
      });

      setCatatanData(initialCatatan);
      setAiDraftNipds({});
      setDataSiswa(siswaData || []);
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal memuat data siswa', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  const handleCatatanChange = (nipd, field, value) => {
    setCatatanData(prev => ({
      ...prev,
      [nipd]: { ...prev[nipd], [field]: value }
    }));
  };

  const applyAiResultsToState = (resultsMap, targetSiswaList) => {
    setCatatanData(prev => {
      const next = { ...prev };
      targetSiswaList.forEach(s => {
        const cleanNipd = String(s.nipd || '').trim();
        const aiText = resultsMap.get(cleanNipd);
        if (aiText) {
          next[s.nipd] = {
            ...(next[s.nipd] || { id: null, catatan: '', kenaikan_kelas: '' }),
            catatan: aiText,
          };
        }
      });
      return next;
    });

    setAiDraftNipds(prev => {
      const next = { ...prev };
      targetSiswaList.forEach(s => {
        const cleanNipd = String(s.nipd || '').trim();
        if (resultsMap.has(cleanNipd)) {
          next[s.nipd] = true;
        }
      });
      return next;
    });
  };

  const handleGenerateSingleAI = async (siswa) => {
    if (isGeneratingAll || aiGeneratingNipd) return;

    const currentText = String(catatanData[siswa.nipd]?.catatan || '').trim();
    if (currentText) {
      const confirmRes = await Swal.fire({
        icon: 'question',
        title: 'Buat Ulang Catatan dengan AI?',
        text: `Catatan untuk ${siswa.nama} sudah terisi. Apakah Bapak/Ibu ingin menimpanya dengan hasil baru dari AI?`,
        showCancelButton: true,
        confirmButtonText: 'Ya, Generate Ulang',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#4f46e5',
      });
      if (!confirmRes.isConfirmed) return;
    }

    setAiGeneratingNipd(siswa.nipd);
    setAiProgressText(`Membaca rapor ${siswa.nama}...`);
    try {
      const { resultsMap, generatedCount } = await generateCatatanWaliWithAI({
        siswaList: [siswa],
        kelasNama: selectedKelasObj?.nama_kelas || siswa.kelas || '-',
        tahunAjaran: filterTahun,
        semester: filterSemester,
        onProgress: (info) => setAiProgressText(info.message),
        onStatusNotice: (notice) => setAiProgressText(notice),
      });

      if (generatedCount > 0) {
        applyAiResultsToState(resultsMap, [siswa]);
        Swal.fire({
          icon: 'success',
          title: 'Catatan AI Siap Ditinjau',
          text: `Catatan untuk ${siswa.nama} berhasil disusun. Silakan periksa/edit lalu klik "Simpan Semua Catatan".`,
          timer: 2200,
          showConfirmButton: false,
        });
      } else {
        Swal.fire('Perhatian', 'AI tidak mengembalikan catatan yang valid. Silakan coba lagi.', 'warning');
      }
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal Generate AI', err?.message || 'Terjadi kendala saat memanggil layanan AI.', 'error');
    } finally {
      setAiGeneratingNipd(null);
      setAiProgressText('');
    }
  };

  const handleGenerateAllAI = async () => {
    if (dataSiswa.length === 0 || isGeneratingAll || aiGeneratingNipd) return;

    const emptySiswa = dataSiswa.filter(s => !String(catatanData[s.nipd]?.catatan || '').trim());
    const filledCount = dataSiswa.length - emptySiswa.length;
    let targetList = dataSiswa;

    if (filledCount === dataSiswa.length) {
      const res = await Swal.fire({
        icon: 'question',
        title: 'Timpa Semua Catatan?',
        text: `Seluruh ${dataSiswa.length} siswa di kelas ini sudah memiliki catatan. Apakah ingin menimpa ulang semuanya dengan hasil Generate AI?`,
        showCancelButton: true,
        confirmButtonText: 'Ya, Timpa Semua',
        cancelButtonText: 'Batal',
        confirmButtonColor: '#4f46e5',
      });
      if (!res.isConfirmed) return;
      targetList = dataSiswa;
    } else if (filledCount > 0) {
      const res = await Swal.fire({
        icon: 'question',
        title: 'Pilih Target Generate AI',
        html: `Sudah ada <b>${filledCount} siswa</b> yang memiliki catatan dan <b>${emptySiswa.length} siswa</b> masih kosong.<br/>Pilih cakupan yang ingin di-generate oleh AI:`,
        showDenyButton: true,
        showCancelButton: true,
        confirmButtonText: `Isi yang Kosong Saja (${emptySiswa.length})`,
        denyButtonText: `Timpa Semua (${dataSiswa.length})`,
        cancelButtonText: 'Batal',
        confirmButtonColor: '#4f46e5',
        denyButtonColor: '#d97706',
      });
      if (res.isConfirmed) {
        targetList = emptySiswa;
      } else if (res.isDenied) {
        targetList = dataSiswa;
      } else {
        return;
      }
    }

    setIsGeneratingAll(true);
    setAiProgressText(`Menyiapkan data rapor untuk ${targetList.length} siswa...`);
    try {
      const { resultsMap, generatedCount, failedNipds } = await generateCatatanWaliWithAI({
        siswaList: targetList,
        kelasNama: selectedKelasObj?.nama_kelas || '-',
        tahunAjaran: filterTahun,
        semester: filterSemester,
        onProgress: (info) => setAiProgressText(info.message),
        onStatusNotice: (notice) => setAiProgressText(notice),
      });

      if (generatedCount > 0) {
        applyAiResultsToState(resultsMap, targetList);
      }

      if (failedNipds.length === 0) {
        Swal.fire({
          icon: 'success',
          title: 'Generate AI Selesai',
          text: `${generatedCount} catatan wali kelas berhasil disusun berdasarkan keseluruhan rapor siswa. Silakan tinjau atau edit, lalu klik "Simpan Semua Catatan".`,
        });
      } else {
        Swal.fire({
          icon: 'warning',
          title: 'Generate AI Sebagian Selesai',
          text: `${generatedCount} dari ${targetList.length} catatan berhasil disusun. ${failedNipds.length} siswa belum terisi dan dapat dicoba ulang secara satuan.`,
        });
      }
    } catch (err) {
      console.error(err);
      Swal.fire('Gagal Generate AI', err?.message || 'Terjadi kendala saat memanggil layanan AI.', 'error');
    } finally {
      setIsGeneratingAll(false);
      setAiProgressText('');
    }
  };

  const handleSaveAll = async () => {
    setIsSavingCatatan(true);
    try {
      const promises = dataSiswa.map(async (siswa) => {
        const cData = catatanData[siswa.nipd];
        const payload = {
          nipd: siswa.nipd,
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          catatan: cData?.catatan || '',
          kenaikan_kelas: filterSemester === 'Genap' ? (cData?.kenaikan_kelas || '') : null
        };

        if (cData?.id) {
          return supabase.from('catatan_wali').update(payload).eq('id', cData.id);
        } else {
          if (payload.catatan || payload.kenaikan_kelas) {
            return supabase.from('catatan_wali').insert([payload]);
          }
        }
      });

      await Promise.all(promises);
      setAiDraftNipds({});
      Swal.fire({ icon: 'success', title: 'Berhasil', text: 'Semua catatan wali berhasil disimpan!', timer: 1500 });
      handleFetchSiswa(); // Refresh to get new IDs
    } catch (err) {
      console.error(err);
      Swal.fire('Error', 'Gagal menyimpan catatan wali', 'error');
    } finally {
      setIsSavingCatatan(false);
    }
  };

  const isAnyAiBusy = isGeneratingAll || Boolean(aiGeneratingNipd);
  const draftCount = Object.keys(aiDraftNipds).length;

  return (
    <>
      <div>
        <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
          <div>
            <h2 className="text-2xl font-bold text-primary flex items-center gap-2">
              <FileText className="text-primary" /> Input Catatan Wali Kelas
            </h2>
            <p className="text-gray-500 text-sm mt-1">
              Kelola catatan akademik, non-akademik, dan kenaikan kelas siswa, atau susun otomatis dengan AI dari keseluruhan rapor.
            </p>
          </div>
          {dataSiswa.length > 0 && (
            <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
              <button
                type="button"
                onClick={handleGenerateAllAI}
                disabled={isAnyAiBusy || isSavingCatatan}
                className="flex-1 md:flex-none bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-300 text-white px-4 py-2 rounded-lg font-semibold transition flex items-center justify-center gap-2 shadow-md text-sm"
              >
                {isGeneratingAll ? <RefreshCw className="animate-spin" size={17} /> : <Sparkles size={17} />}
                {isGeneratingAll ? 'Menyusun AI...' : 'Generate AI Semua'}
              </button>
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={isSavingCatatan || isAnyAiBusy}
                className="flex-1 md:flex-none bg-amber-500 hover:bg-amber-600 disabled:bg-amber-300 text-white px-5 py-2 rounded-lg font-semibold transition flex items-center justify-center gap-2 shadow-md text-sm"
              >
                {isSavingCatatan ? <RefreshCw className="animate-spin" size={17} /> : <Save size={17} />} Simpan Semua Catatan
              </button>
            </div>
          )}
        </div>

        <div className="bg-white p-5 rounded-xl shadow-sm border border-gray-100 mb-6 flex flex-col md:flex-row gap-4 flex-wrap">
          <select
            className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold w-full md:w-auto"
            value={filterTahun}
            onChange={(e) => {
              setFilterTahun(e.target.value);
              setDataSiswa([]);
              setAiDraftNipds({});
            }}
          >
            {tahunOptions.map((tp) => (
              <option key={tp} value={tp}>{tp}</option>
            ))}
          </select>

          <select
            className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold w-full md:w-auto"
            value={filterSemester}
            onChange={(e) => {
              setFilterSemester(e.target.value);
              setDataSiswa([]);
              setAiDraftNipds({});
            }}
          >
            <option value="Ganjil">Semester Ganjil</option>
            <option value="Genap">Semester Genap</option>
          </select>

          <select
            className="px-4 py-2 bg-gray-50 border border-gray-200 rounded-lg focus:ring-2 focus:ring-accent outline-none font-semibold flex-1 min-w-[200px]"
            value={selectedKelasObj ? JSON.stringify(selectedKelasObj) : ''}
            onChange={(e) => {
              setSelectedKelasObj(e.target.value ? JSON.parse(e.target.value) : null);
              setDataSiswa([]);
              setAiDraftNipds({});
            }}
          >
            <option value="">-- Pilih Kelas --</option>
            {dataKelas.map((k) => (
              <option key={k.id} value={JSON.stringify(k)}>Kelas {k.nama_kelas}</option>
            ))}
          </select>

          <button
            type="button"
            onClick={handleFetchSiswa}
            disabled={isLoading || isAnyAiBusy}
            className="bg-primary hover:bg-blue-900 disabled:bg-gray-400 text-white px-6 py-2 rounded-lg font-semibold transition flex items-center justify-center gap-2 w-full md:w-auto shadow-md"
          >
            {isLoading ? <RefreshCw className="animate-spin" size={18} /> : <Search size={18} />} Tampilkan Siswa
          </button>
        </div>

        {isAnyAiBusy && aiProgressText && (
          <div className="mb-4 px-4 py-3 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-sm font-medium flex items-center gap-2.5">
            <RefreshCw className="animate-spin shrink-0 text-indigo-600" size={16} />
            <span>{aiProgressText}</span>
          </div>
        )}

        {!isAnyAiBusy && draftCount > 0 && (
          <div className="mb-4 px-4 py-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2">
            <span>
              Terdapat <strong>{draftCount} draft catatan hasil AI</strong> yang belum disimpan. Silakan tinjau/edit bila perlu, lalu klik <strong>Simpan Semua Catatan</strong>.
            </span>
          </div>
        )}

        {dataSiswa.length > 0 && (
          <div className="bg-white rounded-xl shadow-sm border border-gray-100 overflow-hidden mb-6">
            <div className="p-4 border-b border-gray-100 bg-gray-50/50 flex flex-wrap justify-between items-center gap-2">
              <h3 className="font-bold text-gray-700">Daftar Siswa - Kelas {selectedKelasObj?.nama_kelas}</h3>
              <span className="text-sm text-gray-500 font-medium">Total: {dataSiswa.length} Siswa</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left">
                <thead className="bg-gray-50 border-b border-gray-100 text-gray-600">
                  <tr>
                    <th className="p-4 font-semibold text-center w-12">No</th>
                    <th className="p-4 font-semibold w-52">Siswa</th>
                    <th className="p-4 font-semibold min-w-[340px]">Catatan Wali Kelas</th>
                    {filterSemester === 'Genap' && (
                      <th className="p-4 font-semibold w-48 text-center">Status Kenaikan</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-50">
                  {dataSiswa.map((siswa, idx) => {
                    const isRowGenerating = aiGeneratingNipd === siswa.nipd;
                    const isDraftAi = Boolean(aiDraftNipds[siswa.nipd]);
                    return (
                      <tr key={siswa.id} className="hover:bg-blue-50/50 transition">
                        <td className="p-4 text-center align-top font-medium pt-5">{idx + 1}</td>
                        <td className="p-4 align-top pt-5">
                          <div className="font-bold text-gray-800 mb-1">{siswa.nama}</div>
                          <div className="text-xs text-gray-500">{siswa.nipd} / {siswa.nisn}</div>
                        </td>
                        <td className="p-4 align-top">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div>
                              {isDraftAi && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <Sparkles size={11} /> Draft AI (belum disimpan)
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleGenerateSingleAI(siswa)}
                              disabled={isAnyAiBusy || isSavingCatatan}
                              title="Buat catatan otomatis berdasarkan keseluruhan nilai, capaian TP, kokurikuler, ekskul, dan kehadiran rapor siswa ini"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 disabled:opacity-50 transition"
                            >
                              {isRowGenerating ? (
                                <>
                                  <RefreshCw className="animate-spin" size={12} /> Menyusun...
                                </>
                              ) : (
                                <>
                                  <Sparkles size={12} /> Generate AI
                                </>
                              )}
                            </button>
                          </div>
                          <textarea
                            value={catatanData[siswa.nipd]?.catatan || ''}
                            onChange={(e) => handleCatatanChange(siswa.nipd, 'catatan', e.target.value)}
                            rows={3}
                            placeholder="Tulis catatan di sini atau klik Generate AI..."
                            className={`w-full px-3 py-2 border rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm ${
                              isDraftAi ? 'border-indigo-300 bg-indigo-50/20' : 'border-gray-300 bg-white'
                            }`}
                          ></textarea>
                        </td>
                        {filterSemester === 'Genap' && (
                          <td className="p-4 align-top pt-11">
                            <select
                              value={catatanData[siswa.nipd]?.kenaikan_kelas || ''}
                              onChange={(e) => handleCatatanChange(siswa.nipd, 'kenaikan_kelas', e.target.value)}
                              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-amber-500 text-sm"
                            >
                              <option value="">-- Pilih --</option>
                              <option value="Naik Kelas">Naik Kelas</option>
                              <option value="Naik Bersyarat">Naik Bersyarat</option>
                              <option value="Tidak Naik">Tidak Naik</option>
                            </select>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="p-4 border-t border-gray-100 bg-gray-50/50 flex justify-end">
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={isSavingCatatan || isAnyAiBusy}
                className="bg-amber-500 hover:bg-amber-600 disabled:bg-amber-300 text-white px-6 py-2.5 rounded-lg font-bold transition flex items-center gap-2 shadow-md"
              >
                {isSavingCatatan ? <RefreshCw className="animate-spin" size={18} /> : <Save size={18} />} Simpan Semua Catatan
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
