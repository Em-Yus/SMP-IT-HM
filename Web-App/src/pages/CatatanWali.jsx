import { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Search,
  Save,
  RefreshCw,
  Sparkles,
  X,
  Loader2,
  School,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import Swal from 'sweetalert2';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../utils/nilaiHelper';
import { generateCatatanWaliWithAI } from '../services/raporAiCatatanService';

export default function CatatanWali() {
  const stickyHeaderRef = useStickyPageHeader();
  const fetchSeqRef = useRef(0);

  const [dataKelas, setDataKelas] = useState([]);
  const [selectedKelasId, setSelectedKelasId] = useState('');

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [searchQuery, setSearchQuery] = useState('');

  const [dataSiswa, setDataSiswa] = useState([]);
  const [catatanData, setCatatanData] = useState({});
  const [aiDraftNipds, setAiDraftNipds] = useState({});
  const [isInitialKelasLoading, setIsInitialKelasLoading] = useState(true);
  const [isLoading, setIsLoading] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSavingCatatan, setIsSavingCatatan] = useState(false);
  const [isGeneratingAll, setIsGeneratingAll] = useState(false);
  const [aiGeneratingNipd, setAiGeneratingNipd] = useState(null);
  const [aiProgressText, setAiProgressText] = useState('');

  const selectedKelasObj = useMemo(
    () => dataKelas.find((k) => String(k.id) === String(selectedKelasId)) || null,
    [dataKelas, selectedKelasId]
  );

  useEffect(() => {
    const fetchKelas = async () => {
      setIsInitialKelasLoading(true);
      try {
        let { data, error } = await supabase
          .from('data_kelas')
          .select('*')
          .order('nama_kelas', { ascending: true });
        if (error) throw error;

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
              data = (data || []).filter((k) => String(k.wali_kelas_id) === String(userObj.id));
            }
          }
        }
        const list = data || [];
        setDataKelas(list);
        if (list.length > 0) {
          setSelectedKelasId(String(list[0].id));
        }
      } catch (err) {
        console.error(err);
        Swal.fire({
          icon: 'error',
          title: 'Gagal Memuat Kelas',
          text: err?.message || 'Tidak dapat memuat daftar kelas wali.',
          confirmButtonColor: '#1E257F',
        });
      } finally {
        setIsInitialKelasLoading(false);
      }
    };
    fetchKelas();
  }, []);

  const fetchSiswaAndCatatan = async ({ silent = false } = {}) => {
    if (!selectedKelasObj) {
      setDataSiswa([]);
      setCatatanData({});
      setAiDraftNipds({});
      return;
    }

    const seq = ++fetchSeqRef.current;
    if (silent) {
      setIsRefreshing(true);
    } else {
      setIsLoading(true);
    }

    try {
      const { data: siswaData, error } = await supabase
        .from('data_siswa')
        .select('*')
        .eq('kelas', selectedKelasObj.nama_kelas)
        .eq('status_keaktifan', 'Aktif')
        .order('nama', { ascending: true });

      if (seq !== fetchSeqRef.current) return;
      if (error) throw error;

      const nipdList = (siswaData || []).map((s) => String(s.nipd || '').trim()).filter(Boolean);

      const { data: catatanDb, error: cErr } =
        nipdList.length > 0
          ? await supabase
              .from('catatan_wali')
              .select('*')
              .in('nipd', nipdList)
              .eq('tahun_ajaran', filterTahun)
              .eq('semester', filterSemester)
          : { data: [], error: null };

      if (seq !== fetchSeqRef.current) return;
      if (cErr) throw cErr;

      const initialCatatan = {};
      (siswaData || []).forEach((s) => {
        const cleanNipd = String(s.nipd || '').trim();
        const existing = catatanDb?.find((c) => String(c.nipd || '').trim() === cleanNipd);
        initialCatatan[s.nipd] = {
          id: existing?.id || null,
          catatan: existing?.catatan || '',
          kenaikan_kelas: existing?.kenaikan_kelas || '',
        };
      });

      setCatatanData(initialCatatan);
      setAiDraftNipds({});
      setDataSiswa(siswaData || []);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat Data',
        text: err?.message || 'Gagal memuat data siswa dan catatan wali.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    }
  };

  useEffect(() => {
    if (!isInitialKelasLoading && selectedKelasObj) {
      fetchSiswaAndCatatan({ silent: false });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitialKelasLoading, selectedKelasId, filterTahun, filterSemester]);

  const handleCatatanChange = (nipd, field, value) => {
    setCatatanData((prev) => ({
      ...prev,
      [nipd]: { ...prev[nipd], [field]: value },
    }));
  };

  const applyAiResultsToState = (resultsMap, targetSiswaList) => {
    setCatatanData((prev) => {
      const next = { ...prev };
      targetSiswaList.forEach((s) => {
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

    setAiDraftNipds((prev) => {
      const next = { ...prev };
      targetSiswaList.forEach((s) => {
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
        Swal.fire({
          icon: 'warning',
          title: 'Perhatian',
          text: 'AI tidak mengembalikan catatan yang valid. Silakan coba lagi.',
          confirmButtonColor: '#1E257F',
        });
      }
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Generate AI',
        text: err?.message || 'Terjadi kendala saat memanggil layanan AI.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setAiGeneratingNipd(null);
      setAiProgressText('');
    }
  };

  const handleGenerateAllAI = async () => {
    if (dataSiswa.length === 0 || isGeneratingAll || aiGeneratingNipd) return;

    const emptySiswa = dataSiswa.filter((s) => !String(catatanData[s.nipd]?.catatan || '').trim());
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
          confirmButtonColor: '#1E257F',
        });
      } else {
        Swal.fire({
          icon: 'warning',
          title: 'Generate AI Sebagian Selesai',
          text: `${generatedCount} dari ${targetList.length} catatan berhasil disusun. ${failedNipds.length} siswa belum terisi dan dapat dicoba ulang secara satuan.`,
          confirmButtonColor: '#1E257F',
        });
      }
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Generate AI',
        text: err?.message || 'Terjadi kendala saat memanggil layanan AI.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsGeneratingAll(false);
      setAiProgressText('');
    }
  };

  const handleSaveAll = async () => {
    if (dataSiswa.length === 0) return;
    setIsSavingCatatan(true);
    try {
      const promises = dataSiswa.map(async (siswa) => {
        const cData = catatanData[siswa.nipd];
        const payload = {
          nipd: siswa.nipd,
          tahun_ajaran: filterTahun,
          semester: filterSemester,
          catatan: cData?.catatan || '',
          kenaikan_kelas: filterSemester === 'Genap' ? cData?.kenaikan_kelas || '' : null,
        };

        if (cData?.id) {
          return supabase.from('catatan_wali').update(payload).eq('id', cData.id);
        }
        if (payload.catatan || payload.kenaikan_kelas) {
          return supabase.from('catatan_wali').insert([payload]);
        }
        return { error: null };
      });

      const results = await Promise.all(promises);
      const firstError = results.find((r) => r?.error)?.error;
      if (firstError) throw firstError;

      setAiDraftNipds({});
      await fetchSiswaAndCatatan({ silent: true });
      Swal.fire({
        icon: 'success',
        title: 'Berhasil Disimpan',
        text: 'Semua catatan wali kelas berhasil disimpan.',
        timer: 1600,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error(err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Gagal menyimpan catatan wali kelas.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSavingCatatan(false);
    }
  };

  const isAnyAiBusy = isGeneratingAll || Boolean(aiGeneratingNipd);
  const draftCount = Object.keys(aiDraftNipds).length;

  const summary = useMemo(() => {
    const total = dataSiswa.length;
    const terisi = dataSiswa.filter((s) => Boolean(String(catatanData[s.nipd]?.catatan || '').trim())).length;
    return { total, terisi, kosong: total - terisi };
  }, [dataSiswa, catatanData]);

  const filteredSiswa = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return dataSiswa;
    return dataSiswa.filter(
      (s) =>
        String(s.nama || '').toLowerCase().includes(q) ||
        String(s.nipd || '').toLowerCase().includes(q) ||
        String(s.nisn || '').toLowerCase().includes(q)
    );
  }, [dataSiswa, searchQuery]);

  const showSkeleton = isInitialKelasLoading || isLoading;

  return (
    <div className="min-h-full bg-bgSoft">
      {/* Sticky Page Header (Standar SMP IT HM 4B) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
      >
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 lg:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Catatan Wali Kelas
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Kelola catatan rapor siswa atau susun otomatis dengan AI dari keseluruhan rapor
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
            <button
              type="button"
              onClick={() => fetchSiswaAndCatatan({ silent: true })}
              disabled={!selectedKelasObj || showSkeleton || isRefreshing || isAnyAiBusy}
              aria-busy={isRefreshing}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
            >
              <RefreshCw
                className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-primary' : ''}`}
                aria-hidden="true"
              />
              <span>{isRefreshing ? 'Memuat...' : 'Muat Ulang'}</span>
            </button>

            {dataSiswa.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={handleGenerateAllAI}
                  disabled={isAnyAiBusy || isSavingCatatan}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  {isGeneratingAll ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isGeneratingAll ? 'Menyusun AI...' : 'Generate AI Semua'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleSaveAll}
                  disabled={isSavingCatatan || isAnyAiBusy}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  {isSavingCatatan ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isSavingCatatan ? 'Menyimpan...' : 'Simpan Semua'}</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-6 pb-8">
        {/* KPI Seragam Putih (Standar 4C & Golden Ratio) */}
        <section
          aria-label="Ringkasan catatan wali kelas"
          className="grid grid-cols-1 md:grid-cols-3 gap-4"
        >
          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Total Siswa Aktif
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-gray-900 tabular-nums">
              {showSkeleton ? '—' : summary.total}
            </p>
            <p className="mt-1 text-xs text-gray-600 truncate">
              {selectedKelasObj
                ? `Kelas ${selectedKelasObj.nama_kelas} • ${filterSemester} ${filterTahun}`
                : 'Belum ada kelas dipilih'}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Catatan Terisi
            </p>
            <p className="mt-1.5 text-2xl font-extrabold text-emerald-700 tabular-nums">
              {showSkeleton ? '—' : summary.terisi}
              {!showSkeleton && (
                <span className="text-xs font-semibold text-gray-500 ml-1">/ {summary.total}</span>
              )}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {summary.total > 0 && summary.kosong === 0
                ? 'Seluruh catatan siswa sudah terisi'
                : `${summary.kosong} siswa belum memiliki catatan`}
            </p>
          </div>

          <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Draft AI Belum Disimpan
            </p>
            <p
              className={`mt-1.5 text-2xl font-extrabold tabular-nums ${
                draftCount > 0 ? 'text-indigo-700' : 'text-gray-900'
              }`}
            >
              {showSkeleton ? '—' : draftCount}
            </p>
            <p className="mt-1 text-xs text-gray-600">
              {draftCount > 0
                ? 'Tinjau catatan lalu klik Simpan Semua'
                : 'Klik Generate AI untuk menyusun otomatis'}
            </p>
          </div>
        </section>

        {/* Kartu Filter & Pencarian */}
        <section
          aria-label="Filter catatan wali kelas"
          className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3.5 items-end">
            <div className="lg:col-span-3">
              <label
                htmlFor="cw-filter-tahun"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Tahun Pelajaran
              </label>
              <select
                id="cw-filter-tahun"
                value={filterTahun}
                disabled={isAnyAiBusy || isSavingCatatan}
                onChange={(e) => setFilterTahun(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums disabled:opacity-60"
              >
                {tahunOptions.map((tp) => (
                  <option key={tp} value={tp}>
                    {tp}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="cw-filter-semester"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Semester
              </label>
              <select
                id="cw-filter-semester"
                value={filterSemester}
                disabled={isAnyAiBusy || isSavingCatatan}
                onChange={(e) => setFilterSemester(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
              >
                <option value="Ganjil">Semester Ganjil</option>
                <option value="Genap">Semester Genap</option>
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="cw-filter-kelas"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Kelas Wali
              </label>
              <select
                id="cw-filter-kelas"
                value={selectedKelasId}
                disabled={isInitialKelasLoading || isAnyAiBusy || isSavingCatatan}
                onChange={(e) => setSelectedKelasId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-60"
              >
                <option value="">-- Pilih Kelas --</option>
                {dataKelas.map((k) => (
                  <option key={k.id} value={String(k.id)}>
                    Kelas {k.nama_kelas}
                  </option>
                ))}
              </select>
            </div>

            <div className="lg:col-span-3">
              <label
                htmlFor="cw-search-siswa"
                className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
              >
                Cari Siswa
              </label>
              <search className="relative">
                <Search
                  className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                  aria-hidden="true"
                />
                <input
                  id="cw-search-siswa"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Nama / NIPD / NISN..."
                  className="w-full min-h-[42px] pl-9 pr-8 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl text-xs sm:text-sm text-gray-900 focus:outline-none focus:ring-2 focus:ring-primary"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Hapus pencarian"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700"
                  >
                    <X className="w-4 h-4" aria-hidden="true" />
                  </button>
                )}
              </search>
            </div>
          </div>
        </section>

        {/* Banner Progress AI / Draft Belum Disimpan */}
        {isAnyAiBusy && aiProgressText && (
          <div
            role="status"
            className="px-4 py-3 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-800 text-xs sm:text-sm font-semibold flex items-center gap-2.5"
          >
            <Loader2 className="w-4 h-4 animate-spin shrink-0 text-indigo-600" aria-hidden="true" />
            <span>{aiProgressText}</span>
          </div>
        )}

        {!isAnyAiBusy && draftCount > 0 && (
          <div
            role="status"
            className="px-4 py-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex flex-wrap items-center justify-between gap-2"
          >
            <span>
              Terdapat <strong>{draftCount} draft catatan hasil AI</strong> yang belum disimpan.
              Silakan tinjau atau edit bila perlu, lalu klik <strong>Simpan Semua</strong>.
            </span>
          </div>
        )}

        {/* Tabel Daftar Siswa & Catatan (Standar 4G #1: Sticky Page Thead) */}
        <section
          aria-label="Daftar catatan wali kelas"
          className="rounded-2xl bg-white border border-gray-200 shadow-sm overflow-clip"
        >
          <div className="px-4 sm:px-5 py-3.5 border-b border-gray-100 bg-bgSoft/70 flex flex-wrap justify-between items-center gap-2">
            <h3 className="text-sm font-bold text-gray-800 flex items-center gap-2">
              <School className="w-4 h-4 text-primary" aria-hidden="true" />
              <span>
                {selectedKelasObj
                  ? `Daftar Siswa — Kelas ${selectedKelasObj.nama_kelas}`
                  : 'Daftar Siswa'}
              </span>
            </h3>
            <span className="text-xs font-semibold text-gray-600 tabular-nums">
              Menampilkan {filteredSiswa.length} dari {dataSiswa.length} siswa
            </span>
          </div>

          {showSkeleton ? (
            <div className="p-5 space-y-3" aria-busy="true" aria-label="Memuat daftar siswa">
              {[1, 2, 3, 4, 5].map((i) => (
                <div key={i} className="h-24 rounded-xl bg-gray-100 animate-pulse" />
              ))}
            </div>
          ) : !selectedKelasObj ? (
            <div className="p-14 text-center text-gray-500">
              <School className="w-10 h-10 mx-auto text-gray-300 mb-2" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-700">Belum ada kelas wali yang dipilih</p>
              <p className="text-xs text-gray-500 mt-1">
                Pilih kelas pada filter di atas untuk mulai mengisi catatan wali kelas.
              </p>
            </div>
          ) : filteredSiswa.length === 0 ? (
            <div className="p-14 text-center text-gray-500">
              <Search className="w-9 h-9 mx-auto text-gray-300 mb-2" aria-hidden="true" />
              <p className="text-sm font-bold text-gray-700">Data siswa tidak ditemukan</p>
              <p className="text-xs text-gray-500 mt-1">
                {dataSiswa.length === 0
                  ? `Belum ada siswa aktif di Kelas ${selectedKelasObj.nama_kelas}.`
                  : 'Coba ubah kata kunci pencarian Anda.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto lg:overflow-visible">
              <table className="w-full text-left border-collapse">
                <thead className="sticky-page-thead bg-bgSoft border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-600">
                  <tr>
                    <th scope="col" className="px-4 py-3.5 text-center w-14">
                      No
                    </th>
                    <th scope="col" className="px-4 py-3.5 w-56">
                      Siswa
                    </th>
                    <th scope="col" className="px-4 py-3.5 min-w-[340px]">
                      Catatan Wali Kelas
                    </th>
                    {filterSemester === 'Genap' && (
                      <th scope="col" className="px-4 py-3.5 w-52 text-center">
                        Status Kenaikan
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredSiswa.map((siswa, idx) => {
                    const isRowGenerating = aiGeneratingNipd === siswa.nipd;
                    const isDraftAi = Boolean(aiDraftNipds[siswa.nipd]);
                    const noteId = `cw-note-${siswa.id}`;
                    const kenaikanId = `cw-kenaikan-${siswa.id}`;
                    return (
                      <tr key={siswa.id} className="hover:bg-primaryContainer/20 transition-colors">
                        <td className="px-4 py-4 text-center align-top font-semibold text-gray-500 tabular-nums pt-5">
                          {idx + 1}
                        </td>
                        <td className="px-4 py-4 align-top pt-5">
                          <div className="font-bold text-sm text-gray-900 leading-snug">
                            {siswa.nama}
                          </div>
                          <div className="text-xs text-gray-500 mt-0.5 tabular-nums">
                            {siswa.nipd || '-'} / {siswa.nisn || '-'}
                          </div>
                        </td>
                        <td className="px-4 py-4 align-top">
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <div>
                              {isDraftAi && (
                                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                                  <Sparkles className="w-3 h-3" aria-hidden="true" />
                                  <span>Draft AI (belum disimpan)</span>
                                </span>
                              )}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleGenerateSingleAI(siswa)}
                              disabled={isAnyAiBusy || isSavingCatatan}
                              title="Buat catatan otomatis berdasarkan keseluruhan nilai, capaian TP, kokurikuler, ekskul, dan kehadiran rapor siswa ini"
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 disabled:opacity-50 transition"
                            >
                              {isRowGenerating ? (
                                <>
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                                  <span>Menyusun...</span>
                                </>
                              ) : (
                                <>
                                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>Generate AI</span>
                                </>
                              )}
                            </button>
                          </div>
                          <textarea
                            id={noteId}
                            aria-label={`Catatan wali untuk ${siswa.nama}`}
                            value={catatanData[siswa.nipd]?.catatan || ''}
                            onChange={(e) =>
                              handleCatatanChange(siswa.nipd, 'catatan', e.target.value)
                            }
                            rows={3}
                            placeholder="Tulis catatan di sini atau klik Generate AI..."
                            className={`w-full px-3.5 py-2.5 border rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-sm leading-relaxed transition ${
                              isDraftAi
                                ? 'border-indigo-300 bg-indigo-50/30 text-gray-900'
                                : 'border-gray-200 bg-gray-50 focus:bg-white text-gray-900'
                            }`}
                          />
                        </td>
                        {filterSemester === 'Genap' && (
                          <td className="px-4 py-4 align-top pt-11">
                            <select
                              id={kenaikanId}
                              aria-label={`Status kenaikan kelas ${siswa.nama}`}
                              value={catatanData[siswa.nipd]?.kenaikan_kelas || ''}
                              onChange={(e) =>
                                handleCatatanChange(siswa.nipd, 'kenaikan_kelas', e.target.value)
                              }
                              className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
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
          )}

          {!showSkeleton && dataSiswa.length > 0 && (
            <div className="px-4 sm:px-5 py-3.5 border-t border-gray-100 bg-bgSoft/70 flex justify-end">
              <button
                type="button"
                onClick={handleSaveAll}
                disabled={isSavingCatatan || isAnyAiBusy}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs sm:text-sm font-bold shadow-sm transition disabled:opacity-50"
              >
                {isSavingCatatan ? (
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Save className="w-4 h-4" aria-hidden="true" />
                )}
                <span>{isSavingCatatan ? 'Menyimpan...' : 'Simpan Semua Catatan'}</span>
              </button>
            </div>
          )}
        </section>
      </div>

      {/* Centered Floating Overlay saat menyimpan (Standar 4A) */}
      {isSavingCatatan && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-slate-900/25 backdrop-blur-[2px] flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl border border-gray-200 shadow-2xl px-6 py-5 flex items-center gap-3.5">
            <Loader2 className="w-5 h-5 animate-spin text-primary shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-bold text-gray-900">Menyimpan Catatan Wali</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Mohon tunggu hingga seluruh catatan tersimpan...
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
