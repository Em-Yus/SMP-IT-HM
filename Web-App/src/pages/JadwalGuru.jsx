import { useState, useEffect, useMemo, useRef } from 'react';
import { supabase } from '../services/supabaseClient';
import {
  CalendarDays,
  Plus,
  RefreshCw,
  Printer,
  Edit,
  Trash2,
  Clock,
  MapPin,
  User,
  BookOpen,
  LayoutGrid,
  Table2,
  X,
  AlertCircle,
  CheckCircle2,
  ArrowUpDown,
  Coffee,
  Loader2,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { getOperationalDayName } from '../utils/dateUtils';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';

const HARI_LIST = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const HARI_URUTAN = { Senin: 1, Selasa: 2, Rabu: 3, Kamis: 4, Jumat: 5, Sabtu: 6 };
const ALL_TABS = [...HARI_LIST, 'Semua Hari'];

const DEFAULT_FORM = {
  id: null,
  hari: 'Senin',
  master_jam_id: '',
  kelas_id: '',
  mapel_id: '',
  guru_id: '',
  is_istirahat: false,
};

const parseMinutes = (str) => {
  if (!str) return null;
  const [h, m] = str.split(':').map((n) => parseInt(n, 10));
  return Number.isNaN(h) || Number.isNaN(m) ? null : h * 60 + m;
};

const getTimeRange = (item) => {
  if (item?.master_jam?.waktu_mulai) {
    return [
      parseMinutes(item.master_jam.waktu_mulai),
      parseMinutes(item.master_jam.waktu_selesai),
    ];
  }
  if (item?.waktu) {
    const [start, end] = item.waktu.split('-').map((s) => s.trim());
    return [parseMinutes(start), parseMinutes(end)];
  }
  return [null, null];
};

const getSortMinutes = (item) => {
  const [start] = getTimeRange(item);
  return start ?? (item?.master_jam?.urutan || parseInt(item?.jam_ke, 10) || 999) * 60;
};

const formatWaktuSlot = (item) => {
  if (item?.master_jam?.waktu_mulai) {
    return `${item.master_jam.waktu_mulai.substring(0, 5)} - ${
      item.master_jam.waktu_selesai?.substring(0, 5) || ''
    }`;
  }
  return item?.waktu || '-';
};

const isSlotOngoing = (item, todayName, nowMinutes) => {
  if (item.hari !== todayName) return false;
  const [start, end] = getTimeRange(item);
  return start !== null && end !== null && nowMinutes >= start && nowMinutes < end;
};

function JadwalGuruSkeleton() {
  return (
    <div className="space-y-[26px] animate-pulse" role="status" aria-live="polite">
      <span className="sr-only">Memuat jadwal mengajar...</span>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-[16px]">
        {[1, 2, 3].map((k) => (
          <div key={k} className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] space-y-[10px]">
            <div className="h-[10px] w-24 bg-gray-200 rounded-[6px]" />
            <div className="h-[26px] w-16 bg-gray-200 rounded-[10px]" />
            <div className="h-[13px] w-36 bg-gray-200 rounded-[6px]" />
          </div>
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px]">
        <div className="bg-white rounded-[16px] border border-gray-200 overflow-hidden">
          <div className="h-[54px] bg-gray-200" />
          <div className="divide-y divide-gray-100">
            {[1, 2, 3, 4].map((r) => (
              <div key={r} className="px-[26px] py-[16px] flex items-center gap-[16px]">
                <div className="w-[54px] h-[54px] rounded-[10px] bg-gray-200 shrink-0" />
                <div className="flex-1 space-y-[10px]">
                  <div className="h-[16px] w-2/3 bg-gray-200 rounded-[6px]" />
                  <div className="h-[13px] w-1/2 bg-gray-200 rounded-[6px]" />
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="bg-white rounded-[16px] border border-gray-200 p-[26px] space-y-[16px]">
          <div className="h-[16px] w-40 bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-full bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-5/6 bg-gray-200 rounded-[6px]" />
          <div className="h-[13px] w-2/3 bg-gray-200 rounded-[6px]" />
        </div>
      </div>
    </div>
  );
}

export default function JadwalGuru() {
  const stickyHeaderRef = useStickyPageHeader();
  const tabRefs = useRef({});

  const [dataJadwal, setDataJadwal] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [deletingId, setDeletingId] = useState(null);

  const hariIniOperasional = getOperationalDayName() === 'Minggu' ? 'Senin' : getOperationalDayName();
  const [nowMinutes, setNowMinutes] = useState(() => {
    const d = new Date();
    return d.getHours() * 60 + d.getMinutes();
  });

  const [activeHari, setActiveHari] = useState(hariIniOperasional);
  const [selectedFilterGuru, setSelectedFilterGuru] = useState('');
  const [selectedFilterKelas, setSelectedFilterKelas] = useState('');
  const [sortBy, setSortBy] = useState('jam');
  const [viewMode, setViewMode] = useState('cards');

  const [currentUser, setCurrentUser] = useState(null);
  const [hasCrudAccess, setHasCrudAccess] = useState(false);

  const [refKelas, setRefKelas] = useState([]);
  const [refMapel, setRefMapel] = useState([]);
  const [refGuru, setRefGuru] = useState([]);
  const [refPembelajaran, setRefPembelajaran] = useState([]);
  const [refMasterJam, setRefMasterJam] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [formSaving, setFormSaving] = useState(false);
  const [formData, setFormData] = useState(DEFAULT_FORM);
  const [autoFilledGuru, setAutoFilledGuru] = useState(false);

  useEffect(() => {
    const timer = setInterval(() => {
      const d = new Date();
      setNowMinutes(d.getHours() * 60 + d.getMinutes());
    }, 60000);
    return () => clearInterval(timer);
  }, []);

  const fetchReferenceData = async () => {
    try {
      const [resKelas, resMapel, resGuru, resPembelajaran, resMasterJam] = await Promise.all([
        supabase
          .from('data_kelas')
          .select('id, nama_kelas, ruang_id, data_ruang(nama_ruang)')
          .order('nama_kelas'),
        supabase.from('data_mapel').select('id, nama_mapel').order('urutan', { ascending: true }),
        supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
        supabase.from('pembelajaran').select('kelas_id, mapel_id, guru_id'),
        supabase.from('master_jam').select('*').order('urutan', { ascending: true }),
      ]);
      if (resKelas.data) setRefKelas(resKelas.data);
      if (resMapel.data) setRefMapel(resMapel.data);
      if (resGuru.data) setRefGuru(resGuru.data);
      if (resPembelajaran.data) setRefPembelajaran(resPembelajaran.data);
      if (resMasterJam.data) setRefMasterJam(resMasterJam.data);
    } catch (err) {
      console.error('Gagal mengambil referensi:', err);
    }
  };

  const fetchData = async () => {
    setIsLoading(true);
    try {
      const { data, error } = await supabase
        .from('jadwal_pelajaran')
        .select(
          '*, data_kelas(nama_kelas, data_ruang(nama_ruang)), data_mapel(nama_mapel), data_guru(nama), master_jam(urutan, nama_jam, waktu_mulai, waktu_selesai, is_istirahat)'
        )
        .order('hari', { ascending: true });

      if (error) throw error;

      const sortedData = (data || []).sort((a, b) => {
        const hDiff = (HARI_URUTAN[a.hari] || 99) - (HARI_URUTAN[b.hari] || 99);
        if (hDiff !== 0) return hDiff;
        const timeDiff = getSortMinutes(a) - getSortMinutes(b);
        if (timeDiff !== 0) return timeDiff;
        const urutA = a.master_jam?.urutan || parseInt(a.jam_ke, 10) || 999;
        const urutB = b.master_jam?.urutan || parseInt(b.jam_ke, 10) || 999;
        if (urutA !== urutB) return urutA - urutB;
        const ruangA = a.data_kelas?.data_ruang?.nama_ruang || a.data_kelas?.nama_kelas || 'Z';
        const ruangB = b.data_kelas?.data_ruang?.nama_ruang || b.data_kelas?.nama_kelas || 'Z';
        return ruangA.localeCompare(ruangB, undefined, { numeric: true, sensitivity: 'base' });
      });

      setDataJadwal(sortedData);
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal', text: 'Gagal mengambil data jadwal mengajar.' });
    } finally {
      setIsLoading(false);
      setHasLoadedOnce(true);
    }
  };

  useEffect(() => {
    const checkRoleAndInit = async () => {
      try {
        const storedUser = localStorage.getItem('user_guru');
        if (!storedUser) return;
        const userData = JSON.parse(storedUser);
        setCurrentUser(userData);
        if (!userData?.id) return;

        const { data } = await supabase
          .from('jabatan_guru')
          .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
          .eq('guru_id', userData.id)
          .maybeSingle();

        const roles = data
          ? [data.jabatan_utama, data.jabatan_lain_1, data.jabatan_lain_2, data.jabatan_lain_3].filter(Boolean)
          : [];

        const canManage =
          userData.role === 'admin' ||
          roles.some((r) => /operator|kepala sekolah|kepsek|admin|kurikulum/i.test(r));

        setHasCrudAccess(canManage);
        setSelectedFilterGuru(canManage ? '' : userData.id.toString());
      } catch (err) {
        console.error('Error verifying user role:', err);
      }
    };

    checkRoleAndInit();
    fetchReferenceData();
    fetchData();
  }, []);

  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && !formSaving) setModalOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, formSaving]);

  const filteredBase = useMemo(() => {
    return dataJadwal.filter((item) => {
      if (selectedFilterGuru && !item.is_istirahat && item.guru_id?.toString() !== selectedFilterGuru.toString()) {
        return false;
      }
      if (selectedFilterKelas && !item.is_istirahat && item.kelas_id?.toString() !== selectedFilterKelas.toString()) {
        return false;
      }
      return true;
    });
  }, [dataJadwal, selectedFilterGuru, selectedFilterKelas]);

  const filteredJadwal = useMemo(() => {
    const list =
      activeHari === 'Semua Hari'
        ? [...filteredBase]
        : filteredBase.filter((item) => item.hari === activeHari);

    list.sort((a, b) => {
      if (activeHari === 'Semua Hari') {
        const hDiff = (HARI_URUTAN[a.hari] || 99) - (HARI_URUTAN[b.hari] || 99);
        if (hDiff !== 0) return hDiff;
      }

      if (sortBy === 'kelas' || sortBy === 'mapel') {
        if (a.is_istirahat !== b.is_istirahat) return a.is_istirahat ? 1 : -1;
        const valA = sortBy === 'kelas' ? a.data_kelas?.nama_kelas || '' : a.data_mapel?.nama_mapel || '';
        const valB = sortBy === 'kelas' ? b.data_kelas?.nama_kelas || '' : b.data_mapel?.nama_mapel || '';
        const cmp = valA.localeCompare(valB, undefined, { numeric: true, sensitivity: 'base' });
        if (cmp !== 0) return cmp;
      }

      const timeDiff = getSortMinutes(a) - getSortMinutes(b);
      if (timeDiff !== 0) return timeDiff;
      const urutA = a.master_jam?.urutan || parseInt(a.jam_ke, 10) || 999;
      const urutB = b.master_jam?.urutan || parseInt(b.jam_ke, 10) || 999;
      if (urutA !== urutB) return urutA - urutB;
      return (a.data_kelas?.nama_kelas || '').localeCompare(b.data_kelas?.nama_kelas || '', undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    });

    return list;
  }, [filteredBase, activeHari, sortBy]);

  const dayCounts = {};
  HARI_LIST.forEach((h) => {
    dayCounts[h] = filteredBase.filter((j) => j.hari === h && !j.is_istirahat).length;
  });
  const totalKbmAllDays = filteredBase.filter((j) => !j.is_istirahat).length;

  const kbmVisible = filteredJadwal.filter((j) => !j.is_istirahat);
  const summaryStats = {
    totalSesi: kbmVisible.length,
    totalKelas: new Set(kbmVisible.map((j) => j.kelas_id).filter(Boolean)).size,
    totalMapel: new Set(kbmVisible.map((j) => j.mapel_id).filter(Boolean)).size,
  };

  // Ringkasan distribusi per kelas untuk panel pendamping 38.2% (Golden Ratio)
  const classBreakdown = useMemo(() => {
    const map = new Map();
    kbmVisible.forEach((item) => {
      const kelasName = item.data_kelas?.nama_kelas || 'Tanpa Kelas';
      const ruang = item.data_kelas?.data_ruang?.nama_ruang || '';
      const entry = map.get(kelasName) || { kelasName, ruang, count: 0 };
      entry.count += 1;
      map.set(kelasName, entry);
    });
    return Array.from(map.values()).sort((a, b) =>
      a.kelasName.localeCompare(b.kelasName, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [kbmVisible]);

  const groupedByDay = useMemo(() => {
    if (activeHari !== 'Semua Hari') {
      return filteredJadwal.length > 0 ? [{ hari: activeHari, items: filteredJadwal }] : [];
    }
    return HARI_LIST.map((h) => ({
      hari: h,
      items: filteredJadwal.filter((item) => item.hari === h),
    })).filter((g) => g.items.length > 0);
  }, [filteredJadwal, activeHari]);

  const handleSelectTab = (hari) => {
    setActiveHari(hari);
    tabRefs.current[hari]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  const handleTabKeyDown = (e, idx) => {
    const keyMap = {
      ArrowRight: (idx + 1) % ALL_TABS.length,
      ArrowLeft: (idx - 1 + ALL_TABS.length) % ALL_TABS.length,
      Home: 0,
      End: ALL_TABS.length - 1,
    };
    const nextIdx = keyMap[e.key];
    if (nextIdx === undefined) return;
    e.preventDefault();
    const nextKey = ALL_TABS[nextIdx];
    handleSelectTab(nextKey);
    tabRefs.current[nextKey]?.focus();
  };

  const resetFilters = () => {
    if (hasCrudAccess) setSelectedFilterGuru('');
    setSelectedFilterKelas('');
    setSortBy('jam');
  };

  const handleOpenAdd = () => {
    if (!hasCrudAccess) {
      Swal.fire({
        icon: 'error',
        title: 'Akses Ditolak',
        text: 'Hanya Operator Sekolah, Kepala Sekolah, dan Waka Kurikulum yang dapat menambah jadwal.',
      });
      return;
    }
    setFormData({
      ...DEFAULT_FORM,
      hari: activeHari !== 'Semua Hari' ? activeHari : 'Senin',
    });
    setAutoFilledGuru(false);
    setIsEditing(false);
    setModalOpen(true);
  };

  const handleOpenEdit = (item) => {
    if (!hasCrudAccess) {
      Swal.fire({
        icon: 'error',
        title: 'Akses Ditolak',
        text: 'Hanya Operator Sekolah, Kepala Sekolah, dan Waka Kurikulum yang dapat mengubah jadwal.',
      });
      return;
    }
    setFormData({
      id: item.id,
      hari: item.hari,
      master_jam_id: item.master_jam_id || '',
      kelas_id: item.kelas_id ? item.kelas_id.toString() : '',
      mapel_id: item.mapel_id ? item.mapel_id.toString() : '',
      guru_id: item.guru_id ? item.guru_id.toString() : '',
      is_istirahat: Boolean(item.is_istirahat),
    });
    setAutoFilledGuru(false);
    setIsEditing(true);
    setModalOpen(true);
  };

  const handleKelasOrMapelChange = (field, value) => {
    const nextKelasId = field === 'kelas_id' ? value : formData.kelas_id;
    const nextMapelId = field === 'mapel_id' ? value : formData.mapel_id;
    const match =
      nextKelasId && nextMapelId
        ? refPembelajaran.find(
            (p) =>
              p.kelas_id?.toString() === nextKelasId.toString() &&
              p.mapel_id?.toString() === nextMapelId.toString()
          )
        : null;

    setFormData((prev) => ({
      ...prev,
      [field]: value,
      guru_id: match?.guru_id ? match.guru_id.toString() : prev.guru_id,
    }));
    setAutoFilledGuru(Boolean(match?.guru_id));
  };

  const handleMasterJamChange = (jamId) => {
    const selectedJam = refMasterJam.find((j) => j.id === jamId);
    const isIstirahat = Boolean(selectedJam?.is_istirahat);
    setFormData((prev) => ({
      ...prev,
      master_jam_id: jamId,
      is_istirahat: isIstirahat,
      ...(isIstirahat ? { kelas_id: '', mapel_id: '', guru_id: '' } : {}),
    }));
  };

  const handleSaveSchedule = async (e) => {
    e.preventDefault();
    if (!hasCrudAccess || formSaving) return;

    const selectedJam = refMasterJam.find((j) => j.id === formData.master_jam_id);
    if (!selectedJam) {
      Swal.fire({ icon: 'warning', title: 'Perhatian', text: 'Jam Pelajaran wajib dipilih.' });
      return;
    }

    const isIstirahat = Boolean(selectedJam.is_istirahat || formData.is_istirahat);
    if (!isIstirahat && (!formData.kelas_id || !formData.mapel_id || !formData.guru_id)) {
      Swal.fire({
        icon: 'warning',
        title: 'Data Belum Lengkap',
        text: 'Kelas, Mata Pelajaran, dan Guru wajib diisi untuk jam pelajaran.',
      });
      return;
    }

    const payload = {
      hari: formData.hari,
      master_jam_id: formData.master_jam_id,
      jam_ke: selectedJam.nama_jam || '',
      waktu: `${(selectedJam.waktu_mulai || '').substring(0, 5)} - ${(
        selectedJam.waktu_selesai || ''
      ).substring(0, 5)}`,
      kelas_id: isIstirahat ? null : parseInt(formData.kelas_id, 10),
      mapel_id: isIstirahat ? null : parseInt(formData.mapel_id, 10),
      guru_id: isIstirahat ? null : parseInt(formData.guru_id, 10),
      is_istirahat: isIstirahat,
    };

    setFormSaving(true);
    try {
      const { error } = formData.id
        ? await supabase.from('jadwal_pelajaran').update(payload).eq('id', formData.id)
        : await supabase.from('jadwal_pelajaran').insert([payload]);
      if (error) throw error;

      Swal.fire({
        icon: 'success',
        title: 'Berhasil',
        text: formData.id
          ? 'Jadwal mengajar berhasil diperbarui.'
          : 'Jadwal mengajar baru berhasil ditambahkan.',
        timer: 1500,
        showConfirmButton: false,
      });
      setModalOpen(false);
      await fetchData();
    } catch (err) {
      console.error(err);
      Swal.fire({ icon: 'error', title: 'Gagal Menyimpan', text: err.message || 'Terjadi kesalahan sistem.' });
    } finally {
      setFormSaving(false);
    }
  };

  const handleDelete = (id) => {
    if (!hasCrudAccess) {
      Swal.fire({
        icon: 'error',
        title: 'Akses Ditolak',
        text: 'Hanya Operator Sekolah, Kepala Sekolah, dan Waka Kurikulum yang dapat menghapus jadwal.',
      });
      return;
    }

    Swal.fire({
      title: 'Hapus Jadwal?',
      text: 'Data jadwal mengajar ini akan dihapus secara permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonColor: '#DC2626',
      cancelButtonColor: '#64748B',
      confirmButtonText: 'Ya, Hapus',
      cancelButtonText: 'Batal',
    }).then(async (result) => {
      if (!result.isConfirmed) return;
      setDeletingId(id);
      try {
        const { error } = await supabase.from('jadwal_pelajaran').delete().eq('id', id);
        if (error) throw error;
        Swal.fire({
          icon: 'success',
          title: 'Terhapus',
          text: 'Jadwal telah dihapus.',
          timer: 1500,
          showConfirmButton: false,
        });
        await fetchData();
      } catch (err) {
        console.error(err);
        Swal.fire({ icon: 'error', title: 'Gagal', text: err.message || 'Gagal menghapus jadwal.' });
      } finally {
        setDeletingId(null);
      }
    });
  };

  const hasActiveFilter = Boolean(
    (hasCrudAccess && selectedFilterGuru) || selectedFilterKelas || sortBy !== 'jam'
  );
  const isInitialLoading = isLoading && !hasLoadedOnce;
  const isRefreshing = isLoading && hasLoadedOnce;

  const renderTimelineCard = (group) => {
    const isToday = group.hari === hariIniOperasional;
    const kbmCount = group.items.filter((i) => !i.is_istirahat).length;

    return (
      <section
        key={group.hari}
        className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:break-inside-avoid"
      >
        <div className="bg-primary px-[16px] sm:px-[26px] py-[16px] flex items-center justify-between gap-[10px]">
          <div className="flex items-center gap-[10px] min-w-0">
            <h3 className="text-[20px] leading-[26px] tracking-[-0.01em] font-semibold text-white truncate">
              Hari {group.hari}
            </h3>
            {isToday && (
              <span className="px-[10px] py-[4px] rounded-full text-[10px] leading-[16px] tracking-[0.04em] uppercase font-bold bg-secondary text-primary shrink-0">
                Hari Ini
              </span>
            )}
          </div>
          <span className="px-[10px] py-[4px] rounded-full text-[13px] font-semibold bg-white/15 text-white tabular-nums shrink-0">
            {kbmCount} Jam KBM
          </span>
        </div>

        <ul className="divide-y divide-gray-100">
          {group.items.map((item, idx) => {
            const isIstirahat = Boolean(item.is_istirahat);
            const isOngoing = !isIstirahat && isSlotOngoing(item, hariIniOperasional, nowMinutes);
            const isDeletingThis = deletingId === item.id;

            return (
              <li
                key={item.id || idx}
                className={`px-[16px] sm:px-[26px] py-[16px] flex items-start gap-[16px] transition ${
                  isIstirahat
                    ? 'bg-amber-50/70'
                    : isOngoing
                      ? 'bg-primaryContainer/40'
                      : 'bg-white hover:bg-surface/70'
                }`}
              >
                {/* Slot Jam Proporsional Golden Ratio */}
                <div
                  className={`shrink-0 w-[54px] h-[54px] rounded-[10px] flex flex-col items-center justify-center tabular-nums ${
                    isIstirahat
                      ? 'bg-amber-100 text-amber-800 border border-amber-200'
                      : isOngoing
                        ? 'bg-primary text-white'
                        : 'bg-primaryContainer text-primary'
                  }`}
                >
                  {isIstirahat ? (
                    <Coffee size={18} aria-hidden="true" />
                  ) : (
                    <>
                      <span className="text-[10px] leading-[12px] uppercase tracking-[0.04em] font-semibold opacity-80">
                        Jam
                      </span>
                      <span className="text-[16px] leading-[20px] font-bold mt-[2px]">
                        {item.jam_ke}
                      </span>
                    </>
                  )}
                </div>

                {/* Konten Utama Sesi */}
                <div className="flex-1 min-w-0">
                  {isIstirahat ? (
                    <div className="py-[4px]">
                      <p className="text-[16px] leading-[26px] font-semibold text-amber-800">
                        Istirahat
                      </p>
                      <p className="text-[13px] leading-[21px] text-amber-800/80 font-medium inline-flex items-center gap-[6px] tabular-nums">
                        <Clock size={13} aria-hidden="true" />
                        <span>{formatWaktuSlot(item)}</span>
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-[6px]">
                      <div className="flex flex-wrap items-center gap-[10px]">
                        <h4 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                          {item.data_mapel?.nama_mapel || 'Mata Pelajaran Tidak Diketahui'}
                        </h4>
                        {isOngoing && (
                          <span className="px-[10px] py-[2px] rounded-full text-[10px] leading-[16px] tracking-[0.04em] uppercase font-bold bg-secondary text-primary">
                            Berlangsung
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px] text-[13px] leading-[21px] text-gray-600">
                        <span className="inline-flex items-center gap-[6px] font-medium tabular-nums">
                          <Clock size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                          <span>{formatWaktuSlot(item)}</span>
                        </span>

                        <span className="inline-flex items-center gap-[6px] min-w-0">
                          <User size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                          <span className="truncate">
                            {item.data_guru?.nama || 'Guru belum ditentukan'}
                          </span>
                        </span>

                        <span className="inline-flex items-center px-[10px] py-[2px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold">
                          Kelas {item.data_kelas?.nama_kelas || '-'}
                        </span>

                        <span className="inline-flex items-center gap-[6px] min-w-0">
                          <MapPin size={13} aria-hidden="true" className="text-gray-400 shrink-0" />
                          <span className="truncate">
                            {item.data_kelas?.data_ruang?.nama_ruang || 'Ruang belum diatur'}
                          </span>
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Tombol Aksi Pengelola (Touch Target ≥ 42px) */}
                {hasCrudAccess && (
                  <div className="flex items-center gap-[6px] shrink-0 print:hidden">
                    <button
                      type="button"
                      onClick={() => handleOpenEdit(item)}
                      disabled={isDeletingThis}
                      aria-label={`Edit jadwal ${item.data_mapel?.nama_mapel || 'Istirahat'} jam ke-${item.jam_ke}`}
                      className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-[10px] text-gray-600 hover:text-primary hover:bg-primaryContainer transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                    >
                      <Edit size={16} aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(item.id)}
                      disabled={isDeletingThis}
                      aria-label={`Hapus jadwal ${item.data_mapel?.nama_mapel || 'Istirahat'} jam ke-${item.jam_ke}`}
                      className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center rounded-[10px] text-gray-600 hover:text-red-700 hover:bg-red-50 transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400 disabled:opacity-50"
                    >
                      {isDeletingThis ? (
                        <Loader2 size={16} className="animate-spin text-red-600" aria-hidden="true" />
                      ) : (
                        <Trash2 size={16} aria-hidden="true" />
                      )}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>
    );
  };

  return (
    <div>
      {/* STICKY PAGE HEADER (Standar SKILL.md 4B + Action Hierarchy Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-[16px] mb-[26px] print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-[16px]">
          <div className="flex items-center gap-[16px] min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <CalendarDays size={20} aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] tracking-[-0.015em] font-bold text-primary truncate">
                Jadwal Mengajar
              </h2>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[2px] truncate">
                {hasCrudAccess
                  ? 'Kelola jadwal pelajaran mingguan, guru pengampu, dan ruang kelas.'
                  : `Jadwal KBM mingguan untuk ${currentUser?.nama || 'Pegawai'}.`}
              </p>
            </div>
          </div>

          {/* Maksimal 1 tombol solid primer (Tambah untuk pengelola; Cetak untuk guru biasa) */}
          <div className="flex flex-wrap items-center gap-[10px] self-end sm:self-auto">
            <button
              type="button"
              onClick={fetchData}
              disabled={isLoading}
              aria-busy={isLoading}
              className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 disabled:opacity-60"
            >
              <RefreshCw size={15} className={isLoading ? 'animate-spin' : ''} aria-hidden="true" />
              <span>{isRefreshing ? 'Memperbarui...' : 'Muat Ulang'}</span>
            </button>

            <button
              type="button"
              onClick={() => window.print()}
              className={
                hasCrudAccess
                  ? 'inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-gray-800 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40'
                  : 'inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-emerald-600 hover:bg-emerald-700 text-white text-[13px] font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/40'
              }
            >
              <Printer size={15} aria-hidden="true" />
              <span>Cetak</span>
            </button>

            {hasCrudAccess && (
              <button
                type="button"
                onClick={handleOpenAdd}
                className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold shadow-sm transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <Plus size={16} aria-hidden="true" />
                <span>Tambah Jadwal</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="space-y-[26px] pb-[42px]">
        {/* RINGKASAN KPI PUTIH BERSIH (Skala Golden Ratio: 10px -> 26px -> 13px) */}
        {!isInitialLoading && (
          <section
            aria-label="Ringkasan jadwal mengajar"
            className="grid grid-cols-1 sm:grid-cols-3 gap-[16px] print:hidden"
          >
            <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
              <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                Total Sesi KBM
              </p>
              <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-primary tabular-nums mt-[6px]">
                {summaryStats.totalSesi}
              </p>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                {activeHari === 'Semua Hari'
                  ? 'Seluruh hari operasional'
                  : `Pada hari ${activeHari}`}
              </p>
            </div>

            <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
              <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                Kelas Terjadwal
              </p>
              <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-[#1A1818] tabular-nums mt-[6px]">
                {summaryStats.totalKelas}
              </p>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                Rombongan belajar aktif
              </p>
            </div>

            <div className="bg-white rounded-[16px] border border-gray-200 p-[16px] sm:px-[26px] shadow-sm">
              <p className="text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600">
                Mata Pelajaran
              </p>
              <p className="text-[26px] leading-[34px] tracking-[-0.015em] font-bold text-[#1A1818] tabular-nums mt-[6px]">
                {summaryStats.totalMapel}
              </p>
              <p className="text-[13px] leading-[21px] text-gray-600 mt-[4px]">
                {hasCrudAccess ? 'Hak akses kelola aktif' : 'Mode lihat jadwal pribadi'}
              </p>
            </div>
          </section>
        )}

        {/* PANEL FILTER & TAB HARI (<search> landmark + single-row tablist) */}
        <section
          aria-label="Filter dan pilihan hari"
          className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:hidden"
        >
          <search className="block p-[16px] sm:px-[26px] border-b border-gray-100">
            <div className="flex flex-wrap items-end justify-between gap-[16px]">
              <div className="flex flex-wrap items-end gap-[16px] flex-1 min-w-0">
                <div className="min-w-[180px] flex-1 sm:flex-none">
                  <label
                    htmlFor="filter-jadwal-guru"
                    className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                  >
                    Guru Pengampu
                  </label>
                  {hasCrudAccess ? (
                    <div className="relative">
                      <User
                        size={15}
                        aria-hidden="true"
                        className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                      />
                      <select
                        id="filter-jadwal-guru"
                        value={selectedFilterGuru}
                        onChange={(e) => setSelectedFilterGuru(e.target.value)}
                        className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] pl-[36px] pr-[16px] py-[10px] text-[13px] font-semibold text-gray-800 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
                      >
                        <option value="">Semua Guru</option>
                        {refGuru.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.nama}
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div className="min-h-[42px] bg-surface border border-gray-200 rounded-[10px] px-[16px] py-[10px] text-[13px] font-semibold text-primary flex items-center gap-[8px]">
                      <User size={15} aria-hidden="true" className="shrink-0" />
                      <span className="truncate">{currentUser?.nama || 'Saya'}</span>
                    </div>
                  )}
                </div>

                <div className="min-w-[155px] flex-1 sm:flex-none">
                  <label
                    htmlFor="filter-jadwal-kelas"
                    className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                  >
                    Kelas
                  </label>
                  <div className="relative">
                    <BookOpen
                      size={15}
                      aria-hidden="true"
                      className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <select
                      id="filter-jadwal-kelas"
                      value={selectedFilterKelas}
                      onChange={(e) => setSelectedFilterKelas(e.target.value)}
                      className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] pl-[36px] pr-[16px] py-[10px] text-[13px] font-semibold text-gray-800 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
                    >
                      <option value="">Semua Kelas</option>
                      {refKelas.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama_kelas}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="min-w-[175px] flex-1 sm:flex-none">
                  <label
                    htmlFor="filter-jadwal-urutan"
                    className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                  >
                    Urutkan
                  </label>
                  <div className="relative">
                    <ArrowUpDown
                      size={15}
                      aria-hidden="true"
                      className="absolute left-[12px] top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none"
                    />
                    <select
                      id="filter-jadwal-urutan"
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value)}
                      className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] pl-[36px] pr-[16px] py-[10px] text-[13px] font-semibold text-gray-800 focus:bg-white focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none transition"
                    >
                      <option value="jam">Berdasarkan Jam</option>
                      <option value="kelas">Berdasarkan Kelas</option>
                      <option value="mapel">Berdasarkan Mata Pelajaran</option>
                    </select>
                  </div>
                </div>

                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-red-50 hover:text-red-700 hover:border-red-200 text-gray-700 text-[13px] font-semibold transition"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-[10px] shrink-0">
                {hasCrudAccess && (
                  <span className="hidden xl:inline-flex items-center gap-[6px] px-[10px] py-[6px] rounded-full text-[10px] leading-[16px] tracking-[0.04em] uppercase font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <ShieldCheck size={13} aria-hidden="true" />
                    <span>Mode Kelola</span>
                  </span>
                )}

                <div
                  role="group"
                  aria-label="Mode tampilan jadwal"
                  className="inline-flex items-center bg-surface p-[4px] rounded-[10px] border border-gray-200"
                >
                  <button
                    type="button"
                    onClick={() => setViewMode('cards')}
                    aria-pressed={viewMode === 'cards'}
                    className={`inline-flex items-center gap-[6px] min-h-[34px] px-[12px] py-[6px] rounded-[6px] text-[13px] font-semibold transition ${
                      viewMode === 'cards'
                        ? 'bg-primary text-white shadow-xs'
                        : 'text-gray-600 hover:text-primary'
                    }`}
                  >
                    <LayoutGrid size={14} aria-hidden="true" />
                    <span>Timeline</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setViewMode('table')}
                    aria-pressed={viewMode === 'table'}
                    className={`inline-flex items-center gap-[6px] min-h-[34px] px-[12px] py-[6px] rounded-[6px] text-[13px] font-semibold transition ${
                      viewMode === 'table'
                        ? 'bg-primary text-white shadow-xs'
                        : 'text-gray-600 hover:text-primary'
                    }`}
                  >
                    <Table2 size={14} aria-hidden="true" />
                    <span>Tabel</span>
                  </button>
                </div>
              </div>
            </div>
          </search>

          {/* TAB HARI SINGLE-ROW ACCESSIBLE */}
          <div
            role="tablist"
            aria-label="Pilih hari jadwal mengajar"
            className="flex items-center gap-[6px] px-[16px] sm:px-[26px] pt-[10px] overflow-x-auto scrollbar-custom scroll-smooth"
            style={{ scrollSnapType: 'inline proximity' }}
          >
            {ALL_TABS.map((hari, idx) => {
              const selected = activeHari === hari;
              const isToday = hari === hariIniOperasional;
              const count = hari === 'Semua Hari' ? totalKbmAllDays : dayCounts[hari] || 0;

              return (
                <button
                  key={hari}
                  ref={(el) => {
                    tabRefs.current[hari] = el;
                  }}
                  type="button"
                  role="tab"
                  id={`tab-guru-${hari}`}
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  onClick={() => handleSelectTab(hari)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                  style={{ scrollSnapAlign: 'start' }}
                  className={`design-tab-btn flex-none inline-flex items-center gap-[8px] min-h-[42px] px-[16px] py-[10px] text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 rounded-t-[10px] ${
                    selected
                      ? 'text-primary bg-primaryContainer/50'
                      : 'text-gray-600 hover:text-primary hover:bg-surface'
                  }`}
                >
                  <span>{hari}</span>
                  {isToday && (
                    <span className="px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold bg-secondary text-primary">
                      Hari Ini
                    </span>
                  )}
                  <span
                    className={`px-[8px] py-[2px] rounded-full text-[10px] leading-[16px] font-bold tabular-nums ${
                      selected ? 'bg-primary text-white' : 'bg-gray-100 text-gray-700'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </section>

        {/* KONTEN UTAMA JADWAL */}
        <div
          id="printable-schedule"
          role="tabpanel"
          aria-labelledby={`tab-guru-${activeHari}`}
          aria-busy={isRefreshing}
          className={`transition-opacity duration-200 ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          {/* Header khusus mode cetak */}
          <div className="hidden print:block mb-[16px] pb-[10px] border-b-2 border-gray-800">
            <h1 className="text-[20px] font-bold text-black">
              Jadwal Mengajar — SMP IT Hidayatul Mubtadi-ien
            </h1>
            <p className="text-[13px] text-gray-700 mt-[4px]">
              Hari: {activeHari}
              {selectedFilterGuru
                ? ` • Guru: ${
                    refGuru.find((g) => g.id?.toString() === selectedFilterGuru.toString())?.nama ||
                    currentUser?.nama ||
                    '-'
                  }`
                : ' • Semua Guru'}
              {selectedFilterKelas
                ? ` • Kelas: ${
                    refKelas.find((k) => k.id?.toString() === selectedFilterKelas.toString())
                      ?.nama_kelas || '-'
                  }`
                : ''}
            </p>
          </div>

          {isInitialLoading ? (
            <JadwalGuruSkeleton />
          ) : filteredJadwal.length === 0 ? (
            <section className="bg-white rounded-[16px] border border-gray-200 px-[26px] py-[42px] text-center shadow-sm">
              <div className="w-[54px] h-[54px] bg-surface text-gray-400 rounded-[16px] flex items-center justify-center mx-auto mb-[16px] border border-gray-200">
                <CalendarDays size={26} aria-hidden="true" />
              </div>
              <h3 className="text-[16px] leading-[26px] font-semibold text-[#1A1818]">
                Tidak ada jadwal {activeHari !== 'Semua Hari' ? `pada hari ${activeHari}` : ''}
              </h3>
              <p className="text-[13px] leading-[21px] text-gray-600 max-w-md mx-auto mt-[6px]">
                {hasActiveFilter
                  ? 'Tidak ada jadwal yang cocok dengan filter guru atau kelas yang dipilih.'
                  : 'Belum ada agenda jadwal mengajar yang terdaftar untuk hari ini.'}
              </p>
              <div className="mt-[16px] flex flex-wrap items-center justify-center gap-[10px]">
                {hasActiveFilter && (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 bg-white hover:bg-gray-50 text-primary text-[13px] font-semibold transition"
                  >
                    <RotateCcw size={14} aria-hidden="true" />
                    <span>Reset Filter</span>
                  </button>
                )}
                {hasCrudAccess && (
                  <button
                    type="button"
                    onClick={handleOpenAdd}
                    className="inline-flex items-center gap-[6px] min-h-[42px] px-[16px] py-[10px] rounded-[10px] bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold shadow-sm transition"
                  >
                    <Plus size={15} aria-hidden="true" />
                    <span>Tambah Jadwal</span>
                  </button>
                )}
              </div>
            </section>
          ) : viewMode === 'cards' ? (
            activeHari !== 'Semua Hari' ? (
              /* PROPORSI GOLDEN RATIO 61.8% : 38.2% (1.618fr : 1fr) UNTUK FOKUS HARIAN */
              <div className="grid grid-cols-1 lg:grid-cols-[1.618fr_1fr] gap-[26px] items-start">
                <div className="min-w-0">{groupedByDay.map(renderTimelineCard)}</div>

                <aside className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip print:hidden">
                  <div className="px-[26px] py-[16px] bg-surface border-b border-gray-200">
                    <h3 className="text-[16px] leading-[26px] font-semibold text-primary">
                      Distribusi Kelas — {activeHari}
                    </h3>
                    <p className="text-[13px] leading-[21px] text-gray-600">
                      Ringkasan jam mengajar per rombel pada hari aktif.
                    </p>
                  </div>
                  {classBreakdown.length === 0 ? (
                    <p className="px-[26px] py-[26px] text-[13px] text-gray-500">
                      Hanya terdapat slot istirahat pada hari ini.
                    </p>
                  ) : (
                    <ul className="divide-y divide-gray-100">
                      {classBreakdown.map((row) => (
                        <li
                          key={row.kelasName}
                          className="px-[26px] py-[12px] flex items-center justify-between gap-[10px]"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#1A1818] truncate">
                              Kelas {row.kelasName}
                            </p>
                            {row.ruang && (
                              <p className="text-[10px] leading-[16px] text-gray-500 truncate">
                                {row.ruang}
                              </p>
                            )}
                          </div>
                          <span className="px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold tabular-nums shrink-0">
                            {row.count} Jam
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </aside>
              </div>
            ) : (
              /* MODE SEMUA HARI: GRID 2 KOLOM LEGA DENGAN KARTU TIMELINE PER HARI */
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-[26px] items-start">
                {groupedByDay.map(renderTimelineCard)}
              </div>
            )
          ) : (
            /* TABEL DATA STANDAR SKILL.md 4G (overflow-x-auto lg:overflow-visible agar sticky thead bekerja di desktop) */
            <section className="bg-white rounded-[16px] border border-gray-200 shadow-sm overflow-clip">
              <div
                tabIndex={0}
                role="region"
                aria-labelledby="jadwal-guru-table-caption"
                className="overflow-x-auto lg:overflow-visible print:overflow-visible scrollbar-custom focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              >
                <table className="w-full text-left border-separate border-spacing-0 whitespace-nowrap">
                  <caption id="jadwal-guru-table-caption" className="sr-only">
                    Tabel jadwal mengajar guru {activeHari}
                  </caption>
                  <thead className="sticky-page-thead bg-primary text-white">
                    <tr>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40 w-12"
                      >
                        No
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                      >
                        Hari &amp; Jam
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40"
                      >
                        Kelas
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                      >
                        Mata Pelajaran
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                      >
                        Guru Pengampu
                      </th>
                      <th
                        scope="col"
                        className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-left border-b border-indigo-900/40"
                      >
                        Ruang
                      </th>
                      {hasCrudAccess && (
                        <th
                          scope="col"
                          className="px-[16px] py-[12px] text-[10px] sm:text-[13px] font-bold uppercase tracking-[0.04em] text-center border-b border-indigo-900/40 print:hidden"
                        >
                          Aksi
                        </th>
                      )}
                    </tr>
                  </thead>
                  <tbody className="text-[13px] leading-[21px]">
                    {filteredJadwal.map((item, idx) => {
                      const isIstirahat = Boolean(item.is_istirahat);
                      const isOngoing =
                        !isIstirahat && isSlotOngoing(item, hariIniOperasional, nowMinutes);
                      const isDeletingThis = deletingId === item.id;

                      return (
                        <tr
                          key={item.id || idx}
                          className={`transition ${
                            isIstirahat
                              ? 'bg-amber-50/70'
                              : isOngoing
                                ? 'bg-primaryContainer/40'
                                : idx % 2 === 1
                                  ? 'bg-slate-50/60 hover:bg-primaryContainer/25'
                                  : 'bg-white hover:bg-primaryContainer/25'
                          }`}
                        >
                          <td className="px-[16px] py-[12px] text-center font-semibold text-gray-500 border-b border-gray-100 tabular-nums">
                            {idx + 1}
                          </td>
                          <th
                            scope="row"
                            className="px-[16px] py-[12px] text-left font-normal border-b border-gray-100"
                          >
                            <div className="flex items-center gap-[8px]">
                              <span className="font-semibold text-[#1A1818]">{item.hari}</span>
                              <span
                                className={`text-[10px] leading-[16px] font-bold px-[8px] py-[2px] rounded-full tabular-nums ${
                                  isIstirahat
                                    ? 'bg-amber-100 text-amber-800'
                                    : 'bg-primaryContainer text-primary'
                                }`}
                              >
                                Jam ke-{item.jam_ke}
                              </span>
                              {isOngoing && (
                                <span className="text-[10px] leading-[16px] font-bold px-[8px] py-[2px] rounded-full bg-secondary text-primary">
                                  Berlangsung
                                </span>
                              )}
                            </div>
                            <div className="text-[13px] text-gray-500 mt-[2px] inline-flex items-center gap-[4px] tabular-nums">
                              <Clock size={12} aria-hidden="true" />
                              <span>{formatWaktuSlot(item)}</span>
                            </div>
                          </th>

                          <td className="px-[16px] py-[12px] text-center border-b border-gray-100">
                            {isIstirahat ? (
                              <span className="inline-flex items-center gap-[4px] px-[10px] py-[4px] rounded-full bg-amber-100 text-amber-800 text-[13px] font-semibold">
                                <Coffee size={13} aria-hidden="true" />
                                <span>Istirahat</span>
                              </span>
                            ) : (
                              <span className="inline-flex px-[10px] py-[4px] rounded-full bg-primaryContainer text-primary text-[13px] font-semibold">
                                {item.data_kelas?.nama_kelas || '-'}
                              </span>
                            )}
                          </td>

                          <td className="px-[16px] py-[12px] font-semibold text-[#1A1818] border-b border-gray-100 whitespace-normal">
                            {isIstirahat ? '-' : item.data_mapel?.nama_mapel || '-'}
                          </td>

                          <td className="px-[16px] py-[12px] text-gray-700 font-medium border-b border-gray-100 whitespace-normal">
                            {isIstirahat ? '-' : item.data_guru?.nama || '-'}
                          </td>

                          <td className="px-[16px] py-[12px] text-gray-600 border-b border-gray-100">
                            {isIstirahat ? '-' : item.data_kelas?.data_ruang?.nama_ruang || '-'}
                          </td>

                          {hasCrudAccess && (
                            <td className="px-[16px] py-[12px] text-center border-b border-gray-100 print:hidden">
                              <div className="inline-flex items-center justify-center gap-[6px]">
                                <button
                                  type="button"
                                  onClick={() => handleOpenEdit(item)}
                                  disabled={isDeletingThis}
                                  aria-label={`Edit jadwal ${item.data_mapel?.nama_mapel || 'Istirahat'} jam ke-${item.jam_ke}`}
                                  className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-primary hover:bg-primaryContainer rounded-[10px] transition"
                                >
                                  <Edit size={15} aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDelete(item.id)}
                                  disabled={isDeletingThis}
                                  aria-label={`Hapus jadwal ${item.data_mapel?.nama_mapel || 'Istirahat'} jam ke-${item.jam_ke}`}
                                  className="min-w-[38px] min-h-[38px] inline-flex items-center justify-center text-red-700 hover:bg-red-50 rounded-[10px] transition disabled:opacity-50"
                                >
                                  {isDeletingThis ? (
                                    <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                                  ) : (
                                    <Trash2 size={15} aria-hidden="true" />
                                  )}
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* MODAL TAMBAH / EDIT JADWAL */}
      {modalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-jadwal-title"
          onClick={() => {
            if (!formSaving) setModalOpen(false);
          }}
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-[16px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-white rounded-[16px] max-w-lg w-full shadow-2xl border border-gray-200 overflow-hidden max-h-[92vh] flex flex-col"
          >
            <div className="px-[26px] py-[16px] bg-surface border-b border-gray-200 flex items-center justify-between gap-[16px] shrink-0">
              <div>
                <h3 id="modal-jadwal-title" className="text-[20px] leading-[26px] font-semibold text-primary">
                  {isEditing ? 'Edit Jadwal Mengajar' : 'Tambah Jadwal Mengajar'}
                </h3>
                <p className="text-[13px] leading-[21px] text-gray-600 mt-[2px]">
                  {isEditing
                    ? 'Perbarui informasi slot jadwal mengajar.'
                    : 'Tambahkan slot jadwal mengajar baru.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                disabled={formSaving}
                aria-label="Tutup modal"
                className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center text-gray-600 hover:text-gray-900 rounded-[10px] hover:bg-gray-200/70 transition disabled:opacity-50"
              >
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveSchedule} className="p-[26px] space-y-[16px] overflow-y-auto">
              <div>
                <span className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]">
                  Hari
                </span>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-[6px]">
                  {HARI_LIST.map((h) => (
                    <button
                      type="button"
                      key={h}
                      disabled={formSaving}
                      onClick={() => setFormData({ ...formData, hari: h })}
                      className={`min-h-[42px] px-[10px] py-[6px] text-[13px] font-semibold rounded-[10px] transition ${
                        formData.hari === h
                          ? 'bg-primary text-white shadow-xs'
                          : 'bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200'
                      }`}
                    >
                      {h}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="jadwal-master-jam"
                  className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                >
                  Pilih Jam Pelajaran
                </label>
                <select
                  id="jadwal-master-jam"
                  value={formData.master_jam_id}
                  onChange={(e) => handleMasterJamChange(e.target.value)}
                  disabled={formSaving}
                  required
                  className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] px-[16px] py-[10px] text-[13px] font-semibold text-gray-800 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 transition"
                >
                  <option value="">-- Pilih Jam Pelajaran --</option>
                  {refMasterJam.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.nama_jam} ({j.waktu_mulai?.substring(0, 5)} -{' '}
                      {j.waktu_selesai?.substring(0, 5)}){j.is_istirahat ? ' [Istirahat]' : ''}
                    </option>
                  ))}
                </select>
              </div>

              {formData.is_istirahat ? (
                <div className="bg-amber-50 border border-amber-200 rounded-[10px] p-[16px] flex items-center gap-[10px] text-amber-800 text-[13px] leading-[21px] font-medium">
                  <AlertCircle size={18} className="text-amber-700 shrink-0" aria-hidden="true" />
                  <span>
                    Slot ini diatur sebagai <strong>Jam Istirahat</strong>. Kelas, Mapel, dan Guru
                    tidak perlu diisi.
                  </span>
                </div>
              ) : (
                <>
                  <div>
                    <label
                      htmlFor="jadwal-kelas"
                      className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                    >
                      Kelas
                    </label>
                    <select
                      id="jadwal-kelas"
                      value={formData.kelas_id}
                      onChange={(e) => handleKelasOrMapelChange('kelas_id', e.target.value)}
                      disabled={formSaving}
                      required
                      className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] px-[16px] py-[10px] text-[13px] font-semibold text-gray-800 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 transition"
                    >
                      <option value="">-- Pilih Kelas --</option>
                      {refKelas.map((k) => (
                        <option key={k.id} value={k.id}>
                          {k.nama_kelas}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="jadwal-mapel"
                      className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600 mb-[6px]"
                    >
                      Mata Pelajaran
                    </label>
                    <select
                      id="jadwal-mapel"
                      value={formData.mapel_id}
                      onChange={(e) => handleKelasOrMapelChange('mapel_id', e.target.value)}
                      disabled={formSaving}
                      required
                      className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] px-[16px] py-[10px] text-[13px] font-semibold text-gray-800 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 transition"
                    >
                      <option value="">-- Pilih Mata Pelajaran --</option>
                      {refMapel.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.nama_mapel}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-[6px]">
                      <label
                        htmlFor="jadwal-guru"
                        className="block text-[10px] leading-[16px] tracking-[0.04em] font-semibold uppercase text-gray-600"
                      >
                        Guru Pengampu
                      </label>
                      {autoFilledGuru && (
                        <span className="text-[10px] leading-[16px] font-bold text-emerald-700 inline-flex items-center gap-[4px]">
                          <CheckCircle2 size={12} aria-hidden="true" />
                          <span>Otomatis dari Pembelajaran</span>
                        </span>
                      )}
                    </div>
                    <select
                      id="jadwal-guru"
                      value={formData.guru_id}
                      onChange={(e) => {
                        setFormData({ ...formData, guru_id: e.target.value });
                        setAutoFilledGuru(false);
                      }}
                      disabled={formSaving}
                      required
                      className="w-full min-h-[42px] bg-gray-50 border border-gray-200 rounded-[10px] px-[16px] py-[10px] text-[13px] font-semibold text-gray-800 outline-none focus:border-primary focus:bg-white focus:ring-2 focus:ring-primary/20 transition"
                    >
                      <option value="">-- Pilih Guru Pengampu --</option>
                      {refGuru.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.nama}
                        </option>
                      ))}
                    </select>
                  </div>
                </>
              )}

              <div className="flex items-center justify-end gap-[10px] pt-[16px] border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={formSaving}
                  className="min-h-[42px] px-[16px] py-[10px] rounded-[10px] border border-gray-200 text-gray-700 hover:bg-gray-100 text-[13px] font-semibold transition disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={formSaving}
                  aria-busy={formSaving}
                  className="min-h-[42px] px-[26px] py-[10px] rounded-[10px] bg-primary hover:bg-primary/90 text-white text-[13px] font-semibold shadow-sm transition inline-flex items-center gap-[8px] disabled:opacity-60"
                >
                  {formSaving ? (
                    <>
                      <Loader2 size={15} className="animate-spin" aria-hidden="true" />
                      <span>Menyimpan jadwal...</span>
                    </>
                  ) : (
                    <span>Simpan Jadwal</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
