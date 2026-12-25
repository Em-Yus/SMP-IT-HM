import React, { useEffect, useMemo, useState } from 'react';
import Swal from 'sweetalert2';
import {
  Building,
  RefreshCw,
  Printer,
  LayoutGrid,
  Save,
  Shuffle,
  Search,
  RotateCcw,
  X,
  Loader2,
  Check,
  Users,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import {
  distributeStudentsEvenlyByClass,
  buildRoomSeatingOrder,
  buildRoomsForPrint,
  generateDenahTempatDudukHtml,
  generateKartuMejaHtml,
} from '../../utils/cbtRuangHelper';

function getRuangDefaultForSiswa(siswa, kList, rList) {
  const sKelas = (siswa?.kelas || '').trim().toLowerCase();
  const validRuang = (rList || []).filter((r) => !String(r.nama_ruang || '').toLowerCase().includes('kantor'));
  const matchedK = (kList || []).find((k) => (k.nama_kelas || '').trim().toLowerCase() === sKelas);
  if (matchedK && matchedK.ruang_id) return String(matchedK.ruang_id);
  if (validRuang.length > 0) return String(validRuang[0].id);
  return rList?.[0] ? String(rList[0].id) : '1';
}

export default function CbtRuangPeserta() {
  const stickyHeaderRef = useStickyPageHeader();

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [siswaList, setSiswaList] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [ruangList, setRuangList] = useState([]);
  const [jadwalList, setJadwalList] = useState([]);
  const [activeSop, setActiveSop] = useState(null);
  const [activePanitia, setActivePanitia] = useState(null);

  const [modeRuang, setModeRuang] = useState('default'); // 'default' | 'acak' | 'custom'
  const [selectedActiveRuangIds, setSelectedActiveRuangIds] = useState([]);
  const [selectedExamKelasNames, setSelectedExamKelasNames] = useState([]);
  const [alokasiRuangMap, setAlokasiRuangMap] = useState({});
  const [alokasiSeatMap, setAlokasiSeatMap] = useState({});
  const [applyToAllJadwal, setApplyToAllJadwal] = useState(true);

  const [filterRuangId, setFilterRuangId] = useState('Semua');
  const [filterKelas, setFilterKelas] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  // Modal Pilih Ruangan untuk Cetak Denah Duduk / Kartu Meja
  const [printDocType, setPrintDocType] = useState(null); // null | 'denah' | 'kartu'
  const [printRooms, setPrintRooms] = useState([]);
  const [printingRoomId, setPrintingRoomId] = useState(null);

  const fetchData = async (isSoft = false) => {
    if (isSoft) setIsRefreshing(true);
    else setIsInitialLoading(true);

    try {
      const [sRes, kRes, rRes, jRes, sopRes, panRes, allocRes] = await Promise.all([
        supabase
          .from('data_siswa')
          .select('id, nama, nipd, nisn, kelas, foto_url, status_keaktifan')
          .eq('status_keaktifan', 'Aktif')
          .neq('kelas', 'Calon Siswa')
          .order('kelas', { ascending: true })
          .order('nama', { ascending: true }),
        supabase.from('data_kelas').select('id, nama_kelas, ruang_id').order('nama_kelas'),
        supabase.from('data_ruang').select('id, nama_ruang, kode_ruang').order('nama_ruang'),
        supabase.from('cbt_jadwal_ujian').select('id, jenis_ujian, mode_ruang').order('id', { ascending: false }),
        supabase.from('cbt_sop_persetujuan').select('jenis_ujian').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_sk_panitia').select('tahun_pelajaran').neq('status', 'diberhentikan').order('updated_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_peserta_ruang').select('siswa_id, ruang_id, jadwal_id, nomor_meja').order('id', { ascending: false }),
      ]);

      const allSiswa = sRes.data || [];
      const kList = kRes.data || [];
      const rList = rRes.data || [];
      const jList = jRes.data || [];
      setSiswaList(allSiswa);
      setKelasList(kList);
      setRuangList(rList);
      setJadwalList(jList);
      setActiveSop(sopRes.data || null);
      setActivePanitia(panRes.data || null);

      const allRIds = rList.map((r) => String(r.id));
      setSelectedActiveRuangIds(allRIds);

      const latestMode = jList[0]?.mode_ruang || 'default';
      setModeRuang(latestMode);

      const allDistinctKelas = Array.from(
        new Set(allSiswa.map((s) => s.kelas).filter(Boolean))
      ).sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true }));

      const anyAlloc = allocRes.data || [];
      let existingAlloc = [];
      if (anyAlloc.length > 0) {
        const refJadwalId = jList[0]?.id
          ? (anyAlloc.find((a) => String(a.jadwal_id) === String(jList[0].id))?.jadwal_id ?? anyAlloc[0].jadwal_id)
          : anyAlloc[0].jadwal_id;
        existingAlloc = anyAlloc.filter((a) => String(a.jadwal_id) === String(refJadwalId));
      }

      const newMap = {};
      const seatMap = {};
      if (existingAlloc.length > 0) {
        const allocSiswaIds = new Set();
        existingAlloc.forEach((a) => {
          newMap[String(a.siswa_id)] = String(a.ruang_id);
          allocSiswaIds.add(String(a.siswa_id));
          if (a.nomor_meja) seatMap[String(a.siswa_id)] = Number(a.nomor_meja);
        });
        const allocatedKelas = Array.from(
          new Set(allSiswa.filter((s) => allocSiswaIds.has(String(s.id))).map((s) => s.kelas).filter(Boolean))
        );
        setSelectedExamKelasNames(allocatedKelas.length > 0 ? allocatedKelas : allDistinctKelas);
      } else {
        setSelectedExamKelasNames(allDistinctKelas);
        allSiswa.forEach((s) => {
          newMap[String(s.id)] = getRuangDefaultForSiswa(s, kList, rList);
        });
      }
      setAlokasiRuangMap(newMap);
      setAlokasiSeatMap(seatMap);
    } catch (err) {
      console.error('Gagal memuat Pengaturan Ruang Peserta:', err);
      Swal.fire('Gagal Memuat', err?.message || 'Tidak dapat memuat data ruang peserta.', 'error');
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const availableExamKelasNames = useMemo(
    () =>
      Array.from(new Set((siswaList || []).map((s) => s.kelas).filter(Boolean))).sort((a, b) =>
        String(a).localeCompare(String(b), 'id', { numeric: true })
      ),
    [siswaList]
  );

  const eligibleSiswaList = useMemo(() => {
    const allowedSet = new Set(selectedExamKelasNames);
    return (siswaList || []).filter((s) => allowedSet.has(s.kelas));
  }, [siswaList, selectedExamKelasNames]);

  const ruangMap = useMemo(() => {
    const m = new Map();
    ruangList.forEach((r) => m.set(String(r.id), r));
    return m;
  }, [ruangList]);

  const kpiStats = useMemo(() => {
    const allocatedIds = eligibleSiswaList.filter((s) => Boolean(alokasiRuangMap[String(s.id)]));
    const usedRooms = new Set(allocatedIds.map((s) => String(alokasiRuangMap[String(s.id)])));
    return {
      totalSiswa: siswaList.length,
      pesertaTerpilih: eligibleSiswaList.length,
      ruangTerisi: usedRooms.size,
      totalRuang: ruangList.length,
    };
  }, [siswaList.length, eligibleSiswaList, alokasiRuangMap, ruangList.length]);

  const filteredSiswa = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return eligibleSiswaList.filter((s) => {
      const rId = String(alokasiRuangMap[String(s.id)] || '');
      if (filterRuangId !== 'Semua' && rId !== String(filterRuangId)) return false;
      if (filterKelas !== 'Semua' && String(s.kelas || '') !== filterKelas) return false;
      if (q) {
        const rName = ruangMap.get(rId)?.nama_ruang || '';
        const hay = `${s.nama || ''} ${s.nipd || ''} ${s.kelas || ''} ${rName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [eligibleSiswaList, alokasiRuangMap, filterRuangId, filterKelas, searchQuery, ruangMap]);

  const handleToggleExamKelas = (kelasName) => {
    const checked = selectedExamKelasNames.includes(kelasName);
    const next = checked
      ? selectedExamKelasNames.filter((k) => k !== kelasName)
      : [...selectedExamKelasNames, kelasName];
    setSelectedExamKelasNames(next);

    if (checked) {
      const removed = new Set(siswaList.filter((s) => s.kelas === kelasName).map((s) => String(s.id)));
      setAlokasiRuangMap((prev) => {
        const copy = { ...prev };
        removed.forEach((id) => delete copy[id]);
        return copy;
      });
      setAlokasiSeatMap((prev) => {
        const copy = { ...prev };
        removed.forEach((id) => delete copy[id]);
        return copy;
      });
    } else {
      const added = siswaList.filter((s) => s.kelas === kelasName);
      setAlokasiRuangMap((prev) => {
        const copy = { ...prev };
        added.forEach((s) => {
          if (!copy[String(s.id)]) copy[String(s.id)] = getRuangDefaultForSiswa(s, kelasList, ruangList);
        });
        return copy;
      });
    }
  };

  const handleResetDefault = () => {
    setModeRuang('default');
    const defMap = {};
    eligibleSiswaList.forEach((s) => {
      defMap[String(s.id)] = getRuangDefaultForSiswa(s, kelasList, ruangList);
    });
    setAlokasiRuangMap(defMap);
    setAlokasiSeatMap({});
  };

  const handleAcakMerata = () => {
    if (selectedActiveRuangIds.length === 0) {
      Swal.fire('Peringatan', 'Pilih minimal 1 ruangan aktif untuk pengacakan.', 'warning');
      return;
    }
    if (eligibleSiswaList.length === 0) {
      Swal.fire('Peringatan', 'Pilih minimal 1 kelas peserta ujian terlebih dahulu.', 'warning');
      return;
    }
    setModeRuang('acak');
    const newMap = distributeStudentsEvenlyByClass(eligibleSiswaList, selectedActiveRuangIds);
    const seatedRooms = buildRoomSeatingOrder(eligibleSiswaList, newMap, ruangList, 'acak');
    const newSeatMap = {};
    seatedRooms.forEach((rm) => {
      rm.seats.forEach((st) => {
        newSeatMap[String(st.id)] = st.nomor_meja;
      });
    });
    setAlokasiRuangMap(newMap);
    setAlokasiSeatMap(newSeatMap);
    Swal.fire(
      'Berhasil Diacak Merata',
      `${eligibleSiswaList.length} peserta telah diacak merata ke ${selectedActiveRuangIds.length} ruangan aktif.`,
      'success'
    );
  };

  const handleOpenPrintPicker = (docType) => {
    const roomsWithSeats = buildRoomsForPrint(
      eligibleSiswaList,
      alokasiRuangMap,
      ruangList,
      modeRuang,
      alokasiSeatMap
    );
    if (roomsWithSeats.length === 0) {
      Swal.fire('Info', 'Belum ada peserta yang dialokasikan ke ruangan.', 'info');
      return;
    }
    setPrintRooms(roomsWithSeats);
    setPrintDocType(docType);
  };

  const handlePrintDocument = async (docType, targetRuangId = null) => {
    try {
      setPrintingRoomId(String(targetRuangId || 'all'));
      const allRooms = buildRoomsForPrint(
        eligibleSiswaList,
        alokasiRuangMap,
        ruangList,
        modeRuang,
        alokasiSeatMap
      );
      const roomsWithSeats = targetRuangId
        ? allRooms.filter((r) => String(r.ruangId) === String(targetRuangId))
        : allRooms;

      if (roomsWithSeats.length === 0) {
        Swal.fire('Info', 'Belum ada peserta di ruangan tersebut.', 'info');
        return;
      }

      const { data: lembagaData } = await supabase
        .from('data_lembaga')
        .select('*')
        .limit(1)
        .maybeSingle();

      const jenisUjian = jadwalList[0]?.jenis_ujian || activeSop?.jenis_ujian || 'UJIAN CBT';
      const tahunAjaran = activePanitia?.tahun_pelajaran || '';

      const html =
        docType === 'denah'
          ? generateDenahTempatDudukHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran })
          : generateKartuMejaHtml({ roomsWithSeats, lembaga: lembagaData, jenisUjian, tahunAjaran });

      const winSize = docType === 'denah' ? 'width=1220,height=860' : 'width=960,height=780';
      const printWin = window.open('', '_blank', winSize);
      if (!printWin) {
        Swal.fire('Pop-up Diblokir', 'Izinkan pop-up pada browser untuk mencetak dokumen.', 'warning');
        return;
      }
      printWin.document.open();
      printWin.document.write(html);
      printWin.document.close();
      printWin.onload = () => {
        setTimeout(() => {
          printWin.focus();
          printWin.print();
        }, 350);
      };
    } catch (err) {
      Swal.fire('Gagal Mencetak', err?.message || 'Tidak dapat menyiapkan dokumen cetak.', 'error');
    } finally {
      setPrintingRoomId(null);
    }
  };

  const handleSave = async () => {
    if (eligibleSiswaList.length === 0) {
      Swal.fire('Peringatan', 'Pilih minimal 1 kelas peserta ujian sebelum menyimpan.', 'warning');
      return;
    }
    if (jadwalList.length === 0) {
      Swal.fire(
        'Belum Ada Jadwal Ujian',
        'Buat minimal 1 jadwal ujian di menu Jadwal Ujian terlebih dahulu agar alokasi ruang dapat ditautkan.',
        'info'
      );
      return;
    }

    setSaving(true);
    try {
      const targetJadwalIds = applyToAllJadwal
        ? jadwalList.map((j) => j.id)
        : [jadwalList[0].id];

      await supabase
        .from('cbt_jadwal_ujian')
        .update({ mode_ruang: modeRuang })
        .in('id', targetJadwalIds);

      await supabase
        .from('cbt_peserta_ruang')
        .delete()
        .in('jadwal_id', targetJadwalIds);

      const seatedRooms =
        modeRuang === 'acak' && Object.keys(alokasiSeatMap).length > 0
          ? buildRoomsForPrint(eligibleSiswaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap)
          : buildRoomSeatingOrder(eligibleSiswaList, alokasiRuangMap, ruangList, modeRuang);

      const newSeatMap = {};
      const payload = [];
      targetJadwalIds.forEach((jId) => {
        seatedRooms.forEach((room) => {
          room.seats.forEach((seat, idx) => {
            const seatNo = idx + 1;
            newSeatMap[String(seat.id)] = seatNo;
            payload.push({
              jadwal_id: jId,
              siswa_id: Number(seat.id),
              ruang_id: Number(room.ruangId),
              nomor_meja: seatNo,
            });
          });
        });
      });
      setAlokasiSeatMap(newSeatMap);

      for (let i = 0; i < payload.length; i += 500) {
        const { error } = await supabase.from('cbt_peserta_ruang').insert(payload.slice(i, i + 500));
        if (error) throw error;
      }

      Swal.fire({
        icon: 'success',
        title: 'Pengaturan Ruang Disimpan',
        text: `Mode ${modeRuang.toUpperCase()} diterapkan untuk ${targetJadwalIds.length} jadwal ujian.`,
        timer: 2000,
        showConfirmButton: false,
      });
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err?.message || 'Terjadi kesalahan saat menyimpan.', 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen pb-12">
      {/* Sticky Page Header */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Building size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Pengaturan Ruang Peserta
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Alokasi ruang &amp; kursi ujian, cetak denah tempat duduk, &amp; cetak kartu meja
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchData(true)}
              disabled={isRefreshing || isInitialLoading}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenPrintPicker('denah')}
              disabled={isInitialLoading || eligibleSiswaList.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <Printer size={14} />
              <span>Cetak Denah</span>
            </button>
            <button
              type="button"
              onClick={() => handleOpenPrintPicker('kartu')}
              disabled={isInitialLoading || eligibleSiswaList.length === 0}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition cursor-pointer disabled:opacity-50"
            >
              <LayoutGrid size={14} />
              <span>Cetak Kartu Meja</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving || isInitialLoading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white text-xs font-bold shadow-sm transition cursor-pointer disabled:opacity-50"
            >
              {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
              <span>{saving ? 'Menyimpan...' : 'Simpan Ruang'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* 4 Kartu KPI Seragam Putih */}
      {isInitialLoading ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-24 rounded-2xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-5">
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Total Siswa Aktif
            </p>
            <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">
              {kpiStats.totalSiswa}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Seluruh rombel aktif</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Peserta Ujian
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {kpiStats.pesertaTerpilih}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">{selectedExamKelasNames.length} kelas dipilih</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Ruangan Terisi
            </p>
            <p className="text-2xl font-extrabold text-gray-900 tabular-nums mt-1">
              {kpiStats.ruangTerisi} / {kpiStats.totalRuang}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Siap cetak denah &amp; kartu</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Mode Alokasi
            </p>
            <p className="text-2xl font-extrabold text-primary uppercase mt-1">{modeRuang}</p>
            <p className="text-xs text-gray-500 mt-0.5">Default / Acak / Custom</p>
          </div>
        </div>
      )}

      {/* Panel Kontrol Mode, Kelas Peserta, & Ruangan Aktif */}
      {!isInitialLoading && (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 mb-5 shadow-sm space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {[
                { id: 'default', label: 'Mode Default (Per Kelas)' },
                { id: 'acak', label: 'Mode Acak Merata' },
                { id: 'custom', label: 'Mode Custom Manual' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => (m.id === 'default' ? handleResetDefault() : setModeRuang(m.id))}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    modeRuang === m.id
                      ? 'bg-primary text-white border-primary'
                      : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                  }`}
                >
                  {m.label}
                </button>
              ))}
              {modeRuang === 'acak' && (
                <button
                  type="button"
                  onClick={handleAcakMerata}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-800 text-xs font-bold transition cursor-pointer"
                >
                  <Shuffle size={14} />
                  <span>Acak Ulang Sekarang</span>
                </button>
              )}
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-semibold text-gray-700 cursor-pointer">
              <input
                type="checkbox"
                checked={applyToAllJadwal}
                onChange={(e) => setApplyToAllJadwal(e.target.checked)}
                className="w-4 h-4 rounded accent-primary"
              />
              <span>Terapkan ke semua jadwal ujian ({jadwalList.length})</span>
            </label>
          </div>

          {/* Ceklis Kelas Peserta */}
          <div className="pt-3 border-t border-gray-100">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Kelas Peserta Ujian ({selectedExamKelasNames.length}/{availableExamKelasNames.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setSelectedExamKelasNames(
                    selectedExamKelasNames.length === availableExamKelasNames.length
                      ? []
                      : availableExamKelasNames
                  )
                }
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                {selectedExamKelasNames.length === availableExamKelasNames.length
                  ? 'Kosongkan'
                  : 'Pilih Semua'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {availableExamKelasNames.map((kls) => {
                const active = selectedExamKelasNames.includes(kls);
                return (
                  <button
                    key={kls}
                    type="button"
                    onClick={() => handleToggleExamKelas(kls)}
                    className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-primaryContainer border-primary text-primary'
                        : 'bg-gray-50 border-gray-200 text-gray-500'
                    }`}
                  >
                    {active && <Check size={12} />}
                    <span>{kls}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Ruangan Aktif untuk Pengacakan */}
          {modeRuang === 'acak' && (
            <div className="pt-3 border-t border-gray-100">
              <span className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-2">
                Ruangan Aktif untuk Acak Merata ({selectedActiveRuangIds.length}/{ruangList.length})
              </span>
              <div className="flex flex-wrap gap-1.5">
                {ruangList.map((r) => {
                  const idStr = String(r.id);
                  const active = selectedActiveRuangIds.includes(idStr);
                  return (
                    <button
                      key={r.id}
                      type="button"
                      onClick={() =>
                        setSelectedActiveRuangIds((prev) =>
                          prev.includes(idStr) ? prev.filter((x) => x !== idStr) : [...prev, idStr]
                        )
                      }
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                        active
                          ? 'bg-emerald-50 border-emerald-400 text-emerald-800'
                          : 'bg-gray-50 border-gray-200 text-gray-500'
                      }`}
                    >
                      {r.nama_ruang}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Filter Daftar Peserta */}
          <div className="pt-3 border-t border-gray-100 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Filter Ruangan
              </label>
              <select
                value={filterRuangId}
                onChange={(e) => setFilterRuangId(e.target.value)}
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:ring-2 focus:ring-primary"
              >
                <option value="Semua">Semua Ruangan</option>
                {ruangList.map((r) => (
                  <option key={r.id} value={String(r.id)}>
                    {r.nama_ruang}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1">
                Filter Kelas
              </label>
              <select
                value={filterKelas}
                onChange={(e) => setFilterKelas(e.target.value)}
                className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:bg-white focus:ring-2 focus:ring-primary"
              >
                <option value="Semua">Semua Kelas</option>
                {availableExamKelasNames.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex items-end gap-2">
              <div className="flex-1 relative flex items-center">
                <Search size={14} className="absolute left-3 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari nama / NIPD / ruang..."
                  className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium outline-none focus:bg-white focus:ring-2 focus:ring-primary"
                />
              </div>
              {(filterRuangId !== 'Semua' || filterKelas !== 'Semua' || searchQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterRuangId('Semua');
                    setFilterKelas('Semua');
                    setSearchQuery('');
                  }}
                  className="p-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 cursor-pointer"
                  title="Reset filter"
                >
                  <RotateCcw size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tabel Peserta & Penempatan Ruang */}
      {isInitialLoading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3 shadow-sm">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-12 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : filteredSiswa.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center shadow-sm">
          <Users className="w-11 h-11 text-gray-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-gray-800">Tidak Ada Peserta</h3>
          <p className="text-xs text-gray-500 mt-1">
            Sesuaikan filter kelas, ruangan, atau kata kunci pencarian.
          </p>
        </div>
      ) : (
        <div className="bg-white rounded-2xl border border-gray-200 shadow-sm overflow-clip">
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider w-12">
                  No
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider">
                  Nama Peserta
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider w-28">
                  NIPD
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider w-28">
                  Kelas
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider w-64">
                  Penempatan Ruangan
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredSiswa.map((s, idx) => {
                const currentRId = String(alokasiRuangMap[String(s.id)] || '');
                return (
                  <tr
                    key={s.id}
                    className={`${idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-primaryContainer/30 transition`}
                  >
                    <td className="py-2.5 px-3 text-center font-bold text-gray-500 border-b border-gray-100 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-gray-900 border-b border-gray-100">
                      {s.nama}
                    </td>
                    <td className="py-2.5 px-3 text-center font-mono text-gray-600 border-b border-gray-100">
                      {s.nipd || '-'}
                    </td>
                    <td className="py-2.5 px-3 text-center border-b border-gray-100">
                      <span className="inline-flex px-2.5 py-0.5 rounded-full bg-primaryContainer text-primary font-bold text-[11px]">
                        {s.kelas || '-'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 border-b border-gray-100">
                      <select
                        value={currentRId}
                        onChange={(e) => {
                          setModeRuang('custom');
                          setAlokasiRuangMap((prev) => ({
                            ...prev,
                            [String(s.id)]: e.target.value,
                          }));
                        }}
                        className="w-full px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-lg text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
                      >
                        {ruangList.map((r) => (
                          <option key={r.id} value={String(r.id)}>
                            {r.nama_ruang}
                          </option>
                        ))}
                      </select>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Pilih Ruangan untuk Cetak Denah Duduk / Kartu Meja */}
      {printDocType && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPrintDocType(null)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[85vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div
              className={`px-5 py-4 text-white flex items-center justify-between ${
                printDocType === 'denah' ? 'bg-emerald-700' : 'bg-amber-600'
              }`}
            >
              <div className="flex items-center gap-2">
                {printDocType === 'denah' ? <Printer size={18} /> : <LayoutGrid size={18} />}
                <h3 className="text-sm font-bold">
                  {printDocType === 'denah'
                    ? 'Pilih Ruangan — Cetak Denah Duduk'
                    : 'Pilih Ruangan — Cetak Kartu Meja'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPrintDocType(null)}
                className="p-1 rounded-lg hover:bg-white/15 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 overflow-y-auto space-y-2.5">
              <div className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-200">
                <div>
                  <p className="text-xs font-bold text-gray-900">
                    Semua Ruangan ({printRooms.length} Ruang)
                  </p>
                  <p className="text-[11px] text-gray-500">Cetak seluruh ruangan sekaligus</p>
                </div>
                <button
                  type="button"
                  disabled={Boolean(printingRoomId)}
                  onClick={() => handlePrintDocument(printDocType, null)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-white text-xs font-bold cursor-pointer disabled:opacity-50 ${
                    printDocType === 'denah'
                      ? 'bg-emerald-600 hover:bg-emerald-700'
                      : 'bg-amber-600 hover:bg-amber-700'
                  }`}
                >
                  <Printer size={13} />
                  <span>Cetak Semua</span>
                </button>
              </div>

              {printRooms.map((rm) => (
                <div
                  key={rm.ruangId}
                  className="flex items-center justify-between p-3 rounded-xl bg-white border border-gray-200"
                >
                  <div>
                    <p className="text-xs font-bold text-gray-900">{rm.namaRuang}</p>
                    <p className="text-[11px] text-gray-500">{rm.seats.length} peserta</p>
                  </div>
                  <button
                    type="button"
                    disabled={Boolean(printingRoomId)}
                    onClick={() => handlePrintDocument(printDocType, rm.ruangId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-primaryContainer hover:bg-indigo-100 text-primary text-xs font-bold cursor-pointer disabled:opacity-50"
                  >
                    <Printer size={13} />
                    <span>Cetak</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
