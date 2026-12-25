import { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../services/supabaseClient';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import { QRCodeSVG } from 'qrcode.react';
import {
  QrCode,
  Printer,
  School,
  Filter,
  ShieldAlert,
  DollarSign,
  CheckSquare,
  Square,
  Building,
  X,
  BookOpen,
  RotateCcw,
} from 'lucide-react';
import Swal from 'sweetalert2';

export default function CetakQrPresensiGuru() {
  const stickyHeaderRef = useStickyPageHeader();
  const navigate = useNavigate();
  const [kelasList, setKelasList] = useState([]);
  const [ruangList, setRuangList] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthorized, setIsAuthorized] = useState(null);
  const [activeTab, setActiveTab] = useState('semua'); // 'semua' | 'kehadiran' | 'kbm'
  const [dataLembaga, setDataLembaga] = useState(null);

  // State Filter Ceklis Beberapa Ruangan & Kelas
  const [selectedRuangIds, setSelectedRuangIds] = useState([]);
  const [selectedKelasIds, setSelectedKelasIds] = useState([]);
  const [isFilterModalOpen, setIsFilterModalOpen] = useState(false);

  useEffect(() => {
    checkRoleAndFetch();
  }, []);

  const checkRoleAndFetch = async () => {
    setIsLoading(true);
    const userSession = localStorage.getItem('user_guru');
    if (!userSession) {
      navigate('/login-guru');
      return;
    }

    try {
      const userObj = JSON.parse(userSession);
      let allowed = userObj?.role === 'admin';

      if (!allowed && userObj?.id) {
        const { data: jData } = await supabase.from('jabatan_guru').select('*').eq('guru_id', userObj.id).maybeSingle();
        if (jData) {
          const roles = [jData.jabatan_utama, jData.jabatan_lain_1, jData.jabatan_lain_2, jData.jabatan_lain_3].filter(Boolean);
          allowed = roles.some(r => {
            const lower = (r || '').toLowerCase();
            return lower.includes('kepala sekolah') || lower.includes('kepsek') || lower.includes('bendahara') || lower.includes('waka') || lower.includes('kurikulum') || lower.includes('operator') || lower.includes('admin');
          });
        }
      }

      setIsAuthorized(allowed);

      if (!allowed) {
        Swal.fire({
          icon: 'warning',
          title: 'Akses Dibatasi',
          text: 'Menu Cetak QR Code hanya dapat diakses oleh Kepala Sekolah, Bendahara, dan Waka. Kurikulum.',
          confirmButtonColor: '#1e3a8a',
          confirmButtonText: 'Buka Halaman Honor'
        }).then(() => {
          navigate('/rekap-honor-guru');
        });
        setIsLoading(false);
        return;
      }

      // If authorized, fetch data lembaga, kelas, dan ruang secara paralel
      const [lembagaRes, kelasRes, ruangRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase.from('data_kelas').select('*, data_ruang(id, kode_ruang, nama_ruang)').order('nama_kelas', { ascending: true }),
        supabase.from('data_ruang').select('*').order('nama_ruang', { ascending: true }),
      ]);

      if (lembagaRes.data) setDataLembaga(lembagaRes.data);
      if (kelasRes.error) throw kelasRes.error;

      const fetchedKelas = kelasRes.data || [];
      const fetchedRuang = ruangRes.data || [];

      setKelasList(fetchedKelas);
      setRuangList(fetchedRuang);

      // Default: ceklis semua ruangan dan semua kelas
      setSelectedRuangIds(fetchedRuang.map(r => r.id));
      setSelectedKelasIds(fetchedKelas.map(k => k.id));
    } catch (err) {
      console.error('Error fetching data:', err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal memuat data ruangan dan kelas.' });
    } finally {
      setIsLoading(false);
    }
  };

  const handlePrint = () => {
    window.print();
  };

  // Pemetaan Ruangan Kantor (untuk QR Kehadiran Masuk / Pulang) vs Ruangan Kelas
  const { officeRuangIds, ruangToKelasIdsMap } = useMemo(() => {
    const map = {};
    kelasList.forEach(k => {
      if (k.ruang_id) {
        if (!map[k.ruang_id]) map[k.ruang_id] = [];
        map[k.ruang_id].push(k.id);
      }
    });

    const offIds = ruangList
      .filter(r => {
        const hasLinkedClass = Array.isArray(map[r.id]) && map[r.id].length > 0;
        const nameLower = (r.nama_ruang || '').toLowerCase();
        return !hasLinkedClass && (nameLower.includes('kantor') || nameLower.includes('teras') || nameLower.includes('guru') || nameLower.includes('gerbang'));
      })
      .map(r => r.id);

    return { officeRuangIds: offIds, ruangToKelasIdsMap: map };
  }, [ruangList, kelasList]);

  // Toggle ceklis 1 Ruangan (sinkron dengan kelas yang menempati ruangan tersebut)
  const handleToggleRuang = (ruangId) => {
    const isCurrentlySelected = selectedRuangIds.includes(ruangId);
    const linkedKelasIds = ruangToKelasIdsMap[ruangId] || [];

    if (isCurrentlySelected) {
      setSelectedRuangIds(prev => prev.filter(id => id !== ruangId));
      if (linkedKelasIds.length > 0) {
        setSelectedKelasIds(prev => prev.filter(kId => !linkedKelasIds.includes(kId)));
      }
    } else {
      setSelectedRuangIds(prev => [...prev, ruangId]);
      if (linkedKelasIds.length > 0) {
        setSelectedKelasIds(prev => Array.from(new Set([...prev, ...linkedKelasIds])));
      }
    }
  };

  // Toggle ceklis 1 Kelas (sinkron dengan ruang_id kelas tersebut)
  const handleToggleKelas = (kelasObj) => {
    const kelasId = kelasObj.id;
    const ruangId = kelasObj.ruang_id;
    const isCurrentlySelected = selectedKelasIds.includes(kelasId);

    if (isCurrentlySelected) {
      const nextKelasIds = selectedKelasIds.filter(id => id !== kelasId);
      setSelectedKelasIds(nextKelasIds);
      if (ruangId) {
        const siblingKelasIds = ruangToKelasIdsMap[ruangId] || [];
        const anySiblingStillSelected = siblingKelasIds.some(id => nextKelasIds.includes(id));
        if (!anySiblingStillSelected) {
          setSelectedRuangIds(prev => prev.filter(rId => rId !== ruangId));
        }
      }
    } else {
      setSelectedKelasIds(prev => [...prev, kelasId]);
      if (ruangId && !selectedRuangIds.includes(ruangId)) {
        setSelectedRuangIds(prev => [...prev, ruangId]);
      }
    }
  };

  const handleSelectAllRuang = () => {
    const allRIds = ruangList.map(r => r.id);
    setSelectedRuangIds(allRIds);
    // Ikut ceklis semua kelas yang berada di dalam ruangan
    const linkedKIds = kelasList.filter(k => k.ruang_id && allRIds.includes(k.ruang_id)).map(k => k.id);
    setSelectedKelasIds(prev => Array.from(new Set([...prev, ...linkedKIds])));
  };

  const handleClearAllRuang = () => {
    setSelectedRuangIds([]);
    // Kosongkan juga kelas yang terhubung ke ruangan
    const linkedKIds = kelasList.filter(k => k.ruang_id).map(k => k.id);
    setSelectedKelasIds(prev => prev.filter(id => !linkedKIds.includes(id)));
  };

  const handleSelectAllKelas = () => {
    setSelectedKelasIds(kelasList.map(k => k.id));
    const kRuangIds = kelasList.map(k => k.ruang_id).filter(Boolean);
    setSelectedRuangIds(prev => Array.from(new Set([...prev, ...kRuangIds])));
  };

  const handleClearAllKelas = () => {
    const kRuangIds = kelasList.map(k => k.ruang_id).filter(Boolean);
    setSelectedKelasIds([]);
    setSelectedRuangIds(prev => prev.filter(rId => !kRuangIds.includes(rId)));
  };

  const handleResetAllFilters = () => {
    setSelectedRuangIds(ruangList.map(r => r.id));
    setSelectedKelasIds(kelasList.map(k => k.id));
    setActiveTab('semua');
  };

  // Cari ruangan Teras Kantor & Kantor (jika ada di data_ruang)
  const terasKantorRuang = useMemo(
    () => ruangList.find(r => (r.nama_ruang || '').toLowerCase().includes('teras')),
    [ruangList]
  );
  const dalamKantorRuang = useMemo(
    () =>
      ruangList.find(r => {
        const lower = (r.nama_ruang || '').toLowerCase();
        return lower === 'kantor' || (lower.includes('kantor') && !lower.includes('teras') && !lower.includes('mdta'));
      }),
    [ruangList]
  );

  // Generate All QR Item definitions
  const qrKehadiranMasuk = {
    id: 'kehadiran-masuk',
    title: 'ABSEN KEHADIRAN: MASUK',
    posisi: terasKantorRuang
      ? `Ditempel di LUAR PINTU Gerbang / ${terasKantorRuang.nama_ruang}`
      : 'Ditempel di LUAR PINTU Gerbang / Kantor',
    nama_ruang: terasKantorRuang?.nama_ruang || 'Teras Kantor',
    ruang_id: terasKantorRuang?.id || null,
    deskripsi: 'Scan saat baru tiba di sekolah untuk mendapatkan honor kehadiran Rp 5.000 (Wajib s/d 08:00)',
    type: 'GURU_KEHADIRAN',
    action: 'MASUK',
    color: '#1e3a8a',
    payload: JSON.stringify({
      app: 'SMPITHM',
      type: 'GURU_KEHADIRAN',
      action: 'MASUK',
      label: 'Pintu Masuk Sekolah'
    })
  };

  const qrKehadiranPulang = {
    id: 'kehadiran-pulang',
    title: 'ABSEN KEHADIRAN: PULANG',
    posisi: dalamKantorRuang
      ? `Ditempel di DALAM Ruang Guru / ${dalamKantorRuang.nama_ruang}`
      : 'Ditempel di DALAM Ruang Guru / Kantor',
    nama_ruang: dalamKantorRuang?.nama_ruang || 'Kantor',
    ruang_id: dalamKantorRuang?.id || null,
    deskripsi: 'Scan saat selesai jam kerja sebelum meninggalkan sekolah (Wajib mulai 13:00)',
    type: 'GURU_KEHADIRAN',
    action: 'PULANG',
    color: '#047857',
    payload: JSON.stringify({
      app: 'SMPITHM',
      type: 'GURU_KEHADIRAN',
      action: 'PULANG',
      label: 'Pintu Keluar / Ruang Guru'
    })
  };

  const allKehadiranQrs = [qrKehadiranMasuk, qrKehadiranPulang];

  // Filter Kehadiran berdasarkan ceklis Ruangan Kantor
  const filteredKehadiranQrs = allKehadiranQrs.filter(item => {
    if (officeRuangIds.length === 0) return true;
    if (item.ruang_id) {
      return selectedRuangIds.includes(item.ruang_id);
    }
    return officeRuangIds.some(id => selectedRuangIds.includes(id));
  });

  const allQrKbmList = kelasList.flatMap((k) => {
    const namaRuang = k.data_ruang?.nama_ruang || ruangList.find(r => r.id === k.ruang_id)?.nama_ruang || '';
    const infoRuang = namaRuang ? ` (${namaRuang})` : '';
    return [
      {
        id: `kbm-masuk-${k.id}`,
        title: `KBM MASUK: KELAS ${k.nama_kelas}`,
        posisi: `Ditempel di LUAR PINTU Kelas ${k.nama_kelas}${infoRuang}`,
        deskripsi: `Scan oleh Guru Mapel / Guru Pengganti saat MASUK memulai jam pelajaran (${k.nama_kelas})`,
        type: 'GURU_KBM',
        action: 'MASUK',
        kelas_id: k.id,
        ruang_id: k.ruang_id,
        nama_kelas: k.nama_kelas,
        nama_ruang: namaRuang,
        color: '#d97706',
        payload: JSON.stringify({
          app: 'SMPITHM',
          type: 'GURU_KBM',
          action: 'MASUK',
          kelas_id: k.id,
          nama_kelas: k.nama_kelas,
          posisi: `Luar Pintu Kelas ${k.nama_kelas}`
        })
      },
      {
        id: `kbm-keluar-${k.id}`,
        title: `KBM KELUAR: KELAS ${k.nama_kelas}`,
        posisi: `Ditempel di DALAM RUANG Kelas ${k.nama_kelas}${infoRuang}`,
        deskripsi: `Scan oleh Guru Mapel / Pengganti saat SELESAI mengajar sebelum keluar dari kelas (${k.nama_kelas})`,
        type: 'GURU_KBM',
        action: 'KELUAR',
        kelas_id: k.id,
        ruang_id: k.ruang_id,
        nama_kelas: k.nama_kelas,
        nama_ruang: namaRuang,
        color: '#7c3aed',
        payload: JSON.stringify({
          app: 'SMPITHM',
          type: 'GURU_KBM',
          action: 'KELUAR',
          kelas_id: k.id,
          nama_kelas: k.nama_kelas,
          posisi: `Dalam Ruang Kelas ${k.nama_kelas}`
        })
      }
    ];
  });

  // Filter QR KBM berdasarkan ceklis Kelas & Ruangan
  const filteredQrKbmList = allQrKbmList.filter(item => {
    const isKelasChecked = selectedKelasIds.includes(item.kelas_id);
    const isRuangChecked = item.ruang_id ? selectedRuangIds.includes(item.ruang_id) : true;
    return isKelasChecked && isRuangChecked;
  });

  let displayedQrs = [];
  if (activeTab === 'semua') {
    displayedQrs = [...filteredKehadiranQrs, ...filteredQrKbmList];
  } else if (activeTab === 'kehadiran') {
    displayedQrs = filteredKehadiranQrs;
  } else if (activeTab === 'kbm') {
    displayedQrs = filteredQrKbmList;
  }

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] text-gray-500">
        <div className="w-10 h-10 border-4 border-primary border-t-transparent rounded-full animate-spin mb-3"></div>
        <p className="text-sm font-medium">Memeriksa hak akses & data...</p>
      </div>
    );
  }

  if (isAuthorized === false) {
    return (
      <div className="max-w-md mx-auto my-12 bg-white p-8 rounded-3xl border border-red-100 shadow-sm text-center">
        <ShieldAlert className="w-16 h-16 text-red-500 mx-auto mb-4" />
        <h3 className="text-xl font-bold text-gray-800 mb-2">Akses Dibatasi</h3>
        <p className="text-sm text-gray-600 mb-6">
          Halaman Cetak QR Code hanya dapat diakses oleh Kepala Sekolah, Bendahara, dan Waka. Kurikulum.
        </p>
        <button
          onClick={() => navigate('/rekap-honor-guru')}
          className="w-full flex items-center justify-center gap-2 bg-primary hover:bg-primary/90 text-white font-bold py-3 rounded-xl transition shadow"
        >
          <DollarSign size={18} /> Buka Rekap Honor Saya
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-16 space-y-[26px]">
      {/* Sticky Page Header (Hidden on Print — Standar SMP IT HM 4B + Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <QrCode size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Generator &amp; Cetak QR Presensi Guru
              </h1>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-0.5 truncate">
                Cetak stiker QR Code resmi untuk pintu gerbang/kantor (Kehadiran) dan pintu kelas (KBM Mengajar).
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFilterModalOpen(true)}
              className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 text-primary border border-indigo-200 px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-semibold transition cursor-pointer"
              title="Pilih Ruangan & Kelas yang akan dicetak"
            >
              <Filter size={15} />
              <span>Pilih Ruangan &amp; Kelas ({selectedRuangIds.length + selectedKelasIds.length})</span>
            </button>
            <button
              type="button"
              onClick={handleResetAllFilters}
              className="inline-flex items-center gap-1.5 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-semibold transition cursor-pointer"
              title="Reset Semua Filter"
            >
              <RotateCcw size={15} />
              <span>Reset</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              disabled={displayedQrs.length === 0}
              className="inline-flex items-center gap-1.5 bg-primary hover:bg-indigo-900 disabled:opacity-50 text-white px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold shadow-xs transition cursor-pointer"
            >
              <Printer size={15} />
              <span>Cetak QR Terpilih ({displayedQrs.length})</span>
            </button>
          </div>
        </div>
      </header>

      {/* Popup Modal Ceklis Ruangan & Kelas (Hidden on Print) */}
      {isFilterModalOpen && (
        <div
          className="print:hidden fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setIsFilterModalOpen(false)}
        >
          <div
            className="bg-white rounded-[16px] border border-gray-200 shadow-2xl w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 bg-primary text-white flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Filter size={18} />
                <div className="min-w-0">
                  <h3 className="text-[16px] font-bold leading-tight truncate">
                    Pilih Ruangan &amp; Kelas
                  </h3>
                  <p className="text-[12px] text-white/80">
                    Menampilkan {displayedQrs.length} stiker QR Code terpilih
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsFilterModalOpen(false)}
                className="p-1.5 rounded-[10px] hover:bg-white/15 text-white transition cursor-pointer"
                aria-label="Tutup popup filter"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* 1. Filter Ceklis Ruangan */}
              <div className="bg-slate-50/80 border border-slate-200 rounded-[12px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <Building size={15} className="text-primary" />
                    <span className="text-[11px] font-bold text-gray-800 uppercase tracking-wider">
                      Ruangan ({selectedRuangIds.length}/{ruangList.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllRuang}
                      className="px-2.5 py-1 text-[11px] font-bold bg-primaryContainer hover:bg-indigo-100 text-primary rounded-lg border border-indigo-200 transition cursor-pointer"
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllRuang}
                      className="px-2.5 py-1 text-[11px] font-bold bg-white hover:bg-gray-100 text-gray-600 rounded-lg border border-gray-200 transition cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                {ruangList.length === 0 ? (
                  <p className="text-xs text-gray-400 italic py-2">Belum ada data ruangan.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto pr-1">
                    {ruangList.map((r) => {
                      const isChecked = selectedRuangIds.includes(r.id);
                      const linkedKelasNames = kelasList
                        .filter((k) => k.ruang_id === r.id)
                        .map((k) => k.nama_kelas)
                        .join(', ');
                      const isOffice = officeRuangIds.includes(r.id);

                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => handleToggleRuang(r.id)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs transition cursor-pointer ${
                            isChecked
                              ? 'bg-primary border-primary text-white font-bold shadow-xs'
                              : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          {isChecked ? (
                            <CheckSquare size={14} className="text-white shrink-0" />
                          ) : (
                            <Square size={14} className="text-gray-400 shrink-0" />
                          )}
                          <span>{r.nama_ruang}</span>
                          {linkedKelasNames ? (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                isChecked ? 'bg-white/20 text-white' : 'bg-primaryContainer text-primary'
                              }`}
                            >
                              {linkedKelasNames}
                            </span>
                          ) : isOffice ? (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                isChecked ? 'bg-white/20 text-white' : 'bg-emerald-50 text-emerald-700'
                              }`}
                            >
                              Kehadiran
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* 2. Filter Ceklis Kelas */}
              <div className="bg-slate-50/80 border border-slate-200 rounded-[12px] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <BookOpen size={15} className="text-primary" />
                    <span className="text-[11px] font-bold text-gray-800 uppercase tracking-wider">
                      Kelas ({selectedKelasIds.length}/{kelasList.length})
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleSelectAllKelas}
                      className="px-2.5 py-1 text-[11px] font-bold bg-primaryContainer hover:bg-indigo-100 text-primary rounded-lg border border-indigo-200 transition cursor-pointer"
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={handleClearAllKelas}
                      className="px-2.5 py-1 text-[11px] font-bold bg-white hover:bg-gray-100 text-gray-600 rounded-lg border border-gray-200 transition cursor-pointer"
                    >
                      Kosongkan
                    </button>
                  </div>
                </div>

                {kelasList.length === 0 ? (
                  <p className="text-xs text-gray-400 italic py-2">Belum ada data kelas.</p>
                ) : (
                  <div className="flex flex-wrap gap-2 max-h-60 overflow-y-auto pr-1">
                    {kelasList.map((k) => {
                      const isChecked = selectedKelasIds.includes(k.id);
                      const namaRuang =
                        k.data_ruang?.nama_ruang ||
                        ruangList.find((r) => r.id === k.ruang_id)?.nama_ruang ||
                        '';

                      return (
                        <button
                          key={k.id}
                          type="button"
                          onClick={() => handleToggleKelas(k)}
                          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs transition cursor-pointer ${
                            isChecked
                              ? 'bg-primary border-primary text-white font-bold shadow-xs'
                              : 'bg-white border-gray-200 text-gray-700 hover:bg-gray-50 font-medium'
                          }`}
                        >
                          {isChecked ? (
                            <CheckSquare size={14} className="text-white shrink-0" />
                          ) : (
                            <Square size={14} className="text-gray-400 shrink-0" />
                          )}
                          <span>Kelas {k.nama_kelas}</span>
                          {namaRuang && (
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-bold ${
                                isChecked ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                              }`}
                            >
                              {namaRuang}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-3.5 border-t border-gray-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleResetAllFilters}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-[13px] font-semibold text-gray-600 hover:bg-gray-100 rounded-[10px] transition cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Reset Pilihan</span>
              </button>
              <button
                type="button"
                onClick={() => setIsFilterModalOpen(false)}
                className="px-5 py-2.5 text-[13px] font-bold bg-primary hover:bg-indigo-900 text-white rounded-[10px] transition cursor-pointer"
              >
                Selesai ({displayedQrs.length} QR)
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tabs Filter Kategori QR (Hidden on Print) */}
      <div className="print:hidden flex flex-wrap items-center gap-2 border-b border-gray-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('semua')}
          className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition cursor-pointer ${activeTab === 'semua' ? 'bg-primary text-white shadow-xs' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}
        >
          Semua QR Terpilih ({filteredKehadiranQrs.length + filteredQrKbmList.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('kehadiran')}
          className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition cursor-pointer ${activeTab === 'kehadiran' ? 'bg-primary text-white shadow-xs' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}
        >
          QR Kehadiran Sekolah ({filteredKehadiranQrs.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('kbm')}
          className={`px-4 py-2.5 rounded-[10px] text-[13px] leading-none font-bold transition cursor-pointer ${activeTab === 'kbm' ? 'bg-primary text-white shadow-xs' : 'bg-white border border-gray-200 text-gray-700 hover:bg-gray-50'}`}
        >
          QR KBM Kelas ({filteredQrKbmList.length})
        </button>
      </div>

      {/* QR Code Cards Grid (Designed for Screen & Print) */}
      {displayedQrs.length === 0 ? (
        <div className="print:hidden bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center space-y-2">
          <QrCode size={40} className="text-gray-300 mx-auto" />
          <h4 className="text-sm font-bold text-gray-700">Tidak Ada QR Code yang Terpilih</h4>
          <p className="text-xs text-gray-500">
            Silakan ceklis minimal satu <b>Ruangan</b> atau <b>Kelas</b> pada panel filter di atas untuk menampilkan dan mencetak stiker QR Code.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 print:grid-cols-2 print:gap-4 print:m-0">
          {displayedQrs.map((item) => (
            <div
              key={item.id}
              className="bg-white rounded-3xl border-2 border-gray-800 p-6 flex flex-col items-center text-center shadow-md print:shadow-none print:rounded-2xl print:border-2 print:border-black print:p-4 print:break-inside-avoid relative overflow-hidden"
            >
              {/* Header Badge */}
              <div className="flex items-center gap-2 mb-3">
                {dataLembaga?.logo_url && (
                  <img
                    src={dataLembaga.logo_url}
                    alt="Logo"
                    className="w-8 h-8 object-contain"
                    onError={(e) => { e.target.style.display = 'none'; }}
                  />
                )}
                <div>
                  <h4 className="text-xs font-black tracking-wider uppercase text-gray-900">{dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</h4>
                  <p className="text-[9px] text-gray-500 font-medium">Sistem Presensi Digital Guru</p>
                </div>
              </div>

              {/* Title Banner */}
              <div
                className="w-full py-2 px-3 rounded-xl font-black text-xs text-white uppercase tracking-wider mb-4 shadow-sm"
                style={{ backgroundColor: item.color }}
              >
                {item.title}
              </div>

              {/* QR Code SVG */}
              <div className="p-3 bg-white border-2 border-gray-200 rounded-2xl shadow-inner mb-4 flex items-center justify-center">
                <QRCodeSVG
                  value={item.payload}
                  size={180}
                  level="H"
                  includeMargin={false}
                />
              </div>

              {/* Posisi & Petunjuk */}
              <div className="w-full bg-gray-50 rounded-xl p-2.5 border border-gray-200 mb-3 text-left">
                <p className="text-[10px] font-bold text-gray-500 uppercase">Lokasi Penempelan:</p>
                <p className="text-xs font-black text-gray-800">{item.posisi}</p>
              </div>

              <p className="text-[10px] text-gray-500 leading-tight">
                {item.deskripsi}
              </p>

              <div className="w-full border-t border-dashed border-gray-300 mt-4 pt-2 flex justify-between items-center text-[9px] text-gray-400 font-mono">
                <span>SCAN DENGAN APLIKASI SIAKAD MOBILE</span>
                <span>KODE: {item.action}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
