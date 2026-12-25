import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import {
  Calendar, Clock, BookOpen, Users, ShieldAlert, Plus, Edit3,
  Trash2, Video, Award, FileText, CheckCircle2, AlertTriangle, AlertCircle,
  FileCheck, Printer, ArrowUpDown, Filter, LayoutGrid, List,
  Settings, Eye, ShieldCheck, X, Building, Shuffle, Check,
  Search, RotateCcw, RefreshCw, ChevronDown, UserCheck, ClipboardList, Sparkles
} from 'lucide-react';
import CbtPengaturanUjianModal from '../../components/cbt/CbtPengaturanUjianModal';
import CbtKisiKisiModal from '../../components/cbt/CbtKisiKisiModal';
import {
  parseBankDeskripsiMeta,
  isKisiKisiOutdated,
} from '../../utils/cbtKisiKisiHelper';
import { getOperationalDate, getOperationalDayName, getLocalDate } from '../../utils/dateUtils';
import {
  distributeStudentsEvenlyByClass,
  buildRoomSeatingOrder,
  buildRoomsForPrint,
  generateDenahTempatDudukHtml,
  generateKartuMejaHtml,
} from '../../utils/cbtRuangHelper';
import { getSapaanPegawai } from '../../utils/sapaanHelper';
import {
  resolveJadwalRemedialSusulanFlags,
  encodeJadwalRemedialSusulanStatus,
} from '../../utils/cbtRemedialSusulanHelper';

// Komponen Teks Berjalan Kanan -> Kiri (hanya bergerak jika teks melebihi lebar kontainer)
function MarqueeText({ text, className = '', align = 'left' }) {
  const containerRef = useRef(null);
  const measureRef = useRef(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const checkOverflow = () => {
      if (!containerRef.current || !measureRef.current) return;
      setIsOverflowing(measureRef.current.scrollWidth > containerRef.current.clientWidth + 2);
    };
    checkOverflow();
    window.addEventListener('resize', checkOverflow);
    return () => window.removeEventListener('resize', checkOverflow);
  }, [text]);

  return (
    <div ref={containerRef} className={`relative overflow-hidden whitespace-nowrap ${align === 'center' ? 'text-center' : 'text-left'}`}>
      <style>{`
        @keyframes cbtMarqueeRtl {
          0% { transform: translateX(100%); }
          100% { transform: translateX(-100%); }
        }
      `}</style>
      <span
        ref={measureRef}
        className={`inline-block whitespace-nowrap ${className}`}
        style={
          isOverflowing
            ? {
              animation: `cbtMarqueeRtl ${Math.max(8, Math.min(18, String(text || '').length * 0.24))}s linear infinite`,
            }
            : undefined
        }
        title={text}
      >
        {text}
      </span>
    </div>
  );
}

// Komponen Dropdown dengan Fitur Pencarian Real-Time (Searchable Select)
function SearchableSelect({
  placeholder = 'Pilih...',
  searchPlaceholder = 'Cari...',
  icon: Icon,
  options = [],
  value,
  onChange,
  className = '',
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');
  const dropdownRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsOpen(false);
      }
    };
    if (isOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      setTimeout(() => inputRef.current?.focus(), 60);
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
    };
  }, [isOpen]);

  const selectedOption = options.find((opt) => String(opt.value) === String(value));

  const filteredOptions = useMemo(() => {
    if (!searchTerm.trim()) return options;
    const term = searchTerm.toLowerCase();
    return options.filter((opt) => opt.label.toLowerCase().includes(term));
  }, [options, searchTerm]);

  return (
    <div className={`relative ${className}`} ref={dropdownRef}>
      <button
        type="button"
        onClick={() => {
          setIsOpen(!isOpen);
          setSearchTerm('');
        }}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white border text-xs font-semibold rounded-xl transition shadow-2xs cursor-pointer ${isOpen
          ? 'border-indigo-600 ring-2 ring-indigo-500/20 text-gray-900'
          : value
            ? 'border-indigo-300 bg-indigo-50/40 text-indigo-950 font-bold'
            : 'border-gray-200 text-gray-600 hover:border-gray-300'
          }`}
      >
        <div className="flex items-center gap-2 truncate">
          {Icon && <Icon size={14} className={value ? 'text-indigo-600' : 'text-gray-400'} />}
          <span className="truncate">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {value && (
            <span
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
                setIsOpen(false);
              }}
              className="p-0.5 hover:bg-gray-200 text-gray-400 hover:text-gray-700 rounded-full transition cursor-pointer"
              title="Hapus filter"
            >
              <X size={12} />
            </span>
          )}
          <ChevronDown
            size={14}
            className={`text-gray-400 transition-transform ${isOpen ? 'rotate-180 text-indigo-600' : ''}`}
          />
        </div>
      </button>

      {isOpen && (
        <div className="absolute left-0 right-0 mt-1.5 z-50 bg-white border border-gray-100 rounded-2xl shadow-xl overflow-hidden animate-in fade-in zoom-in-95">
          <div className="p-2 border-b border-gray-100 bg-gray-50/70">
            <div className="relative flex items-center">
              <Search size={13} className="absolute left-2.5 text-gray-400 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full pl-8 pr-7 py-1.5 text-xs bg-white border border-gray-200 rounded-lg outline-none focus:border-indigo-600 focus:ring-1 focus:ring-indigo-600 text-gray-800"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2 text-gray-400 hover:text-gray-600"
                >
                  <X size={12} />
                </button>
              )}
            </div>
          </div>

          <div className="max-h-56 overflow-y-auto p-1 text-xs">
            <button
              type="button"
              onClick={() => {
                onChange('');
                setIsOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition cursor-pointer ${!value
                ? 'bg-indigo-50 text-indigo-700 font-bold'
                : 'text-gray-600 hover:bg-gray-50'
                }`}
            >
              <span>{placeholder}</span>
              {!value && <Check size={13} className="text-indigo-600" />}
            </button>

            {filteredOptions.length === 0 ? (
              <div className="px-3 py-4 text-center text-xs text-gray-400 italic">
                Tidak ditemukan hasil untuk "{searchTerm}"
              </div>
            ) : (
              filteredOptions.map((opt) => {
                const isSelected = String(opt.value) === String(value);
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => {
                      onChange(opt.value);
                      setIsOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-left transition cursor-pointer ${isSelected
                      ? 'bg-indigo-600 text-white font-bold'
                      : 'text-gray-700 hover:bg-indigo-50/60'
                      }`}
                  >
                    <span className="truncate pr-2">{opt.label}</span>
                    {isSelected && <Check size={13} className="text-white shrink-0" />}
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default function CbtJadwalUjian() {
  const navigate = useNavigate();

  const [jadwalList, setJadwalList] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [mapelList, setMapelList] = useState([]);
  const [guruList, setGuruList] = useState([]);
  const [ruangList, setRuangList] = useState([]);
  const [bankSoalList, setBankSoalList] = useState([]);
  const [pembelajaranList, setPembelajaranList] = useState([]);
  const [taughtMapelIds, setTaughtMapelIds] = useState([]);
  const [activePanitia, setActivePanitia] = useState(null);
  const [activeSop, setActiveSop] = useState(null);
  const [currentUser, setCurrentUser] = useState(null);
  const [userRoles, setUserRoles] = useState([]);

  const [loading, setLoading] = useState(true);
  const [isPengaturanModalOpen, setIsPengaturanModalOpen] = useState(false);
  const [togglingModeKey, setTogglingModeKey] = useState('');

  const handleToggleRemedialSusulan = async (jadwal, kind) => {
    const key = `${jadwal.id}:${kind}`;
    if (togglingModeKey === key) return;

    const currentFlags = resolveJadwalRemedialSusulanFlags(jadwal);
    const nextFlags = {
      bukaRemedial: kind === 'remedial' ? !currentFlags.bukaRemedial : currentFlags.bukaRemedial,
      bukaSusulan: kind === 'susulan' ? !currentFlags.bukaSusulan : currentFlags.bukaSusulan,
    };
    const nextStatus = encodeJadwalRemedialSusulanStatus(nextFlags);

    setTogglingModeKey(key);
    try {
      const { error } = await supabase
        .from('cbt_jadwal_ujian')
        .update({ status: nextStatus })
        .eq('id', jadwal.id);

      if (error) throw error;

      setJadwalList((prev) =>
        prev.map((item) =>
          Number(item.id) === Number(jadwal.id) ? { ...item, status: nextStatus } : item
        )
      );

      const labelJenis = kind === 'remedial' ? 'Remedial' : 'Susulan';
      const isNowOn = kind === 'remedial' ? nextFlags.bukaRemedial : nextFlags.bukaSusulan;
      const mapelLabel = jadwal.data_mapel?.nama_mapel || jadwal.nama_ujian || 'Ujian';
      Swal.fire({
        toast: true,
        position: 'top-end',
        icon: isNowOn ? 'success' : 'info',
        title: isNowOn
          ? `${labelJenis} ${mapelLabel} AKTIF`
          : `${labelJenis} ${mapelLabel} DINONAKTIFKAN`,
        text: isNowOn
          ? kind === 'remedial'
            ? 'Siswa dengan nilai < KKM kini dapat melihat tombol Ikuti Remedial.'
            : 'Siswa yang belum ujian kini dapat melihat tombol Ikuti Susulan.'
          : 'Akses tombol pada halaman siswa ditutup.',
        showConfirmButton: false,
        timer: 2600,
      });
    } catch (err) {
      Swal.fire('Gagal', err?.message || 'Gagal memperbarui status Remedial/Susulan.', 'error');
    } finally {
      setTogglingModeKey('');
    }
  };

  // View & Search States (Rollover 18.00)
  const [filterHari, setFilterHari] = useState(() => getOperationalDayName());
  const prevFilterHariRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');

  const handleSearchFocus = () => {
    if (filterHari !== 'Semua') {
      prevFilterHariRef.current = filterHari;
      setFilterHari('Semua');
    }
  };

  const handleSearchChange = (val) => {
    setSearchQuery(val);
    if (val.trim().length > 0) {
      if (filterHari !== 'Semua') {
        if (!prevFilterHariRef.current) prevFilterHariRef.current = filterHari;
        setFilterHari('Semua');
      }
    } else if (prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleSearchBlur = () => {
    if (!searchQuery.trim() && prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleClearSearch = () => {
    setSearchQuery('');
    if (prevFilterHariRef.current) {
      setFilterHari(prevFilterHariRef.current);
      prevFilterHariRef.current = null;
    }
  };

  const handleSelectHari = (hari) => {
    prevFilterHariRef.current = null;
    setFilterHari(hari);
  };

  // Pencarian Status Kelengkapan Soal (Tanpa Filter Dropdown)
  const [searchStatusSoal, setSearchStatusSoal] = useState('');

  // States Pengaturan Ruang Peserta
  const [isRuangPesertaModalOpen, setIsRuangPesertaModalOpen] = useState(false);
  const [targetJadwalForRuang, setTargetJadwalForRuang] = useState(null);
  const [applyToAllJadwal, setApplyToAllJadwal] = useState(true);
  const [modeRuang, setModeRuang] = useState('default'); // 'default' | 'acak' | 'custom'
  const [alokasiSeatMap, setAlokasiSeatMap] = useState({}); // { [siswaId]: nomor_meja }
  const [selectedExamKelasNames, setSelectedExamKelasNames] = useState([]); // Kelas yang diceklis ikut ujian
  const [selectedActiveRuangIds, setSelectedActiveRuangIds] = useState([]);
  const [siswaPesertaList, setSiswaPesertaList] = useState([]);
  const [alokasiRuangMap, setAlokasiRuangMap] = useState({});
  const [customTargetRuangId, setCustomTargetRuangId] = useState('');
  const [loadingRuangPeserta, setLoadingRuangPeserta] = useState(false);
  const [savingRuangPeserta, setSavingRuangPeserta] = useState(false);
  const [searchSiswaRuang, setSearchSiswaRuang] = useState('');
  const [filterKelasRuang, setFilterKelasRuang] = useState('Semua');
  // Pop-up filter ruangan sebelum cetak Denah Duduk / Kartu Meja (ringan per 1 ruangan)
  const [printRoomPickerDocType, setPrintRoomPickerDocType] = useState(null); // null | 'denah' | 'kartu'
  const [printRoomPickerRooms, setPrintRoomPickerRooms] = useState([]);
  const [printingRoomId, setPrintingRoomId] = useState(null);

  // States Pengaturan Pengawas Setiap Ruangan
  const [isPengawasRuangModalOpen, setIsPengawasRuangModalOpen] = useState(false);
  const [targetJadwalForPengawas, setTargetJadwalForPengawas] = useState(null);
  const [pengawasRuangList, setPengawasRuangList] = useState([]);
  const [loadingPengawasRuang, setLoadingPengawasRuang] = useState(false);
  const [savingPengawasRuang, setSavingPengawasRuang] = useState(false);
  const [globalPengawasId, setGlobalPengawasId] = useState('');
  const [jadwalPengawasRuangMap, setJadwalPengawasRuangMap] = useState({});
  const [jadwalMengajarList, setJadwalMengajarList] = useState([]);
  const [expandedPengampuMap, setExpandedPengampuMap] = useState({});
  const [expandedPengawasMap, setExpandedPengawasMap] = useState({});
  const [activeMainTab, setActiveMainTab] = useState('jadwal'); // 'jadwal' | 'kelengkapan' | 'kisi_kisi'
  const [searchKisiKisi, setSearchKisiKisi] = useState('');
  const [filterKisiStatus, setFilterKisiStatus] = useState('semua'); // 'semua' | 'published' | 'draft' | 'belum'
  const [selectedBankForKisi, setSelectedBankForKisi] = useState(null);
  const [isKisiModalOpen, setIsKisiModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setNowMs(Date.now()), 30000);
    return () => clearInterval(t);
  }, []);

  // Status dinamis mengikuti waktu sekarang: sebelum -> 'terjadwal', saat -> 'berlangsung', selesai -> 'selesai'
  const getDynamicJadwalStatus = (j) => {
    if (!j?.tanggal_ujian || !j?.jam_mulai || !j?.jam_selesai) {
      return j?.status || 'terjadwal';
    }
    const [y, m, d] = String(j.tanggal_ujian).slice(0, 10).split('-').map(Number);
    const [sh, sm] = String(j.jam_mulai).split(':').map(Number);
    const [eh, em] = String(j.jam_selesai).split(':').map(Number);
    if (!y || !m || !d || Number.isNaN(sh) || Number.isNaN(sm) || Number.isNaN(eh) || Number.isNaN(em)) {
      return j?.status || 'terjadwal';
    }
    const startMs = new Date(y, m - 1, d, sh, sm, 0, 0).getTime();
    const endMs = new Date(y, m - 1, d, eh, em, 59, 999).getTime();
    if (nowMs < startMs) return 'terjadwal';
    if (nowMs <= endMs) return 'berlangsung';
    return 'selesai';
  };

  const formatDateIndo = (dateStr) => {
    if (!dateStr) return '-';
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return String(dateStr);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
  };

  // States Modal Pilih Ruangan Sebelum Masuk Pengawasan Ujian
  const [isPilihRuangAwasiModalOpen, setIsPilihRuangAwasiModalOpen] = useState(false);
  const [targetJadwalForAwasi, setTargetJadwalForAwasi] = useState(null);
  const [selectedRuangIdForAwasi, setSelectedRuangIdForAwasi] = useState('');
  const [availableRuangForAwasi, setAvailableRuangForAwasi] = useState([]);

  // Modal Pilih Kelas (Untuk Tombol Soal Ujian & Daftar Nilai)
  const [isKelasModalOpen, setIsKelasModalOpen] = useState(false);
  const [targetKelasAction, setTargetKelasAction] = useState('soal'); // 'soal' | 'nilai'
  const [selectedJadwalForSoal, setSelectedJadwalForSoal] = useState(null);
  const [selectedKelasId, setSelectedKelasId] = useState('');
  const [availableKelasList, setAvailableKelasList] = useState([]);

  // Modal Tambah / Edit Jadwal
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [formData, setFormData] = useState({
    id: null,
    nama_ujian: '',
    jenis_ujian: 'PSTS',
    tanggal_ujian: getLocalDate(),
    hari: getOperationalDayName(),
    jam_mulai: '07:30',
    jam_selesai: '09:00',
    durasi_menit: 90,
    kelas_id: '',
    mapel_id: '',
    guru_id: '',
    ruang_id: '',
    pengawas_guru_id: '',
    bank_soal_id: '',
    status: 'terjadwal',
    acak_soal: true,
    acak_opsi: true,
    wajib_dijawab: null,
    mode_berkelanjutan: null,
    skema_konversi: null,
    menit_tombol_selesai_aktif: 15,
  });

  useEffect(() => {
    initPage();
  }, []);

  const initPage = async () => {
    setLoading(true);
    try {
      let loggedInUser = null;
      const userSession = localStorage.getItem('user_guru');
      if (userSession) {
        const u = JSON.parse(userSession);
        loggedInUser = u;
        setCurrentUser(u);

        // Ambil hak akses jabatan terkini dari jabatan_guru
        if (u.id) {
          const { data: jg } = await supabase
            .from('jabatan_guru')
            .select('jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3')
            .eq('guru_id', u.id)
            .maybeSingle();

          if (jg) {
            const freshRoles = [jg.jabatan_utama, jg.jabatan_lain_1, jg.jabatan_lain_2, jg.jabatan_lain_3].filter(Boolean);
            setUserRoles(prev => Array.from(new Set([...prev, ...freshRoles])));
          }
        }
      }
      const storedRoles = localStorage.getItem('user_roles');
      if (storedRoles) {
        setUserRoles(prev => Array.from(new Set([...prev, ...JSON.parse(storedRoles)])));
      }

      await fetchInitialData(loggedInUser);
    } catch (err) {
      console.error('Error init page:', err);
    } finally {
      setLoading(false);
    }
  };

  const fetchInitialData = async (userParam = null) => {
    try {
      const activeUser = userParam || currentUser;
      const [jadwals, panitiaRes, sopRes, kelasRes, mapelRes, guruRes, ruangRes, bankRes, pemRes, jadPelRes] =
        await Promise.all([
          supabase
            .from('cbt_jadwal_ujian')
            .select(`
              *,
              data_kelas(nama_kelas),
              data_mapel(nama_mapel),
              guru_pengampu:data_guru!cbt_jadwal_ujian_guru_id_fkey(nama),
              pengawas:data_guru!cbt_jadwal_ujian_pengawas_guru_id_fkey(nama),
              data_ruang(nama_ruang),
              cbt_bank_soal(id, judul, total_soal)
            `)
            .order('tanggal_ujian', { ascending: true })
            .order('jam_mulai', { ascending: true }),
          supabase
            .from('cbt_struktur_panitia')
            .select('*')
            .order('id', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase
            .from('cbt_sop_persetujuan')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(1)
            .maybeSingle(),
          supabase.from('data_kelas').select('id, nama_kelas, ruang_id').order('nama_kelas'),
          supabase.from('data_mapel').select('id, nama_mapel').order('nama_mapel'),
          supabase.from('data_guru').select('id, nama').is('tanggal_keluar', null).order('nama'),
          supabase.from('data_ruang').select('id, nama_ruang').order('nama_ruang'),
          supabase.from('cbt_bank_soal').select('*').order('judul'),
          supabase.from('pembelajaran').select('kelas_id, mapel_id, guru_id, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)'),
          supabase.from('jadwal_pelajaran').select('kelas_id, mapel_id, guru_id, is_istirahat, data_kelas(id, nama_kelas), data_guru(id, nama, tanggal_keluar)'),
        ]);

      if (jadwals.data) setJadwalList(jadwals.data);
      if (panitiaRes.data) setActivePanitia(panitiaRes.data);
      if (sopRes.data) setActiveSop(sopRes.data);
      if (kelasRes.data) setKelasList(kelasRes.data);
      if (mapelRes.data) setMapelList(mapelRes.data);
      if (guruRes.data) setGuruList(guruRes.data);
      if (ruangRes.data) setRuangList(ruangRes.data);
      if (bankRes.data) setBankSoalList(bankRes.data);

      // Simpan khusus data jadwal_pelajaran (database jadwal mengajar) untuk daftar Guru Pengampu per kelas
      setJadwalMengajarList(jadPelRes.data || []);

      // Gabungkan data pengampu dari pembelajaran & jadwal_pelajaran
      const combinedPem = [...(pemRes.data || []), ...(jadPelRes.data || [])];
      setPembelajaranList(combinedPem);

      if (activeUser?.id) {
        const myMapelSet = new Set();
        combinedPem.forEach((p) => {
          if (Number(p.guru_id) === Number(activeUser.id) && p.mapel_id) {
            myMapelSet.add(String(p.mapel_id));
          }
        });
        setTaughtMapelIds(Array.from(myMapelSet));
      }

      // Fetch penugasan pengawas per ruangan dari cbt_berita_acara (hanya guru yang berstatus aktif)
      const { data: baData } = await supabase
        .from('cbt_berita_acara')
        .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, nama_ruang)');

      const pMap = {};
      (baData || []).forEach((item) => {
        if (item.data_guru?.tanggal_keluar) return; // Abaikan guru yang sudah tidak aktif
        if (item.jadwal_id && item.pengawas_guru_id) {
          if (!pMap[item.jadwal_id]) pMap[item.jadwal_id] = [];
          pMap[item.jadwal_id].push({
            ruang_id: item.ruang_id,
            nama_ruang: item.data_ruang?.nama_ruang || `Ruang ${item.ruang_id}`,
            guru_id: item.pengawas_guru_id,
            guru_nama: item.data_guru?.nama || '-'
          });
        }
      });
      setJadwalPengawasRuangMap(pMap);
    } catch (err) {
      console.error('Error fetching initial data:', err);
    }
  };

  const calculateHari = (dateString) => {
    if (!dateString) return getOperationalDayName();
    const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
    const d = new Date(dateString);
    return days[d.getDay()] || 'Senin';
  };

  // Pemetaan Guru Pengampu per Kelas untuk setiap Mapel langsung dari database Jadwal Mengajar (jadwal_pelajaran)
  const mapelPengampuPerKelasMap = useMemo(() => {
    const kelasById = new Map();
    (kelasList || []).forEach((k) => kelasById.set(Number(k.id), k.nama_kelas));

    const guruById = new Map();
    (guruList || []).forEach((g) => guruById.set(Number(g.id), g.nama || g.nama_guru || '-'));

    const temp = {}; // { [mapelId]: Map<kelasId, { kelas_id, nama_kelas, guruNames: Set<string> }> }

    (jadwalMengajarList || []).forEach((row) => {
      if (row?.is_istirahat === true) return;
      if (!row?.mapel_id || !row?.kelas_id || !row?.guru_id) return;
      const guruRel = Array.isArray(row.data_guru) ? row.data_guru[0] : row.data_guru;
      const kelasRel = Array.isArray(row.data_kelas) ? row.data_kelas[0] : row.data_kelas;
      if (guruRel?.tanggal_keluar) return; // Abaikan guru non-aktif

      const mId = String(row.mapel_id);
      const kId = Number(row.kelas_id);
      const gId = Number(row.guru_id);
      const namaKelas = kelasRel?.nama_kelas || kelasById.get(kId) || `Kelas ${kId}`;
      const namaGuru = guruRel?.nama || guruById.get(gId);
      if (!namaKelas || !namaGuru) return;

      if (!temp[mId]) temp[mId] = new Map();
      if (!temp[mId].has(kId)) {
        temp[mId].set(kId, { kelas_id: kId, nama_kelas: namaKelas, guruNames: new Set() });
      }
      temp[mId].get(kId).guruNames.add(namaGuru);
    });

    const result = {};
    Object.entries(temp).forEach(([mId, kelasMap]) => {
      result[mId] = Array.from(kelasMap.values())
        .map((item) => ({
          kelas_id: item.kelas_id,
          nama_kelas: item.nama_kelas,
          guru_nama: Array.from(item.guruNames).join(', '),
        }))
        .sort((a, b) =>
          String(a.nama_kelas).localeCompare(String(b.nama_kelas), 'id', { numeric: true })
        );
    });

    return result;
  }, [jadwalMengajarList, kelasList, guruList]);

  const togglePengampuCard = (jadwalId) => {
    const key = String(jadwalId);
    setExpandedPengampuMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const togglePengawasCard = (jadwalId) => {
    const key = String(jadwalId);
    setExpandedPengawasMap((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Cek Role Khusus Operator Sekolah / Admin (untuk akses penuh lintas mapel di Tab Kisi-Kisi)
  const isOperatorOnly = Boolean(
    currentUser?.role === 'admin' ||
    userRoles.some((r) => {
      const l = (r || '').toLowerCase();
      return l.includes('operator') || l.includes('admin');
    })
  );

  // Cek Role OPS / Waka Kurikulum / Panitia CBT (Ketua & Sekretaris)
  const isOPSOrPanitia = Boolean(
    currentUser?.role === 'admin' ||
    userRoles.some(r => {
      const l = (r || '').toLowerCase();
      return (
        l.includes('operator') ||
        l.includes('kurikulum') ||
        l.includes('panitia') ||
        l.includes('admin')
      );
    }) ||
    (activePanitia?.sekretaris_guru_id && Number(activePanitia.sekretaris_guru_id) === Number(currentUser?.id)) ||
    (activePanitia?.ketua_panitia_guru_id && Number(activePanitia.ketua_panitia_guru_id) === Number(currentUser?.id))
  );

  // Cek apakah suatu mata pelajaran / jadwal diampu oleh guru yang sedang login
  const isMapelDiampuOlehSaya = (mapelId, jadwalGuruId = null) => {
    if (!currentUser?.id) return false;
    if (jadwalGuruId && Number(jadwalGuruId) === Number(currentUser.id)) return true;
    return taughtMapelIds.includes(String(mapelId));
  };

  // Handler Buka Modal Pilih Kelas untuk Tombol Soal Ujian & Daftar Nilai
  const handleOpenKelasModal = (jadwal, action = 'soal') => {
    setSelectedJadwalForSoal(jadwal);
    setTargetKelasAction(action);

    const mapelId = Number(jadwal.mapel_id);
    const pembForMapel = (pembelajaranList || []).filter(p => Number(p.mapel_id) === mapelId);
    let filtered = kelasList;

    if (!isOPSOrPanitia && currentUser?.id) {
      const myClasses = pembForMapel
        .filter(p => Number(p.guru_id) === Number(currentUser.id))
        .map(p => Number(p.kelas_id));
      if (myClasses.length > 0) {
        filtered = kelasList.filter(k => myClasses.includes(Number(k.id)));
      } else if (pembForMapel.length > 0) {
        const allMapelClasses = pembForMapel.map(p => Number(p.kelas_id));
        filtered = kelasList.filter(k => allMapelClasses.includes(Number(k.id)));
      }
    } else if (pembForMapel.length > 0) {
      const allMapelClasses = pembForMapel.map(p => Number(p.kelas_id));
      const matched = kelasList.filter(k => allMapelClasses.includes(Number(k.id)));
      if (matched.length > 0) filtered = matched;
    }

    if (filtered.length === 0) {
      filtered = kelasList;
    }

    setAvailableKelasList(filtered);
    setSelectedKelasId(filtered[0]?.id ? String(filtered[0].id) : (jadwal.kelas_id ? String(jadwal.kelas_id) : ''));
    setIsKelasModalOpen(true);
  };

  const handleConfirmKelasModal = () => {
    if (!selectedKelasId) {
      Swal.fire('Peringatan', 'Silakan pilih kelas terlebih dahulu.', 'warning');
      return;
    }
    setIsKelasModalOpen(false);
    const kObj = kelasList.find(k => String(k.id) === String(selectedKelasId));

    if (targetKelasAction === 'nilai') {
      navigate(`/cbt/nilai/${selectedJadwalForSoal?.id}?kelasId=${selectedKelasId}&namaKelas=${encodeURIComponent(kObj?.nama_kelas || '')}`);
      return;
    }

    let tingkat = kObj?.tingkat ? String(kObj.tingkat) : '';
    if (!tingkat && kObj?.nama_kelas) {
      const u = kObj.nama_kelas.toUpperCase();
      if (u.includes('VII') && !u.includes('VIII')) tingkat = '7';
      else if (u.includes('VIII')) tingkat = '8';
      else if (u.includes('IX')) tingkat = '9';
    }
    const getAcademicPeriodFromDate = (dateInput = null) => {
      const d = dateInput ? new Date(dateInput) : new Date();
      const safeDate = Number.isNaN(d.getTime()) ? new Date() : d;
      const y = safeDate.getFullYear();
      const isGanjil = safeDate.getMonth() >= 6;
      return {
        semester: isGanjil ? 'Ganjil' : 'Genap',
        tahunPelajaran: isGanjil ? `${y}/${y + 1}` : `${y - 1}/${y}`,
      };
    };
    const isBankInPeriod = (bank, period) => {
      if (!bank || !period) return true;
      if (bank.tahun_pelajaran && String(bank.tahun_pelajaran).trim() !== period.tahunPelajaran) return false;
      if (bank.semester && String(bank.semester).trim().toLowerCase() !== period.semester.toLowerCase()) return false;
      return true;
    };

    const jenisUjian = selectedJadwalForSoal?.jenis_ujian || 'PSTS';
    const targetPeriod = getAcademicPeriodFromDate(selectedJadwalForSoal?.tanggal_ujian);
    const matchingBank = bankSoalList.find(b =>
      Number(b.mapel_id) === Number(selectedJadwalForSoal?.mapel_id) &&
      (String(b.tingkat_kelas) === tingkat || String(b.tingkat_kelas) === 'Semua') &&
      (!b.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(jenisUjian).toUpperCase()) &&
      isBankInPeriod(b, targetPeriod)
    );
    const bankIdToUse = matchingBank?.id || '';
    navigate(`/cbt/bank-soal?bankId=${bankIdToUse}&mapelId=${selectedJadwalForSoal?.mapel_id || ''}&kelasId=${selectedKelasId}&tingkat=${tingkat}&jenisUjian=${encodeURIComponent(jenisUjian)}&jadwalId=${selectedJadwalForSoal?.id || ''}`);
  };

  const handleTanggalChange = (e) => {
    const val = e.target.value;
    setFormData(prev => ({
      ...prev,
      tanggal_ujian: val,
      hari: calculateHari(val)
    }));
  };

  const handleMapelChange = (e) => {
    const val = e.target.value;
    setFormData(prev => ({ ...prev, mapel_id: val }));
  };

  // Daftar Jadwal yang Berhak Dilihat: Semua guru (apapun jabatannya) dapat mengakses seluruh jadwal ujian
  const accessibleJadwal = useMemo(() => {
    return jadwalList || [];
  }, [jadwalList]);

  // Komputasi Status Kelengkapan Soal (Hanya Mata Pelajaran yang Diampunya untuk Guru Mapel)
  const statusKelengkapanSoalSemua = useMemo(() => {
    if (!accessibleJadwal || accessibleJadwal.length === 0) return null;

    const sudahAda = [];
    const belumAda = [];

    // Kumpulkan mapel unik dari jadwal (untuk Guru Mapel: hanya mata pelajaran yang diampunya saja)
    const mapelInJadwal = [];
    const seenMapel = new Set();
    accessibleJadwal.forEach(j => {
      if (!isOPSOrPanitia && !isMapelDiampuOlehSaya(j.mapel_id, j.guru_id)) {
        return;
      }
      if (j.mapel_id && !seenMapel.has(Number(j.mapel_id))) {
        seenMapel.add(Number(j.mapel_id));
        mapelInJadwal.push({
          mapelId: Number(j.mapel_id),
          mapelNama: j.data_mapel?.nama_mapel || j.nama_ujian,
          jadwal: j
        });
      }
    });

    mapelInJadwal.sort((a, b) => a.mapelNama.localeCompare(b.mapelNama));

    const tingkatList = ['7', '8', '9'];

    mapelInJadwal.forEach(({ mapelId, mapelNama, jadwal }) => {
      const jenisUjian = jadwal.jenis_ujian || 'PSTS';

      // Tentukan tingkat kelas yang diampu oleh guru login untuk mapel ini
      const myClassesForMapel = (pembelajaranList || [])
        .filter(p => Number(p.mapel_id) === mapelId && Number(p.guru_id) === Number(currentUser?.id))
        .map(p => Number(p.kelas_id));

      const myTingkatSet = new Set();
      (kelasList || []).forEach(k => {
        if (myClassesForMapel.includes(Number(k.id))) {
          let grade = k.tingkat ? String(k.tingkat) : '';
          if (!grade && k.nama_kelas) {
            const u = k.nama_kelas.toUpperCase();
            if (u.includes('VII') && !u.includes('VIII')) grade = '7';
            else if (u.includes('VIII')) grade = '8';
            else if (u.includes('IX')) grade = '9';
          }
          if (grade) myTingkatSet.add(grade);
        }
      });

      tingkatList.forEach(tk => {
        // Jika bukan OPS/Panitia dan guru hanya mengampu tingkat tertentu pada mapel ini, tampilkan hanya tingkat yang diampunya
        if (!isOPSOrPanitia && myTingkatSet.size > 0 && !myTingkatSet.has(tk)) {
          return;
        }

        const jadwalDateObj = jadwal?.tanggal_ujian ? new Date(jadwal.tanggal_ujian) : new Date();
        const safeJDate = Number.isNaN(jadwalDateObj.getTime()) ? new Date() : jadwalDateObj;
        const jYear = safeJDate.getFullYear();
        const jIsGanjil = safeJDate.getMonth() >= 6;
        const jPeriod = {
          semester: jIsGanjil ? 'Ganjil' : 'Genap',
          tahunPelajaran: jIsGanjil ? `${jYear}/${jYear + 1}` : `${jYear - 1}/${jYear}`,
        };

        const matchedBanks = (bankSoalList || []).filter(b =>
          Number(b.mapel_id) === mapelId &&
          (String(b.tingkat_kelas) === tk || String(b.tingkat_kelas) === 'Semua') &&
          (!b.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(jenisUjian).toUpperCase()) &&
          (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === jPeriod.tahunPelajaran) &&
          (!b.semester || String(b.semester).trim().toLowerCase() === jPeriod.semester.toLowerCase())
        );

        const totalSoal = matchedBanks.reduce((sum, b) => sum + (Number(b.total_soal) || 0), 0);
        const bankUtama = matchedBanks[0];

        // Cari kelas yang sesuai dengan tingkat tk
        const classesInTingkat = (kelasList || []).filter(k => {
          let grade = k.tingkat ? String(k.tingkat) : '';
          if (!grade && k.nama_kelas) {
            const u = k.nama_kelas.toUpperCase();
            if (u.includes('VII') && !u.includes('VIII')) grade = '7';
            else if (u.includes('VIII')) grade = '8';
            else if (u.includes('IX')) grade = '9';
          }
          return grade === tk;
        }).map(k => Number(k.id));

        // Cari pembelajaran mapel & kelas terkait
        const matchingPemb = (pembelajaranList || []).filter(p =>
          Number(p.mapel_id) === mapelId && classesInTingkat.includes(Number(p.kelas_id))
        );

        const guruIdsSet = new Set();
        matchingPemb.forEach(p => {
          if (p.guru_id) guruIdsSet.add(Number(p.guru_id));
        });

        // Fallback jika belum diatur di pembelajaran
        if (guruIdsSet.size === 0) {
          if (jadwal.guru_id) guruIdsSet.add(Number(jadwal.guru_id));
          if (bankUtama?.guru_id) guruIdsSet.add(Number(bankUtama.guru_id));
        }

        const guruPengampuArr = Array.from(guruIdsSet).map(gId => {
          const found = (guruList || []).find(g => Number(g.id) === gId);
          return found ? { id: found.id, nama: found.nama || found.nama_guru } : null;
        }).filter(Boolean);

        const guruPengampuNama = guruPengampuArr.map(g => g.nama).join(', ') || jadwal.guru_pengampu?.nama || null;

        const infoItem = {
          tingkat: tk,
          mapelId,
          mapelNama,
          bankId: bankUtama?.id || null,
          bankJudul: bankUtama?.judul || null,
          totalSoal,
          guruPengampuArr,
          guruPengampuNama,
          guruIds: Array.from(guruIdsSet),
          jadwalId: jadwal.id,
          jenisUjian: jenisUjian,
          jadwal: jadwal,
        };

        if (totalSoal > 0) {
          sudahAda.push(infoItem);
        } else {
          belumAda.push(infoItem);
        }
      });
    });

    return {
      totalMapel: mapelInJadwal.length,
      sudahAda,
      belumAda
    };
  }, [accessibleJadwal, bankSoalList, kelasList, pembelajaranList, guruList, isOPSOrPanitia, currentUser]);

  // Pencarian Status Kelengkapan Soal (Hanya Pencarian Teks Tanpa Filter Dropdown)
  const filterStatusItemBySearch = (item) => {
    if (!searchStatusSoal.trim()) return true;
    const q = searchStatusSoal.toLowerCase();
    const matchMapel = (item.mapelNama || '').toLowerCase().includes(q);
    const matchKelas = `kelas ${item.tingkat}`.includes(q) || String(item.tingkat).includes(q);
    const matchGuru = (item.guruPengampuNama || '').toLowerCase().includes(q);
    const matchJudul = (item.bankJudul || '').toLowerCase().includes(q);
    return matchMapel || matchKelas || matchGuru || matchJudul;
  };

  const filteredStatusSudahAda = useMemo(() => {
    if (!statusKelengkapanSoalSemua) return [];
    return statusKelengkapanSoalSemua.sudahAda.filter(filterStatusItemBySearch);
  }, [statusKelengkapanSoalSemua, searchStatusSoal]);

  const filteredStatusBelumAda = useMemo(() => {
    if (!statusKelengkapanSoalSemua) return [];
    return statusKelengkapanSoalSemua.belumAda.filter(filterStatusItemBySearch);
  }, [statusKelengkapanSoalSemua, searchStatusSoal]);

  // Daftar Paket Soal untuk Tab ke-3: Kisi-Kisi Ujian
  // Aturan: Hanya Operator Sekolah yang melihat semua mapel; guru lainnya hanya melihat mapel & tingkat kelas yang diampunya saja.
  const kisiKisiTabData = useMemo(() => {
    const items = [];
    const seenBankIds = new Set();

    const mapelNameById = new Map((mapelList || []).map((m) => [Number(m.id), m.nama_mapel]));
    const guruNameById = new Map((guruList || []).map((g) => [Number(g.id), g.nama]));
    const kelasById = new Map((kelasList || []).map((k) => [Number(k.id), k]));

    const resolveGrade = (kelasObj) => {
      if (!kelasObj) return '';
      if (kelasObj.tingkat) return String(kelasObj.tingkat).trim();
      const upper = String(kelasObj.nama_kelas || '').toUpperCase().trim();
      if (upper.includes('VII') && !upper.includes('VIII')) return '7';
      if (upper.includes('VIII')) return '8';
      if (upper.includes('IX')) return '9';
      const m = upper.match(/\b([789])\b/);
      return m ? m[1] : '';
    };

    // Peta ketat pasangan (mapel_id -> Set<tingkat>) yang benar-benar diampu oleh guru login
    const myMapelTingkatMap = new Map();
    if (currentUser?.id) {
      (pembelajaranList || []).forEach((p) => {
        if (Number(p.guru_id) !== Number(currentUser.id) || !p.mapel_id) return;
        const mId = Number(p.mapel_id);
        if (!myMapelTingkatMap.has(mId)) myMapelTingkatMap.set(mId, new Set());
        const kObj = p.data_kelas || kelasById.get(Number(p.kelas_id));
        const grade = resolveGrade(kObj);
        if (grade) myMapelTingkatMap.get(mId).add(grade);
      });
    }

    const canAccessBankForKisi = (bank) => {
      if (isOperatorOnly) return true;
      if (!currentUser?.id || !bank) return false;
      const mId = Number(bank.mapel_id);
      const bankTingkat = String(bank.tingkat_kelas || '').trim();
      if (myMapelTingkatMap.size > 0) {
        const tingkatSet = myMapelTingkatMap.get(mId);
        if (!tingkatSet) return false;
        if (!bankTingkat || bankTingkat.toLowerCase() === 'semua' || tingkatSet.size === 0) return true;
        return tingkatSet.has(bankTingkat);
      }
      return Number(bank.guru_id) === Number(currentUser.id);
    };

    // 1. Dari mapel terjadwal yang sudah memiliki soal
    (statusKelengkapanSoalSemua?.sudahAda || []).forEach((it) => {
      if (!it.bankId || seenBankIds.has(Number(it.bankId))) return;
      const fullBank = (bankSoalList || []).find((b) => Number(b.id) === Number(it.bankId));
      if (!fullBank || !canAccessBankForKisi(fullBank)) return;
      seenBankIds.add(Number(fullBank.id));
      const { kisiKisi } = parseBankDeskripsiMeta(fullBank.deskripsi);
      const kisiStatus = !kisiKisi ? 'belum' : kisiKisi.status === 'published' ? 'published' : 'draft';
      items.push({
        bank: { ...fullBank, data_mapel: { nama_mapel: it.mapelNama } },
        bankId: fullBank.id,
        mapelId: it.mapelId,
        mapelNama: it.mapelNama,
        tingkat: String(fullBank.tingkat_kelas || it.tingkat || '-'),
        jenisUjian: fullBank.jenis_ujian || it.jenisUjian || 'PSTS',
        totalSoal: Number(fullBank.total_soal) || it.totalSoal || 0,
        guruPengampuNama: it.guruPengampuNama || guruNameById.get(Number(fullBank.guru_id)) || null,
        jadwalId: it.jadwalId || null,
        kisiKisi,
        kisiStatus,
        isOutdated: isKisiKisiOutdated(kisiKisi, Number(fullBank.total_soal) || 0),
      });
    });

    // 2. Sertakan juga paket soal lain yang sudah bersoal meski jadwalnya belum dibuat
    (bankSoalList || []).forEach((b) => {
      if ((Number(b.total_soal) || 0) <= 0 || seenBankIds.has(Number(b.id))) return;
      if (!canAccessBankForKisi(b)) return;
      seenBankIds.add(Number(b.id));
      const mNama = mapelNameById.get(Number(b.mapel_id)) || b.judul || 'Mata Pelajaran';
      const { kisiKisi } = parseBankDeskripsiMeta(b.deskripsi);
      const kisiStatus = !kisiKisi ? 'belum' : kisiKisi.status === 'published' ? 'published' : 'draft';
      items.push({
        bank: { ...b, data_mapel: { nama_mapel: mNama } },
        bankId: b.id,
        mapelId: b.mapel_id,
        mapelNama: mNama,
        tingkat: String(b.tingkat_kelas || '-'),
        jenisUjian: b.jenis_ujian || 'PSAS',
        totalSoal: Number(b.total_soal) || 0,
        guruPengampuNama: guruNameById.get(Number(b.guru_id)) || null,
        jadwalId: null,
        kisiKisi,
        kisiStatus,
        isOutdated: isKisiKisiOutdated(kisiKisi, Number(b.total_soal) || 0),
      });
    });

    items.sort((a, b) => {
      const mCmp = a.mapelNama.localeCompare(b.mapelNama);
      if (mCmp !== 0) return mCmp;
      return String(a.tingkat).localeCompare(String(b.tingkat));
    });

    const terbitCount = items.filter((i) => i.kisiStatus === 'published').length;
    const draftCount = items.filter((i) => i.kisiStatus === 'draft').length;
    const belumCount = items.filter((i) => i.kisiStatus === 'belum').length;

    return { items, terbitCount, draftCount, belumCount, totalCount: items.length };
  }, [statusKelengkapanSoalSemua, bankSoalList, mapelList, guruList, kelasList, pembelajaranList, isOperatorOnly, currentUser]);

  const filteredKisiKisiList = useMemo(() => {
    return (kisiKisiTabData.items || []).filter((item) => {
      if (filterKisiStatus !== 'semua' && item.kisiStatus !== filterKisiStatus) return false;
      if (!searchKisiKisi.trim()) return true;
      const q = searchKisiKisi.toLowerCase();
      return (
        (item.mapelNama || '').toLowerCase().includes(q) ||
        `kelas ${item.tingkat}`.toLowerCase().includes(q) ||
        (item.bank?.judul || '').toLowerCase().includes(q) ||
        (item.guruPengampuNama || '').toLowerCase().includes(q)
      );
    });
  }, [kisiKisiTabData, filterKisiStatus, searchKisiKisi]);

  const handleSaveJadwal = async (e) => {
    e.preventDefault();
    try {
      const payload = {
        nama_ujian: formData.nama_ujian,
        jenis_ujian: formData.jenis_ujian,
        tanggal_ujian: formData.tanggal_ujian,
        hari: formData.hari || calculateHari(formData.tanggal_ujian),
        jam_mulai: formData.jam_mulai,
        jam_selesai: formData.jam_selesai,
        durasi_menit: parseInt(formData.durasi_menit, 10) || 90,
        kelas_id: null,
        mapel_id: formData.mapel_id || null,
        guru_id: null,
        ruang_id: null,
        pengawas_guru_id: null,
        bank_soal_id: null,
        status: formData.status,
        acak_soal: formData.acak_soal,
        acak_opsi: formData.acak_opsi,
        wajib_dijawab: formData.wajib_dijawab ?? null,
        mode_berkelanjutan: formData.mode_berkelanjutan ?? null,
        skema_konversi: formData.skema_konversi || null,
        menit_tombol_selesai_aktif: parseInt(formData.menit_tombol_selesai_aktif, 10) || 15,
        sop_id: activeSop?.id || null,
      };

      if (formData.id) {
        const { error } = await supabase.from('cbt_jadwal_ujian').update(payload).eq('id', formData.id);
        if (error) throw error;
        Swal.fire('Berhasil', 'Jadwal ujian berhasil diperbarui.', 'success');
      } else {
        const { error } = await supabase.from('cbt_jadwal_ujian').insert([payload]);
        if (error) throw error;
        Swal.fire('Berhasil', 'Jadwal ujian baru berhasil ditambahkan.', 'success');
      }

      setIsModalOpen(false);
      fetchInitialData();
    } catch (err) {
      Swal.fire('Gagal', err.message || 'Terjadi kesalahan saat menyimpan jadwal.', 'error');
    }
  };

  const handleDeleteJadwal = async (id) => {
    const res = await Swal.fire({
      title: 'Hapus Jadwal Ujian?',
      text: 'Data jadwal beserta seluruh sesi siswa terkait akan dihapus secara permanen.',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus!',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#d33',
    });
    if (res.isConfirmed) {
      const { error } = await supabase.from('cbt_jadwal_ujian').delete().eq('id', id);
      if (error) {
        Swal.fire('Error', error.message, 'error');
      } else {
        Swal.fire('Terhapus', 'Jadwal berhasil dihapus.', 'success');
        fetchInitialData();
      }
    }
  };

  // Pencarian Jadwal (Tanpa Filter Dropdown)
  const filteredJadwal = accessibleJadwal
    .filter((j) => {
      if (filterHari !== 'Semua') {
        const itemHari = j.hari || calculateHari(j.tanggal_ujian);
        if (itemHari.toLowerCase() !== filterHari.toLowerCase()) return false;
      }
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const nama = (j.nama_ujian || '').toLowerCase();
        const mapel = (j.data_mapel?.nama_mapel || '').toLowerCase();
        const guru = (j.guru_pengampu?.nama || '').toLowerCase();
        if (!nama.includes(q) && !mapel.includes(q) && !guru.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      return (a.tanggal_ujian || '').localeCompare(b.tanggal_ujian || '') || (a.jam_mulai || '').localeCompare(b.jam_mulai || '');
    });

  // Grouping berdasarkan Hari & Tanggal
  const groupedByDate = filteredJadwal.reduce((acc, item) => {
    const key = `${item.hari}, ${new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(item.tanggal_ujian))}`;

    if (!acc[key]) acc[key] = [];
    acc[key].push(item);
    return acc;
  }, {});

  const handlePrintRekap = async () => {
    try {
      const [lembagaRes, panitiaRes, sopRes, guruRes, ruangRes, baRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase.from('cbt_struktur_panitia').select('*').order('id', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('cbt_sop_persetujuan').select('*').order('created_at', { ascending: false }).limit(1).maybeSingle(),
        supabase.from('data_guru').select('id, nama, nip').is('tanggal_keluar', null),
        supabase.from('data_ruang').select('id, kode_ruang, nama_ruang').order('kode_ruang', { ascending: true }),
        supabase
          .from('cbt_berita_acara')
          .select('jadwal_id, ruang_id, pengawas_guru_id, data_guru(id, nama, tanggal_keluar), data_ruang(id, kode_ruang, nama_ruang)'),
      ]);

      const lembaga = lembagaRes.data || {};
      const sop = sopRes.data || activeSop || {};
      const panitia = panitiaRes.data || activePanitia || {};
      const allGuru = guruRes.data || [];
      const allRuang = ruangRes.data || [];
      const allBa = baRes.data || [];

      let ketuaNama = 'Ketua Panitia';
      let ketuaNip = '-';
      if (panitia.ketua_panitia_guru_id) {
        const found = allGuru.find((g) => Number(g.id) === Number(panitia.ketua_panitia_guru_id));
        if (found) {
          ketuaNama = found.nama;
          ketuaNip = found.nip || '-';
        }
      }

      const kepsekNama = lembaga.kepala_sekolah || 'Kepala Sekolah';
      const kepsekNip = lembaga.nip_kepala_sekolah || '-';

      const sorted = [...jadwalList].sort((a, b) => {
        return (a.tanggal_ujian || '').localeCompare(b.tanggal_ujian || '') || (a.jam_mulai || '').localeCompare(b.jam_mulai || '');
      });

      const jadwalIdSet = new Set(sorted.map((j) => Number(j.id)));
      const pengawasByJadwalRuang = {};
      const usedRuangIds = new Set();
      allBa.forEach((item) => {
        if (!item.jadwal_id || !item.ruang_id || !jadwalIdSet.has(Number(item.jadwal_id))) return;
        if (item.data_guru?.tanggal_keluar) return;
        usedRuangIds.add(Number(item.ruang_id));
        const jKey = Number(item.jadwal_id);
        if (!pengawasByJadwalRuang[jKey]) pengawasByJadwalRuang[jKey] = {};
        if (item.data_guru?.nama) {
          pengawasByJadwalRuang[jKey][Number(item.ruang_id)] = item.data_guru.nama;
        }
      });

      const ruangCols = (
        usedRuangIds.size > 0
          ? allRuang.filter((r) => usedRuangIds.has(Number(r.id)))
          : allRuang.filter((r) => {
            const nr = String(r.nama_ruang || '').trim().toLowerCase();
            return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
          })
      ).sort((a, b) =>
        String(a.kode_ruang || a.nama_ruang || '').localeCompare(
          String(b.kode_ruang || b.nama_ruang || ''),
          'id',
          { numeric: true }
        )
      );

      const formatRoomColTitle = (r) => {
        const nama = String(r.nama_ruang || '-').trim();
        const kode = String(r.kode_ruang || '').trim();
        return kode ? `${nama} (${kode})` : nama;
      };

      const formatDateIndo = (dateStr) => {
        if (!dateStr) return '-';
        const d = new Date(dateStr);
        const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
        const days = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
        return `${days[d.getDay()]}, ${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
      };

      const totalCols = 6 + Math.max(ruangCols.length, 1);

      const rowsHtml = sorted
        .map((j, idx) => {
          const ruangCells =
            ruangCols.length > 0
              ? ruangCols
                .map((r) => {
                  const namaPengawas = pengawasByJadwalRuang[Number(j.id)]?.[Number(r.id)] || '-';
                  return `<td style="border:1px solid #000; padding:3px 5px; text-align:center; font-size:8.5pt;">${namaPengawas}</td>`;
                })
                .join('')
              : `<td style="border:1px solid #000; padding:3px 5px; text-align:center; font-size:8.5pt;">${j.pengawas?.nama || '-'}</td>`;
          return `
        <tr style="height:28px; ${idx % 2 === 1 ? 'background-color:#f9fafb;' : ''}">
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${idx + 1}</td>
          <td style="border:1px solid #000; padding:3px 6px; font-weight:600; white-space:nowrap;">${formatDateIndo(j.tanggal_ujian)}</td>
          <td style="border:1px solid #000; text-align:center; font-family:monospace; white-space:nowrap;">${j.jam_mulai?.substring(0, 5)} - ${j.jam_selesai?.substring(0, 5)}</td>
          <td style="border:1px solid #000; text-align:center;">${j.durasi_menit}m</td>
          <td style="border:1px solid #000; text-align:center; font-weight:bold;">${j.jenis_ujian || 'CBT'}</td>
          <td style="border:1px solid #000; padding:3px 6px; font-weight:700;">${j.data_mapel?.nama_mapel || j.nama_ujian}</td>
          ${ruangCells}
        </tr>
      `;
        })
        .join('');

      let ttdKetuaHtml = '';
      if (sop?.tanda_tangan_ketua) {
        if (sop.tanda_tangan_ketua.startsWith('<svg')) {
          ttdKetuaHtml = `<div style="height:60px; display:flex; align-items:center; justify-content:center;">${sop.tanda_tangan_ketua}</div>`;
        } else {
          ttdKetuaHtml = `<img src="${sop.tanda_tangan_ketua}" style="max-height:60px; max-width:160px; object-fit:contain;" />`;
        }
      } else {
        ttdKetuaHtml = '<div style="height:60px;"></div>';
      }

      const ruangSubHeaders =
        ruangCols.length > 0
          ? ruangCols.map((r) => `<th style="font-size:8.5pt;">${formatRoomColTitle(r)}</th>`).join('')
          : `<th style="font-size:8.5pt;">Pengawas</th>`;

      const printHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8" />
          <title>Jadwal Pelaksanaan Ujian CBT - ${lembaga.nama_lembaga || 'SMP IT HM'}</title>
          <style>
            @page { size: A4 landscape; margin: 12mm; }
            body { font-family: 'Times New Roman', Times, serif; font-size: 10.5pt; color: #000; line-height: 1.3; margin: 0; padding: 12px; }
            .header-table { width: 100%; border-collapse: collapse; border-bottom: 3px double #000; padding-bottom: 6px; margin-bottom: 10px; }
            .kop-title { font-size: 14pt; font-weight: bold; text-transform: uppercase; margin: 0; }
            .kop-sub { font-size: 9pt; margin: 2px 0; }
            .doc-title { text-align: center; font-weight: bold; text-decoration: underline; font-size: 12.5pt; text-transform: uppercase; margin: 10px 0 2px 0; }
            .content-table { width: 100%; border-collapse: collapse; border: 1px solid #000; font-size: 9pt; font-family: Arial, sans-serif; margin-top: 10px; }
            .content-table th { border: 1px solid #000; background-color: #f1f5f9; padding: 5px 4px; font-weight: bold; text-align: center; }
            .ttd-container { margin-top: 24px; display: flex; justify-content: space-between; page-break-inside: avoid; }
            .ttd-box { width: 42%; text-align: center; font-size: 10pt; }
          </style>
        </head>
        <body>
          <table class="header-table">
            <tr>
              <td style="width: 70px; text-align: center; vertical-align: middle;">
                ${lembaga.logo_url ? `<img src="${lembaga.logo_url}" style="width: 60px; height: 60px; object-fit: contain;" />` : ''}
              </td>
              <td style="text-align: center; vertical-align: middle;">
                <div style="font-size: 10.5pt; font-weight: bold; text-transform: uppercase;">${lembaga.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-title">${lembaga.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN'}</div>
                <div class="kop-sub">NPSN: ${lembaga.npsn || '70004822'} | ${lembaga.alamat || 'Subang, Jawa Barat'}</div>
                <div class="kop-sub" style="font-size: 8pt; color: #444;">Telp: ${lembaga.telepon || '-'} | Email: ${lembaga.email || '-'}</div>
              </td>
            </tr>
          </table>

          <div class="doc-title">JADWAL PELAKSANAAN UJIAN BERBASIS KOMPUTER (CBT) &amp; PENGAWAS RUANG</div>
          <div style="text-align: center; font-size: 10pt; font-weight: bold; margin-bottom: 10px;">TAHUN AJARAN ${sop.tahun_ajaran || '2025/2026'}</div>

          <table class="content-table">
            <thead>
              <tr>
                <th rowspan="2" style="width: 28px;">No</th>
                <th rowspan="2" style="width: 135px; text-align: left; padding-left: 6px;">Hari, Tanggal</th>
                <th rowspan="2" style="width: 84px;">Waktu (WIB)</th>
                <th rowspan="2" style="width: 46px;">Durasi</th>
                <th rowspan="2" style="width: 52px;">Jenis</th>
                <th rowspan="2" style="text-align: left; padding-left: 6px;">Mata Pelajaran</th>
                <th colspan="${Math.max(ruangCols.length, 1)}">Pengawas Ruang</th>
              </tr>
              <tr>
                ${ruangSubHeaders}
              </tr>
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="${totalCols}" style="text-align:center; padding:15px;">Belum ada jadwal ujian yang terdaftar.</td></tr>`}
            </tbody>
          </table>

          <div class="ttd-container">
            <div class="ttd-box">
              <p style="margin: 0;">Mengetahui,</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Kepala Sekolah,</p>
              <div style="height: 65px;"></div>
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${kepsekNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${kepsekNip}</p>
            </div>
            <div class="ttd-box">
              <p style="margin: 0;">${sop.titimangsa_tempat || 'Compreng'}, ${formatDateIndo(sop.titimangsa_tanggal || new Date().toISOString().split('T')[0])}</p>
              <p style="margin: 2px 0 0 0; font-weight: bold;">Ketua Panitia CBT,</p>
              ${ttdKetuaHtml}
              <p style="margin: 0; font-weight: bold; text-decoration: underline;">${ketuaNama}</p>
              <p style="margin: 2px 0 0 0; font-size: 9pt; color: #444;">NIP. ${ketuaNip}</p>
            </div>
          </div>
        </body>
        </html>
      `;

      let iframe = document.getElementById('print-rekap-iframe');
      if (!iframe) {
        iframe = document.createElement('iframe');
        iframe.id = 'print-rekap-iframe';
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);
      }
      const doc = iframe.contentWindow.document;
      doc.open();
      doc.write(printHtml);
      doc.close();
      iframe.contentWindow.focus();
      setTimeout(() => {
        iframe.contentWindow.print();
      }, 500);
    } catch (e) {
      console.error('Error print rekap on web:', e);
      window.print();
    }
  };

  // Helper: Pemetaan Default Ruang Berdasarkan Kelas Asal Siswa (Prioritas data_kelas)
  const getRuangDefaultForSiswa = (siswa, kList, rList) => {
    const sKelas = (siswa?.kelas || '').trim().toLowerCase();

    // 1. Cek dari data_kelas: jika kelas siswa memiliki ruang_id di data_kelas, gunakan langsung!
    const matchedK = (kList || []).find((k) => (k.nama_kelas || '').trim().toLowerCase() === sKelas);
    if (matchedK && matchedK.ruang_id) {
      const foundR = (rList || []).find((r) => Number(r.id) === Number(matchedK.ruang_id));
      if (foundR) {
        return String(foundR.id);
      }
    }

    // Ruangan non-kantor umum (hanya mengecualikan ruang yang bernama persis kantor/teras kantor)
    const validRuang = (rList || []).filter((r) => {
      const nr = (r.nama_ruang || '').trim().toLowerCase();
      return nr !== 'kantor' && nr !== 'teras' && nr !== 'teras kantor';
    });

    // 2. Pencocokan cerdas teks nama kelas dengan nama ruang (jika di data_kelas belum diatur)
    if (sKelas.includes('vii') || sKelas.startsWith('7')) {
      const r7 = validRuang.find(
        (r) => r.nama_ruang.toLowerCase().includes('7') || r.nama_ruang.toLowerCase().includes('vii')
      );
      if (r7) return String(r7.id);
    }
    if (sKelas.includes('viii') || sKelas.startsWith('8')) {
      const r8 = validRuang.find(
        (r) => r.nama_ruang.toLowerCase().includes('8') || r.nama_ruang.toLowerCase().includes('viii')
      );
      if (r8) return String(r8.id);
    }
    if (sKelas.includes('ix-a') || sKelas.includes('9-a') || sKelas.includes('9a')) {
      const r9a = validRuang.find((r) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9a') || nr.includes('ixa');
      });
      if (r9a) return String(r9a.id);
    }
    if (sKelas.includes('ix-b') || sKelas.includes('9-b') || sKelas.includes('9b')) {
      const r9b = validRuang.find((r) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9b') || nr.includes('ixb');
      });
      if (r9b) return String(r9b.id);
    }
    if (sKelas.includes('ix-c') || sKelas.includes('9-c') || sKelas.includes('9c')) {
      const r9c = validRuang.find((r) => {
        const nr = r.nama_ruang.toLowerCase().replace(/[\s-]/g, '');
        return nr.includes('9c') || nr.includes('ixc');
      });
      if (r9c) return String(r9c.id);
    }
    if (sKelas.includes('ix') || sKelas.startsWith('9')) {
      const r9 = validRuang.find(
        (r) => r.nama_ruang.toLowerCase().includes('9') || r.nama_ruang.toLowerCase().includes('ix')
      );
      if (r9) return String(r9.id);
    }

    if (matchedK && matchedK.ruang_id) return String(matchedK.ruang_id);
    if (validRuang.length > 0) return String(validRuang[0].id);
    return rList?.[0] ? String(rList[0].id) : '1';
  };

  // Handlers Pengaturan Ruang Peserta
  const handleOpenRuangPesertaModal = async (jadwal) => {
    const target = jadwal || (jadwalList.length > 0 ? jadwalList[0] : null);
    if (!target) {
      Swal.fire('Peringatan', 'Tidak ada jadwal ujian yang dipilih.', 'warning');
      return;
    }
    setTargetJadwalForRuang(target);
    setApplyToAllJadwal(true);
    setIsRuangPesertaModalOpen(true);
    setLoadingRuangPeserta(true);

    try {
      const { data: sData } = await supabase
        .from('data_siswa')
        .select('id, nama, nipd, nisn, kelas, foto_url, status_keaktifan')
        .eq('status_keaktifan', 'Aktif')
        .neq('kelas', 'Calon Siswa')
        .order('kelas', { ascending: true })
        .order('nama', { ascending: true });

      const allSiswa = sData || [];
      setSiswaPesertaList(allSiswa);

      // Coba ambil alokasi untuk target spesifik terlebih dahulu
      let { data: existingAlloc } = await supabase
        .from('cbt_peserta_ruang')
        .select('siswa_id, ruang_id, jadwal_id, nomor_meja')
        .eq('jadwal_id', target.id);

      // Jika jadwal spesifik ini belum memiliki alokasi, cari alokasi yang sudah pernah diatur dari jadwal mana pun
      if (!existingAlloc || existingAlloc.length === 0) {
        const { data: anyAlloc } = await supabase
          .from('cbt_peserta_ruang')
          .select('siswa_id, ruang_id, jadwal_id, nomor_meja')
          .order('id', { ascending: false });
        if (anyAlloc && anyAlloc.length > 0) {
          const fallbackJId = anyAlloc[0].jadwal_id;
          existingAlloc = anyAlloc.filter(a => a.jadwal_id === fallbackJId);
        }
      }

      const currentMode = target.mode_ruang || 'default';
      setModeRuang(currentMode);

      const allRIds = (ruangList || []).map((r) => String(r.id));
      setSelectedActiveRuangIds(allRIds);

      const newMap = {};
      const seatMap = {};
      const allDistinctKelas = Array.from(
        new Set(allSiswa.map((s) => s.kelas).filter(Boolean))
      ).sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true }));

      if (existingAlloc && existingAlloc.length > 0) {
        const allocSiswaIds = new Set();
        existingAlloc.forEach((a) => {
          newMap[String(a.siswa_id)] = String(a.ruang_id);
          allocSiswaIds.add(String(a.siswa_id));
          if (a.nomor_meja) seatMap[String(a.siswa_id)] = Number(a.nomor_meja);
        });
        const allocatedKelas = Array.from(
          new Set(
            allSiswa
              .filter((s) => allocSiswaIds.has(String(s.id)))
              .map((s) => s.kelas)
              .filter(Boolean)
          )
        );
        setSelectedExamKelasNames(allocatedKelas.length > 0 ? allocatedKelas : allDistinctKelas);
      } else {
        setSelectedExamKelasNames(allDistinctKelas);
        allSiswa.forEach((s) => {
          const targetRId = getRuangDefaultForSiswa(s, kelasList, ruangList);
          newMap[String(s.id)] = String(targetRId);
        });
      }
      setAlokasiRuangMap(newMap);
      setAlokasiSeatMap(seatMap);

      // Inisialisasi ruangan target untuk mode custom (prioritas ruang kelas non kantor)
      const firstClassroom = (ruangList || []).find((r) => !r.nama_ruang.toLowerCase().includes('kantor')) || ruangList?.[0];
      if (firstClassroom) {
        setCustomTargetRuangId(String(firstClassroom.id));
      }
    } catch (err) {
      console.error('Error open pengaturan ruang peserta on web:', err);
    } finally {
      setLoadingRuangPeserta(false);
    }
  };

  const availableExamKelasNames = useMemo(() => {
    return Array.from(
      new Set((siswaPesertaList || []).map((s) => s.kelas).filter(Boolean))
    ).sort((a, b) => String(a).localeCompare(String(b), 'id', { numeric: true }));
  }, [siswaPesertaList]);

  const eligibleSiswaPesertaList = useMemo(() => {
    const allowedSet = new Set(selectedExamKelasNames);
    return (siswaPesertaList || []).filter((s) => allowedSet.has(s.kelas));
  }, [siswaPesertaList, selectedExamKelasNames]);

  const handleToggleExamKelas = (kelasName) => {
    const isCurrentlyChecked = selectedExamKelasNames.includes(kelasName);
    const nextKelas = isCurrentlyChecked
      ? selectedExamKelasNames.filter((k) => k !== kelasName)
      : [...selectedExamKelasNames, kelasName];
    setSelectedExamKelasNames(nextKelas);

    if (isCurrentlyChecked) {
      // Hapus siswa kelas yang di-uncheck dari alokasi ruang & kursi
      const removedIds = new Set(
        siswaPesertaList.filter((s) => s.kelas === kelasName).map((s) => String(s.id))
      );
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        removedIds.forEach((id) => delete next[id]);
        return next;
      });
      setAlokasiSeatMap((prev) => {
        const next = { ...prev };
        removedIds.forEach((id) => delete next[id]);
        return next;
      });
    } else {
      // Tambahkan kembali ke ruang default jika belum dialokasikan
      const addedSiswa = siswaPesertaList.filter((s) => s.kelas === kelasName);
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        addedSiswa.forEach((s) => {
          if (!next[String(s.id)]) {
            next[String(s.id)] = String(getRuangDefaultForSiswa(s, kelasList, ruangList));
          }
        });
        return next;
      });
    }
  };

  const handleToggleAllExamKelas = (selectAll) => {
    if (selectAll) {
      setSelectedExamKelasNames(availableExamKelasNames);
      setAlokasiRuangMap((prev) => {
        const next = { ...prev };
        siswaPesertaList.forEach((s) => {
          if (!next[String(s.id)]) {
            next[String(s.id)] = String(getRuangDefaultForSiswa(s, kelasList, ruangList));
          }
        });
        return next;
      });
    } else {
      setSelectedExamKelasNames([]);
      setAlokasiRuangMap({});
      setAlokasiSeatMap({});
    }
  };

  const handleAcakRuangan = () => {
    if (selectedActiveRuangIds.length === 0) {
      Swal.fire('Peringatan', 'Silakan pilih minimal 1 ruangan untuk pengacakan.', 'warning');
      return;
    }
    if (eligibleSiswaPesertaList.length === 0) {
      Swal.fire('Peringatan', 'Silakan ceklis minimal 1 kelas peserta ujian terlebih dahulu.', 'warning');
      return;
    }
    // 1b. Distribusi merata per kelas ke semua ruangan aktif (hanya kelas yang diceklis)
    const newMap = distributeStudentsEvenlyByClass(eligibleSiswaPesertaList, selectedActiveRuangIds);
    // 2a. Sekaligus acak urutan kursi antar kelas di tiap ruangan
    const seatedRooms = buildRoomSeatingOrder(eligibleSiswaPesertaList, newMap, ruangList, 'acak');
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
      `${eligibleSiswaPesertaList.length} peserta (${selectedExamKelasNames.length} kelas terpilih) telah diacak merata ke ${selectedActiveRuangIds.length} ruangan aktif.`,
      'success'
    );
  };

  const handleResetToDefault = () => {
    const defMap = {};
    eligibleSiswaPesertaList.forEach((s) => {
      const targetRId = getRuangDefaultForSiswa(s, kelasList, ruangList);
      defMap[String(s.id)] = String(targetRId);
    });
    setAlokasiRuangMap(defMap);
    setAlokasiSeatMap({});
  };

  const handleOpenPrintRoomPicker = (docType = 'denah') => {
    const roomsWithSeats = buildRoomsForPrint(
      eligibleSiswaPesertaList,
      alokasiRuangMap,
      ruangList,
      modeRuang,
      alokasiSeatMap
    );
    if (roomsWithSeats.length === 0) {
      Swal.fire('Info', 'Belum ada peserta yang dialokasikan ke ruangan.', 'info');
      return;
    }
    setPrintRoomPickerRooms(roomsWithSeats);
    setPrintRoomPickerDocType(docType);
  };

  const handlePrintRuangDocument = async (docType = 'denah', targetRuangId = null) => {
    try {
      setPrintingRoomId(String(targetRuangId || 'all'));
      const allRooms = buildRoomsForPrint(
        eligibleSiswaPesertaList,
        alokasiRuangMap,
        ruangList,
        modeRuang,
        alokasiSeatMap
      );
      const roomsWithSeats = targetRuangId
        ? allRooms.filter((r) => String(r.ruangId) === String(targetRuangId))
        : allRooms;

      if (roomsWithSeats.length === 0) {
        Swal.fire('Info', 'Belum ada peserta yang dialokasikan pada ruangan tersebut.', 'info');
        return;
      }

      const { data: lembagaData } = await supabase
        .from('data_lembaga')
        .select('*')
        .limit(1)
        .maybeSingle();

      const jenisUjian = targetJadwalForRuang?.jenis_ujian || activeSop?.jenis_ujian || 'UJIAN CBT';
      const tahunAjaran = activePanitia?.tahun_ajaran || '';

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
      console.error('Error print ruang document:', err);
      Swal.fire('Gagal Mencetak', err.message || 'Terjadi kesalahan saat menyiapkan cetakan.', 'error');
    } finally {
      setPrintingRoomId(null);
    }
  };

  const handleSavePengaturanRuang = async () => {
    if (!targetJadwalForRuang?.id && (!jadwalList || jadwalList.length === 0)) return;
    if (eligibleSiswaPesertaList.length === 0) {
      Swal.fire('Peringatan', 'Pilih minimal 1 kelas peserta ujian sebelum menyimpan.', 'warning');
      return;
    }
    try {
      setSavingRuangPeserta(true);

      const targetJadwalIds = applyToAllJadwal
        ? (jadwalList || []).map((j) => j.id)
        : [targetJadwalForRuang.id];

      // Update mode_ruang di cbt_jadwal_ujian
      await supabase
        .from('cbt_jadwal_ujian')
        .update({ mode_ruang: modeRuang })
        .in('id', targetJadwalIds);

      // Hapus alokasi lama untuk jadwal-jadwal target
      await supabase
        .from('cbt_peserta_ruang')
        .delete()
        .in('jadwal_id', targetJadwalIds);

      // 2a. Bangun nomor_meja 1..N per ruangan (hanya untuk siswa dari kelas yang diceklis)
      const seatedRooms =
        modeRuang === 'acak' && Object.keys(alokasiSeatMap).length > 0
          ? buildRoomsForPrint(eligibleSiswaPesertaList, alokasiRuangMap, ruangList, modeRuang, alokasiSeatMap)
          : buildRoomSeatingOrder(eligibleSiswaPesertaList, alokasiRuangMap, ruangList, modeRuang);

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

      if (payload.length > 0) {
        const batchSize = 500;
        for (let i = 0; i < payload.length; i += batchSize) {
          const batch = payload.slice(i, i + batchSize);
          const { error } = await supabase.from('cbt_peserta_ruang').insert(batch);
          if (error) throw error;
        }
      }

      Swal.fire(
        'Sukses',
        `Pengaturan ruang peserta berhasil disimpan dengan mode ${modeRuang.toUpperCase()}${targetJadwalIds.length > 1 ? ` untuk ${targetJadwalIds.length} jadwal pelaksanaan ujian` : ''
        }!`,
        'success'
      );
      setIsRuangPesertaModalOpen(false);
      fetchInitialData();
    } catch (err) {
      console.error('Error save ruang peserta:', err);
      Swal.fire('Gagal Menyimpan', err.message || 'Terjadi kesalahan sistem.', 'error');
    } finally {
      setSavingRuangPeserta(false);
    }
  };

  // Handlers Pengaturan Pengawas Setiap Ruangan
  const handleOpenPengawasRuangModal = async (jadwal) => {
    if (!jadwal) return;
    setTargetJadwalForPengawas(jadwal);
    setIsPengawasRuangModalOpen(true);
    setLoadingPengawasRuang(true);
    setGlobalPengawasId('');

    try {
      // 1. Ambil data ruangan yang terasosiasi dengan jadwal ini (cbt_peserta_ruang)
      let { data: pRuangData } = await supabase
        .from('cbt_peserta_ruang')
        .select('ruang_id')
        .eq('jadwal_id', jadwal.id);

      // Jika jadwal spesifik ini belum memiliki entri cbt_peserta_ruang, 
      // gunakan alokasi ruang peserta yang sudah diatur di halaman jadwal ujian
      if (!pRuangData || pRuangData.length === 0) {
        const { data: fallbackPRuang } = await supabase
          .from('cbt_peserta_ruang')
          .select('ruang_id');
        if (fallbackPRuang && fallbackPRuang.length > 0) {
          pRuangData = fallbackPRuang;
        }
      }

      const pesertaPerRuang = {};
      if (pRuangData && pRuangData.length > 0) {
        pRuangData.forEach((p) => {
          if (p.ruang_id) {
            pesertaPerRuang[p.ruang_id] = (pesertaPerRuang[p.ruang_id] || 0) + 1;
          }
        });
      }

      // 2. Ambil penugasan pengawas yang sudah tersimpan di cbt_berita_acara (hanya guru aktif)
      const { data: existingBA } = await supabase
        .from('cbt_berita_acara')
        .select('ruang_id, pengawas_guru_id, data_guru(tanggal_keluar)')
        .eq('jadwal_id', jadwal.id);

      const existingPengawasMap = {};
      (existingBA || []).forEach((ba) => {
        if (ba.data_guru?.tanggal_keluar) return; // Abaikan jika pengawas sudah tidak aktif
        if (ba.ruang_id) {
          existingPengawasMap[ba.ruang_id] = ba.pengawas_guru_id;
        }
      });

      // 3. Susun daftar ruangan berdasarkan pengaturan ruang ujian yang sudah ada
      const hasPesertaAllocation = Object.keys(pesertaPerRuang).length > 0;
      const targetRuangList = hasPesertaAllocation
        ? (ruangList || []).filter((r) => (pesertaPerRuang[r.id] || 0) > 0 || existingPengawasMap[r.id])
        : (ruangList || []).filter((r) => !r.nama_ruang.toLowerCase().includes('kantor'));

      const rooms = (targetRuangList.length > 0 ? targetRuangList : (ruangList || [])).map((r) => {
        const pesertaCount = pesertaPerRuang[r.id] || 0;
        const assignedGuruId = existingPengawasMap[r.id] || (existingBA?.length ? '' : (jadwal.pengawas_guru_id || ''));
        return {
          ruang_id: r.id,
          nama_ruang: r.nama_ruang,
          kode_ruang: r.kode_ruang || '',
          jumlah_peserta: pesertaCount,
          pengawas_guru_id: assignedGuruId ? String(assignedGuruId) : ''
        };
      });

      rooms.sort((a, b) => {
        return a.nama_ruang.localeCompare(b.nama_ruang, undefined, { numeric: true });
      });

      setPengawasRuangList(rooms);
    } catch (err) {
      console.error('Error open pengawas ruang modal:', err);
      Swal.fire('Error', 'Gagal memuat data pengawas ruangan.', 'error');
    } finally {
      setLoadingPengawasRuang(false);
    }
  };

  const handleSavePengawasRuang = async () => {
    if (!targetJadwalForPengawas) return;
    setSavingPengawasRuang(true);
    try {
      const upsertPayload = pengawasRuangList
        .filter((item) => Boolean(item.pengawas_guru_id) || item.jumlah_peserta > 0)
        .map((item) => ({
          jadwal_id: targetJadwalForPengawas.id,
          ruang_id: Number(item.ruang_id),
          pengawas_guru_id: item.pengawas_guru_id ? Number(item.pengawas_guru_id) : null
        }));

      if (upsertPayload.length > 0) {
        const { error: upsertErr } = await supabase
          .from('cbt_berita_acara')
          .upsert(upsertPayload, { onConflict: 'jadwal_id, ruang_id' });
        if (upsertErr) throw upsertErr;
      }

      const firstAssigned = pengawasRuangList.find((item) => Boolean(item.pengawas_guru_id));
      if (firstAssigned) {
        await supabase
          .from('cbt_jadwal_ujian')
          .update({ pengawas_guru_id: Number(firstAssigned.pengawas_guru_id) })
          .eq('id', targetJadwalForPengawas.id);
      }

      Swal.fire({
        icon: 'success',
        title: 'Pengawas Ruangan Disimpan',
        text: `Pengawas berhasil diatur untuk setiap ruangan pada sesi ujian "${targetJadwalForPengawas.nama_ujian}".`,
        timer: 1800,
        showConfirmButton: false
      });

      setIsPengawasRuangModalOpen(false);
      await fetchInitialData();
    } catch (err) {
      console.error('Error save pengawas ruang:', err);
      Swal.fire('Gagal Menyimpan', err.message || 'Terjadi kesalahan sistem.', 'error');
    } finally {
      setSavingPengawasRuang(false);
    }
  };

  // Handler Buka Modal Pilih Ruangan Sebelum Awasi Ujian
  const handleOpenAwasiModal = async (jadwal) => {
    setTargetJadwalForAwasi(jadwal);
    // Ambil daftar ruangan yang memiliki peserta di cbt_peserta_ruang
    let { data: prData } = await supabase
      .from('cbt_peserta_ruang')
      .select('ruang_id, data_ruang(nama_ruang)')
      .eq('jadwal_id', jadwal.id);

    if (!prData || prData.length === 0) {
      const { data: latestPR } = await supabase
        .from('cbt_peserta_ruang')
        .select('jadwal_id')
        .order('id', { ascending: false })
        .limit(1);
      if (latestPR && latestPR.length > 0) {
        const { data: fbData } = await supabase
          .from('cbt_peserta_ruang')
          .select('ruang_id, data_ruang(nama_ruang)')
          .eq('jadwal_id', latestPR[0].jadwal_id);
        if (fbData && fbData.length > 0) prData = fbData;
      }
    }

    const mapR = new Map();
    (prData || []).forEach((p) => {
      if (p.ruang_id && !mapR.has(String(p.ruang_id))) {
        mapR.set(String(p.ruang_id), p.data_ruang?.nama_ruang || `Ruang ${p.ruang_id}`);
      }
    });

    let list = Array.from(mapR.entries()).map(([id, nama_ruang]) => ({ id, nama_ruang }));
    if (list.length === 0) {
      list = (ruangList || []).map((r) => ({ id: String(r.id), nama_ruang: r.nama_ruang }));
    }

    setAvailableRuangForAwasi(list);
    setSelectedRuangIdForAwasi(list[0]?.id || '1');
    setIsPilihRuangAwasiModalOpen(true);
  };

  const handleConfirmAwasi = () => {
    if (!targetJadwalForAwasi) return;
    setIsPilihRuangAwasiModalOpen(false);
    navigate(`/cbt/pengawas/${targetJadwalForAwasi.id}?ruangId=${selectedRuangIdForAwasi}`);
  };



  const todayName = getOperationalDayName();

  return (
    <div className="min-h-screen pb-10 space-y-5">
      {/* Centered Saving Overlay */}
      {(savingRuangPeserta || savingPengawasRuang) && (
        <div className="fixed inset-0 z-50 bg-slate-900/35 backdrop-blur-[2px] flex items-center justify-center print:hidden">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-100 px-6 py-5 flex items-center gap-3.5">
            <div className="w-6 h-6 border-[3px] border-[#1E257F]/20 border-t-[#1E257F] rounded-full animate-spin" />
            <div>
              <p className="text-sm font-bold text-slate-900">Menyimpan Perubahan Jadwal...</p>
              <p className="text-xs text-slate-500">Mohon tunggu sebentar</p>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Page Header */}
      <header className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-5 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden">
        <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-indigo-50 text-[#1E257F] flex items-center justify-center shrink-0">
              <Calendar size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="text-xl md:text-2xl font-extrabold text-[#1E257F] tracking-tight truncate">
                  Jadwal Pelaksanaan CBT
                </h1>
                {activeSop?.is_approved ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-emerald-50 text-emerald-700 text-[11px] font-bold rounded-full border border-emerald-200">
                    <CheckCircle2 size={12} /> SOP Aktif: {activeSop.jenis_ujian}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 bg-amber-50 text-amber-700 text-[11px] font-bold rounded-full border border-amber-200">
                    <AlertTriangle size={12} /> {activeSop?.jenis_ujian || 'CBT'} Aktif
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 truncate">
                Penjadwalan ujian, pengaturan ruang &amp; pengawas, kelengkapan soal, dan kisi-kisi
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={fetchInitialData}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-slate-700 text-xs font-bold hover:bg-slate-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>

            {isOPSOrPanitia && (
              <button
                type="button"
                onClick={() => setIsPengaturanModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl border border-gray-200 transition cursor-pointer"
              >
                <Settings size={14} className="text-slate-600" />
                <span>Pengaturan</span>
              </button>
            )}

            {isOPSOrPanitia && (
              <button
                type="button"
                onClick={() => handleOpenRuangPesertaModal(null)}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-indigo-50 hover:bg-indigo-100 text-[#1E257F] font-bold text-xs rounded-xl border border-indigo-200 transition cursor-pointer"
                title="Pengaturan Ruang Peserta Ujian"
              >
                <Building size={14} />
                <span>Ruang Peserta</span>
              </button>
            )}

            {isOPSOrPanitia && (
              <button
                type="button"
                onClick={handlePrintRekap}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                <Printer size={14} />
                <span>Cetak</span>
              </button>
            )}

            {isOPSOrPanitia && (
              <button
                type="button"
                onClick={() => {
                  const today = getLocalDate();
                  setFormData({
                    id: null,
                    nama_ujian: `${activeSop?.jenis_ujian || 'Ujian'} Mata Pelajaran`,
                    jenis_ujian: activeSop?.jenis_ujian || 'PSTS',
                    tanggal_ujian: today,
                    hari: getOperationalDayName(),
                    jam_mulai: '07:30',
                    jam_selesai: '09:00',
                    durasi_menit: 90,
                    kelas_id: '',
                    mapel_id: mapelList[0]?.id || '',
                    guru_id: '',
                    ruang_id: '',
                    pengawas_guru_id: '',
                    bank_soal_id: '',
                    status: 'terjadwal',
                    acak_soal: true,
                    acak_opsi: true,
                    wajib_dijawab: null,
                    mode_berkelanjutan: null,
                    skema_konversi: null,
                    menit_tombol_selesai_aktif: 15,
                  });
                  setIsModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1E257F] hover:bg-indigo-900 text-white font-bold text-xs rounded-xl shadow-xs transition cursor-pointer"
              >
                <Plus size={14} />
                <span>Tambah Jadwal</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Toolbar Terpadu: Tab Utama + Filter Hari + Pencarian */}
      <div className="bg-white rounded-2xl border border-gray-200 shadow-2xs overflow-hidden">
        <div className="p-2 border-b border-gray-100 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveMainTab('jadwal')}
            className={`flex-1 min-w-[140px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${activeMainTab === 'jadwal'
              ? 'bg-[#1E257F] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50'
              }`}
          >
            <Calendar size={14} />
            <span>Jadwal Ujian</span>
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full ${activeMainTab === 'jadwal' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                }`}
            >
              {accessibleJadwal.length}
            </span>
          </button>

          {statusKelengkapanSoalSemua && (
            <button
              type="button"
              onClick={() => setActiveMainTab('kelengkapan')}
              className={`flex-1 min-w-[160px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${activeMainTab === 'kelengkapan'
                ? 'bg-[#1E257F] text-white shadow-xs'
                : 'text-slate-600 hover:bg-slate-50'
                }`}
            >
              <FileCheck size={14} />
              <span>Status Kelengkapan Soal</span>
              <span
                className={`text-[11px] px-2 py-0.5 rounded-full ${activeMainTab === 'kelengkapan'
                  ? 'bg-white/20 text-white'
                  : (statusKelengkapanSoalSemua.belumAda?.length || 0) > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-emerald-100 text-emerald-700'
                  }`}
              >
                {statusKelengkapanSoalSemua.sudahAda?.length || 0}/{(statusKelengkapanSoalSemua.sudahAda?.length || 0) + (statusKelengkapanSoalSemua.belumAda?.length || 0)}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setActiveMainTab('kisi_kisi')}
            className={`flex-1 min-w-[130px] flex items-center justify-center gap-2 py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${activeMainTab === 'kisi_kisi'
              ? 'bg-[#1E257F] text-white shadow-xs'
              : 'text-slate-600 hover:bg-slate-50'
              }`}
          >
            <ClipboardList size={14} />
            <span>Kisi-Kisi</span>
            <span
              className={`text-[11px] px-2 py-0.5 rounded-full ${activeMainTab === 'kisi_kisi'
                ? 'bg-white/20 text-white'
                : kisiKisiTabData.totalCount > 0 && kisiKisiTabData.terbitCount === kisiKisiTabData.totalCount
                  ? 'bg-emerald-100 text-emerald-700'
                  : 'bg-amber-100 text-amber-800'
                }`}
            >
              {kisiKisiTabData.terbitCount}/{kisiKisiTabData.totalCount}
            </span>
          </button>
        </div>

        {activeMainTab === 'jadwal' && (
          <div className="p-3 bg-slate-50/60 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 lg:pb-0">
              {['Semua', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'].map((hari) => {
                const count = hari === 'Semua'
                  ? accessibleJadwal.length
                  : accessibleJadwal.filter(j => (String(j?.hari || calculateHari(j?.tanggal_ujian) || '')).toLowerCase() === hari.toLowerCase()).length;

                const isActive = filterHari === hari;
                const isHariIni = todayName.toLowerCase() === hari.toLowerCase();

                return (
                  <button
                    key={hari}
                    type="button"
                    onClick={() => handleSelectHari(hari)}
                    className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap cursor-pointer ${isActive
                      ? 'bg-[#1E257F] text-white shadow-xs'
                      : 'bg-white border border-gray-200 hover:bg-slate-50 text-slate-700'
                      }`}
                  >
                    <span>{hari === 'Semua' ? 'Semua Hari' : hari}</span>
                    {isHariIni && (
                      <span
                        className={`text-[10px] font-black px-1.5 py-0.5 rounded-full uppercase ${isActive
                          ? 'bg-[#85c226] text-gray-950'
                          : 'bg-emerald-100 text-emerald-800'
                          }`}
                      >
                        Hari Ini
                      </span>
                    )}
                    <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                      }`}>
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative flex items-center w-full lg:w-72 shrink-0">
              <Search size={15} className="absolute left-3 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchQuery}
                onFocus={handleSearchFocus}
                onBlur={handleSearchBlur}
                onChange={(e) => handleSearchChange(e.target.value)}
                placeholder="Cari sesi atau mapel..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-white border border-gray-200 rounded-xl outline-none focus:border-[#1E257F] focus:ring-2 focus:ring-[#1E257F]/15 transition"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={handleClearSearch}
                  className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition cursor-pointer"
                  title="Hapus pencarian"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Konten Jadwal per Hari */}
      {activeMainTab === 'jadwal' && (
        <>
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-44 rounded-2xl bg-slate-200/70 animate-pulse" />
              ))}
            </div>
          ) : Object.keys(groupedByDate).length === 0 ? (
            <div className="bg-white rounded-2xl p-12 text-center border border-dashed border-gray-200">
              <Calendar className="w-12 h-12 text-gray-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-gray-700">Belum Ada Jadwal Ujian</h3>
              <p className="text-xs text-gray-400 mt-1 max-w-sm mx-auto">
                {isOPSOrPanitia
                  ? 'Silakan klik tombol Tambah Jadwal di atas untuk memasukkan jadwal ujian baru.'
                  : `Tidak ada jadwal ujian untuk mata pelajaran yang ${getSapaanPegawai()} ampu pada filter ini.`}
              </p>
            </div>
          ) : (
            Object.entries(groupedByDate).map(([hariTanggal, items]) => (
              <div key={hariTanggal} className="space-y-3">
                {/* Header Grup Hari */}
                <div className="flex items-center gap-2 px-1">
                  <span className="w-2.5 h-2.5 rounded-full bg-secondary" />
                  <h2 className="text-sm font-black text-gray-800 tracking-wide uppercase">
                    {hariTanggal}
                  </h2>
                  <span className="text-xs text-gray-400 font-semibold">({items.length} Sesi Ujian)</span>
                </div>

                {/* Render Kartu */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {items.map((j) => {
                    const isDiampu = isMapelDiampuOlehSaya(j.mapel_id, j.guru_id);
                    const isDiawasi =
                      Number(j.pengawas_guru_id) === Number(currentUser?.id) ||
                      (jadwalPengawasRuangMap[j.id] || []).some((rp) => Number(rp.guru_id) === Number(currentUser?.id));
                    const dynamicStatus = getDynamicJadwalStatus(j);
                    const { bukaRemedial, bukaSusulan } = resolveJadwalRemedialSusulanFlags(j);
                    const canToggleRemedialSusulan = isOPSOrPanitia || isDiampu;
                    const mapelTitle = j.data_mapel?.nama_mapel || j.nama_ujian || '-';
                    const jDateObj = j.tanggal_ujian ? new Date(j.tanggal_ujian) : new Date();
                    const safeCardDate = Number.isNaN(jDateObj.getTime()) ? new Date() : jDateObj;
                    const cardYear = safeCardDate.getFullYear();
                    const cardIsGanjil = safeCardDate.getMonth() >= 6;
                    const cardTahun = cardIsGanjil ? `${cardYear}/${cardYear + 1}` : `${cardYear - 1}/${cardYear}`;
                    const cardSem = cardIsGanjil ? 'ganjil' : 'genap';
                    const mapelBanks = (bankSoalList || [])
                      .filter((b) =>
                        Number(b.mapel_id) === Number(j.mapel_id) &&
                        (!b.jenis_ujian || !j.jenis_ujian || String(b.jenis_ujian).toUpperCase() === String(j.jenis_ujian).toUpperCase()) &&
                        (!b.tahun_pelajaran || String(b.tahun_pelajaran).trim() === cardTahun) &&
                        (!b.semester || String(b.semester).trim().toLowerCase() === cardSem)
                      )
                      .sort((a, b) => Number(a.tingkat_kelas || 0) - Number(b.tingkat_kelas || 0));
                    const totalSoalAll = mapelBanks.reduce((sum, b) => sum + (Number(b.total_soal) || 0), 0);
                    const soalSummaryText =
                      mapelBanks.length > 0
                        ? `${mapelBanks.map((b) => `Kls ${b.tingkat_kelas} (${b.total_soal || 0})`).join(' • ')} • Total ${totalSoalAll} butir`
                        : j.cbt_bank_soal?.judul
                          ? `${j.cbt_bank_soal.judul} (${j.cbt_bank_soal.total_soal || 0} butir)`
                          : 'Belum ada paket soal';

                    return (
                      <div
                        key={j.id}
                        className="bg-white rounded-2xl border border-gray-100 shadow-sm hover:shadow-md transition p-4 flex flex-col justify-between space-y-2.5"
                      >
                        <div>
                          {/* Baris Atas (Disamakan dengan Mobile-App): [PSAS/CBT] — [Nama Mapel di tengah, marquee jika panjang] — [Status Dinamis] */}
                          <div className="flex items-center justify-between gap-2 mb-2">
                            <span className="shrink-0 px-2.5 py-0.5 bg-indigo-50 text-primary text-[11px] font-black rounded-lg uppercase">
                              {j.jenis_ujian || 'CBT'}
                            </span>

                            <div className="flex-1 min-w-0 px-1">
                              <MarqueeText
                                text={mapelTitle}
                                align="center"
                                className="text-sm font-black text-gray-900"
                              />
                            </div>

                            <span
                              className={`shrink-0 px-2 py-0.5 text-[10px] font-extrabold rounded-lg uppercase ${dynamicStatus === 'berlangsung'
                                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200 animate-pulse'
                                : dynamicStatus === 'selesai'
                                  ? 'bg-slate-100 text-slate-600'
                                  : 'bg-blue-50 text-blue-700'
                                }`}
                            >
                              ● {dynamicStatus.toUpperCase()}
                            </span>
                          </div>

                          {/* Kotak Tanggal & Waktu Ringkas (Sama dengan Mobile-App) */}
                          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-slate-50 border border-slate-100 rounded-xl text-[11px] font-semibold text-slate-700">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <Calendar size={13} className="text-primary shrink-0" />
                              <span className="truncate">{formatDateIndo(j.tanggal_ujian)}</span>
                            </div>
                            <div className="h-3.5 w-px bg-slate-200 shrink-0" />
                            <div className="flex items-center gap-1.5 shrink-0">
                              <Clock size={13} className="text-sky-600 shrink-0" />
                              <span>
                                {j.jam_mulai?.slice(0, 5)} - {j.jam_selesai?.slice(0, 5)} ({j.durasi_menit}m)
                              </span>
                            </div>
                          </div>

                          {/* Penanda Aktif Remedial / Susulan (terlihat semua guru) */}
                          {(bukaRemedial || bukaSusulan) && (
                            <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                              {bukaRemedial && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FEF9C3] text-[#713F12] border border-[#EBD66C] text-[10px] font-extrabold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-amber-600 animate-pulse" />
                                  REMEDIAL AKTIF
                                </span>
                              )}
                              {bukaSusulan && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#FDECEC] text-[#7F1D1D] border border-[#F5B7B1] text-[10px] font-extrabold">
                                  <span className="w-1.5 h-1.5 rounded-full bg-rose-600 animate-pulse" />
                                  SUSULAN AKTIF
                                </span>
                              )}
                            </div>
                          )}

                          {/* Daftar Guru Pengampu per Kelas (Expand/Collapse — diambil dari database Jadwal Mengajar) */}
                          {(() => {
                            const pengampuRows = mapelPengampuPerKelasMap[String(j.mapel_id)] || [];
                            const isPengampuOpen = Boolean(expandedPengampuMap[String(j.id)]);
                            return (
                              <div className="mt-2 bg-indigo-50/60 border border-indigo-200/80 rounded-xl overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => togglePengampuCard(j.id)}
                                  className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-indigo-100/50 transition cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-900 min-w-0">
                                    <Users size={13} className="text-indigo-600 shrink-0" />
                                    <span>Guru Pengampu</span>
                                    <span className="px-1.5 py-0.5 rounded-md bg-indigo-100 text-indigo-700 text-[10px] font-extrabold">
                                      {pengampuRows.length > 0 ? `${pengampuRows.length} Kelas` : 'Belum diatur'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 text-[10px] font-bold text-indigo-600 shrink-0">
                                    <span>{isPengampuOpen ? 'Tutup' : 'Lihat'}</span>
                                    <ChevronDown
                                      size={14}
                                      className={`transition-transform duration-200 ${isPengampuOpen ? 'rotate-180' : ''}`}
                                    />
                                  </div>
                                </button>
                                {isPengampuOpen && (
                                  <div className="px-2.5 pb-2 pt-1 border-t border-indigo-200/60 space-y-0.5 pl-3.5">
                                    {pengampuRows.length > 0 ? (
                                      pengampuRows.map((pg) => (
                                        <div key={pg.kelas_id} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                                          <span className="text-indigo-600 font-bold leading-none select-none">•</span>
                                          <div className="flex-1 min-w-0">
                                            <span className="font-bold text-slate-800">{pg.nama_kelas}: </span>
                                            <span className="text-slate-600">{pg.guru_nama}</span>
                                          </div>
                                        </div>
                                      ))
                                    ) : (
                                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                        <span className="text-indigo-600 font-bold leading-none select-none">•</span>
                                        <span>{j.guru_pengampu?.nama || j.guru_pengampu?.nama_guru || 'Belum ada di jadwal mengajar'}</span>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}

                          {/* Daftar Pengawas Ruang (Expand/Collapse — Bentuk Poin-poin) */}
                          {(() => {
                            const rProctors = jadwalPengawasRuangMap[j.id] || [];
                            const isPengawasOpen = Boolean(expandedPengawasMap[String(j.id)]);
                            return (
                              <div className="mt-1.5 bg-slate-50/80 border border-slate-200/80 rounded-xl overflow-hidden">
                                <button
                                  type="button"
                                  onClick={() => togglePengawasCard(j.id)}
                                  className="w-full px-2.5 py-1.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/80 transition cursor-pointer"
                                >
                                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-teal-800 min-w-0">
                                    <UserCheck size={13} className="text-teal-600 shrink-0" />
                                    <span>Pengawas Ruangan</span>
                                    <span className="px-1.5 py-0.5 rounded-md bg-teal-100/80 text-teal-800 text-[10px] font-extrabold">
                                      {rProctors.length > 0 ? `${rProctors.length} Ruang` : 'Belum diatur'}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-1 text-[10px] font-bold text-teal-700 shrink-0">
                                    <span>{isPengawasOpen ? 'Tutup' : 'Lihat'}</span>
                                    <ChevronDown
                                      size={14}
                                      className={`transition-transform duration-200 ${isPengawasOpen ? 'rotate-180' : ''}`}
                                    />
                                  </div>
                                </button>
                                {isPengawasOpen && (
                                  <div className="px-2.5 pb-2 pt-1 border-t border-slate-200/70 space-y-0.5 pl-3.5">
                                    {rProctors.length > 0 ? (
                                      rProctors.map((rp, idx) => (
                                        <div key={idx} className="flex items-start gap-1.5 text-[11px] text-slate-700">
                                          <span className="text-teal-600 font-bold leading-none select-none">•</span>
                                          <div className="flex-1 min-w-0">
                                            <span className="font-bold text-slate-800">{rp.nama_ruang}: </span>
                                            <span className="text-slate-600">{rp.guru_nama}</span>
                                          </div>
                                        </div>
                                      ))
                                    ) : (
                                      <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                                        <span className="text-teal-600 font-bold leading-none select-none">•</span>
                                        <span>{j.pengawas?.nama || j.pengawas?.nama_guru || 'Belum diatur'}</span>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>

                        {/* HAK AKSES PER ROLE PADA TOMBOL CARD JADWAL */}
                        <div className="pt-2 border-t border-gray-100 space-y-1.5">
                          {/* Skenario 1: OPS / Waka Kurikulum / Panitia -> 2 Tombol 2 Tombol */}
                          {isOPSOrPanitia ? (
                            <div className="space-y-1.5">
                              {/* Baris 1: Soal Ujian (Kiri) & Daftar Nilai (Kanan) */}
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  onClick={() => handleOpenKelasModal(j, 'soal')}
                                  className="py-1.5 px-2 bg-purple-600 hover:bg-purple-700 text-white font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Soal Ujian"
                                >
                                  <BookOpen size={13} />
                                  <span>Soal Ujian</span>
                                </button>

                                <button
                                  onClick={() => handleOpenKelasModal(j, 'nilai')}
                                  className="py-1.5 px-2 bg-primary hover:bg-blue-900 text-white font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Daftar Nilai"
                                >
                                  <Award size={13} />
                                  <span>Daftar Nilai</span>
                                </button>
                              </div>

                              {/* Baris 2: Pengawas (Kiri) & Awasi Ujian (Kanan) */}
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  onClick={() => handleOpenPengawasRuangModal(j)}
                                  className="py-1.5 px-2 bg-teal-600 hover:bg-teal-700 text-white font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Atur Pengawas Setiap Ruangan"
                                >
                                  <UserCheck size={13} />
                                  <span>Pengawas</span>
                                </button>

                                <button
                                  onClick={() => handleOpenAwasiModal(j)}
                                  className="py-1.5 px-2 bg-red-600 hover:bg-red-700 text-white font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Awasi Ujian"
                                >
                                  <Video size={13} />
                                  <span>Awasi Ujian</span>
                                </button>
                              </div>
                            </div>
                          ) : isDiampu ? (
                            /* Skenario 2: Guru Mapel Diampu -> Soal Ujian, Daftar Nilai & Awasi Ujian */
                            <div className="space-y-1.5">
                              <div className="grid grid-cols-2 gap-1.5">
                                <button
                                  onClick={() => handleOpenKelasModal(j, 'soal')}
                                  className="py-1.5 px-2 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Soal Ujian"
                                >
                                  <BookOpen size={14} />
                                  <span>Soal Ujian</span>
                                </button>

                                <button
                                  onClick={() => handleOpenKelasModal(j, 'nilai')}
                                  className="py-1.5 px-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                  title="Daftar Nilai"
                                >
                                  <Award size={14} />
                                  <span>Daftar Nilai</span>
                                </button>
                              </div>

                              <button
                                onClick={() => handleOpenAwasiModal(j)}
                                className="w-full py-1.5 px-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                title="Awasi Ujian"
                              >
                                <Video size={14} />
                                <span>Awasi Ujian</span>
                              </button>
                            </div>
                          ) : isDiawasi ? (
                            /* Skenario 3: Guru Pengawas -> Nilai & Awasi */
                            <div className="grid grid-cols-2 gap-1.5">
                              <button
                                onClick={() => handleOpenKelasModal(j, 'nilai')}
                                className="py-1.5 px-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                title="Daftar Nilai"
                              >
                                <Award size={14} />
                                <span>Daftar Nilai</span>
                              </button>

                              <button
                                onClick={() => handleOpenAwasiModal(j)}
                                className="py-1.5 px-2 bg-red-600 hover:bg-red-700 text-white font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer"
                                title="Awasi Ujian"
                              >
                                <Video size={14} />
                                <span>Awasi Ujian</span>
                              </button>
                            </div>
                          ) : (
                            /* Guru Umum / Pengunjung Jadwal */
                            <div className="text-center py-0.5 text-[11px] text-gray-400 font-medium">
                              Readonly Jadwal Ujian
                            </div>
                          )}

                          {/* Baris Toggle Remedial & Susulan (Panitia/OPS/Kurikulum & Guru Mapel Pengampu) */}
                          {canToggleRemedialSusulan && (
                            <div className="grid grid-cols-2 gap-1.5 pt-1">
                              <button
                                type="button"
                                disabled={togglingModeKey === `${j.id}:remedial`}
                                onClick={() => handleToggleRemedialSusulan(j, 'remedial')}
                                className={`py-1.5 px-2 font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-60 ${bukaRemedial
                                  ? 'bg-amber-500 hover:bg-amber-600 text-white border-amber-600 shadow-sm'
                                  : 'bg-[#FEF9C3]/70 hover:bg-[#FEF9C3] text-[#713F12] border-[#EBD66C]'
                                  }`}
                                title={
                                  bukaRemedial
                                    ? 'Klik untuk menutup akses Remedial siswa pada mapel ini'
                                    : 'Klik untuk membuka akses Remedial bagi siswa dengan nilai < KKM'
                                }
                              >
                                <RotateCcw size={12} />
                                <span>{bukaRemedial ? 'Remedial • ON' : 'Remedial'}</span>
                              </button>

                              <button
                                type="button"
                                disabled={togglingModeKey === `${j.id}:susulan`}
                                onClick={() => handleToggleRemedialSusulan(j, 'susulan')}
                                className={`py-1.5 px-2 font-bold text-[11px] rounded-xl flex items-center justify-center gap-1.5 border transition cursor-pointer disabled:opacity-60 ${bukaSusulan
                                  ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-sm'
                                  : 'bg-[#FDECEC]/80 hover:bg-[#FDECEC] text-[#7F1D1D] border-[#F5B7B1]'
                                  }`}
                                title={
                                  bukaSusulan
                                    ? 'Klik untuk menutup akses Susulan siswa pada mapel ini'
                                    : 'Klik untuk membuka akses Susulan bagi siswa yang belum ujian'
                                }
                              >
                                <Clock size={12} />
                                <span>{bukaSusulan ? 'Susulan • ON' : 'Susulan'}</span>
                              </button>
                            </div>
                          )}

                          {/* Baris Paling Bawah: Keterangan Jumlah Soal (Kiri, marquee jika panjang) sejajar dengan Edit & Hapus (Kanan) */}
                          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-gray-100">
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              <BookOpen size={12} className="text-purple-600 shrink-0" />
                              <div className="flex-1 min-w-0">
                                <MarqueeText
                                  text={soalSummaryText}
                                  className={`text-[11px] font-semibold ${mapelBanks.length > 0 || j.cbt_bank_soal?.judul
                                    ? 'text-slate-600'
                                    : 'text-rose-500'
                                    }`}
                                />
                              </div>
                            </div>

                            {isOPSOrPanitia && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  onClick={() => {
                                    setFormData({
                                      id: j.id,
                                      nama_ujian: j.nama_ujian,
                                      jenis_ujian: j.jenis_ujian,
                                      tanggal_ujian: j.tanggal_ujian,
                                      hari: j.hari,
                                      jam_mulai: j.jam_mulai?.slice(0, 5),
                                      jam_selesai: j.jam_selesai?.slice(0, 5),
                                      durasi_menit: j.durasi_menit,
                                      kelas_id: j.kelas_id || '',
                                      mapel_id: j.mapel_id || '',
                                      guru_id: j.guru_id || '',
                                      ruang_id: j.ruang_id || '',
                                      pengawas_guru_id: j.pengawas_guru_id || '',
                                      bank_soal_id: j.bank_soal_id || '',
                                      status: j.status,
                                      acak_soal: j.acak_soal,
                                      acak_opsi: j.acak_opsi,
                                      wajib_dijawab: j.wajib_dijawab ?? null,
                                      mode_berkelanjutan: j.mode_berkelanjutan ?? null,
                                      skema_konversi: j.skema_konversi || null,
                                      menit_tombol_selesai_aktif: j.menit_tombol_selesai_aktif,
                                    });
                                    setIsModalOpen(true);
                                  }}
                                  className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-blue-50 rounded-lg transition cursor-pointer"
                                >
                                  <Edit3 size={12} /> Edit
                                </button>

                                <button
                                  onClick={() => handleDeleteJadwal(j.id)}
                                  className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                                >
                                  <Trash2 size={12} /> Hapus
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))
          )}
        </>
      )}

      {/* Tab 2: Widget Pemantauan Kelengkapan Soal (Hanya tampil saat Tab Status Kelengkapan Soal aktif) */}
      {activeMainTab === 'kelengkapan' && statusKelengkapanSoalSemua && (
        <div className="bg-white rounded-3xl p-6 border border-indigo-100 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shadow-xs">
                <FileCheck size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-black text-gray-900">
                    Status Kelengkapan Soal Mata Pelajaran Ujian
                  </h3>
                  <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-200">
                    {statusKelengkapanSoalSemua.totalMapel} Mapel Terjadwal
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Monitoring kesiapan paket soal per tingkat kelas untuk mata pelajaran yang diujikan
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs font-bold">
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center gap-1.5 shadow-2xs">
                <CheckCircle2 size={14} className="text-emerald-600" />
                <span>{filteredStatusSudahAda.length} Sudah Ada Soal</span>
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center gap-1.5 shadow-2xs">
                <AlertCircle size={14} className="text-rose-600" />
                <span>{filteredStatusBelumAda.length} Belum Ada Soal</span>
              </span>
            </div>
          </div>

          {/* Pencarian Status Kelengkapan Soal (Tanpa Filter Dropdown) */}
          <div className="bg-slate-50/90 p-3 rounded-2xl border border-slate-200/80">
            <div className="relative flex items-center">
              <Search size={15} className="absolute left-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchStatusSoal}
                onChange={(e) => setSearchStatusSoal(e.target.value)}
                placeholder="Cari mata pelajaran, tingkat kelas, atau nama guru pengampu..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
              {searchStatusSoal && (
                <button
                  type="button"
                  onClick={() => setSearchStatusSoal('')}
                  className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-full hover:bg-slate-100 transition"
                  title="Hapus pencarian"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {/* Kolom 1: Sudah Ada Soal */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-emerald-800 bg-emerald-50/80 px-3.5 py-2 rounded-xl border border-emerald-100">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 size={14} className="text-emerald-600" />
                  <span>Mata Pelajaran & Kelas Siap ({filteredStatusSudahAda.length})</span>
                </span>
                <span className="text-[11px] font-semibold text-emerald-700 bg-white px-2 py-0.5 rounded-lg border border-emerald-200">
                  Siap Diujikan
                </span>
              </div>

              {filteredStatusSudahAda.length === 0 ? (
                <div className="text-center py-8 border border-dashed border-gray-200 rounded-2xl text-xs text-gray-400">
                  {searchStatusSoal
                    ? 'Tidak ada paket soal siap yang cocok dengan kata kunci pencarian.'
                    : 'Belum ada paket soal yang selesai dibuat.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {filteredStatusSudahAda.map((item, idx) => (
                    <div
                      key={`sudah-${idx}`}
                      className="p-3 bg-white hover:bg-emerald-50/30 rounded-2xl border border-emerald-100/90 shadow-2xs flex items-center justify-between gap-3 transition"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-emerald-100 text-emerald-800">
                            Kelas {item.tingkat}
                          </span>
                          <span className="text-xs font-bold text-gray-800">{item.mapelNama}</span>
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-semibold text-gray-700">{item.bankJudul || 'Paket CBT'}</span>
                          {item.guruPengampuNama && (
                            <span className="text-amber-700 font-medium">
                              • Guru: {item.guruPengampuNama}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0 flex items-center gap-2">
                        <span className="px-2.5 py-1 rounded-xl text-xs font-extrabold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          {item.totalSoal} Soal
                        </span>
                        <button
                          type="button"
                          onClick={() => navigate(`/cbt/bank-soal?bankId=${item.bankId || ''}&mapelId=${item.mapelId}&tingkat=${item.tingkat}&jadwalId=${item.jadwalId}&jenisUjian=${encodeURIComponent(item.jenisUjian || 'PSTS')}`)}
                          className="p-1.5 text-gray-400 hover:text-emerald-700 hover:bg-emerald-50 rounded-lg transition cursor-pointer"
                          title="Lihat Paket Soal"
                        >
                          <BookOpen size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Kolom 2: Belum Ada Soal */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-rose-800 bg-rose-50/80 px-3.5 py-2 rounded-xl border border-rose-100">
                <span className="flex items-center gap-1.5">
                  <AlertCircle size={14} className="text-rose-600" />
                  <span>Belum Ada Soal ({filteredStatusBelumAda.length})</span>
                </span>
                <span className="text-[11px] font-semibold text-rose-700 bg-white px-2 py-0.5 rounded-lg border border-rose-200">
                  Perlu Dibuat
                </span>
              </div>

              {filteredStatusBelumAda.length === 0 ? (
                <div className="text-center py-8 border border-dashed border-emerald-200 rounded-2xl text-xs text-emerald-700 font-semibold bg-emerald-50/30">
                  {searchStatusSoal
                    ? 'Tidak ada mata pelajaran belum ada soal yang cocok dengan kata kunci pencarian.'
                    : '🎉 Luar biasa! Seluruh mata pelajaran dan kelas telah memiliki butir soal lengkap.'}
                </div>
              ) : (
                <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                  {filteredStatusBelumAda.map((item, idx) => (
                    <div
                      key={`belum-${idx}`}
                      className="p-3 bg-white hover:bg-rose-50/30 rounded-2xl border border-rose-200/80 shadow-2xs flex items-center justify-between gap-3 transition"
                    >
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-rose-100 text-rose-800">
                            Kelas {item.tingkat}
                          </span>
                          <span className="text-xs font-bold text-gray-800">{item.mapelNama}</span>
                        </div>
                        <div className="text-[11px] text-rose-600 font-medium mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{item.bankJudul ? `Paket ada (${item.totalSoal} butir soal)` : 'Paket soal belum dibuat'}</span>
                          {item.guruPengampuNama && (
                            <span className="text-amber-700 font-semibold">
                              • Guru: {item.guruPengampuNama}
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate(`/cbt/bank-soal?bankId=${item.bankId || ''}&mapelId=${item.mapelId}&tingkat=${item.tingkat}&jadwalId=${item.jadwalId}&jenisUjian=${encodeURIComponent(item.jenisUjian || 'PSTS')}`)}
                          className="px-3 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold transition flex items-center gap-1 shadow-xs cursor-pointer"
                        >
                          <Plus size={12} />
                          <span>Buat Soal</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Tab 3: Pengelolaan & Pemantauan Kisi-Kisi Ujian Siswa */}
      {activeMainTab === 'kisi_kisi' && (
        <div className="bg-white rounded-3xl p-6 border border-indigo-100 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-gray-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-[#ECEEFF] text-[#1E257F] flex items-center justify-center shadow-sm shrink-0">
                <ClipboardList size={22} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-base font-black text-gray-900">
                    Kisi-Kisi Ujian CBT untuk Siswa
                  </h3>
                  <span className="text-[11px] font-extrabold uppercase px-2.5 py-0.5 rounded-full bg-indigo-50 text-[#1E257F] border border-indigo-200">
                    {kisiKisiTabData.totalCount} Paket Siap Soal
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-0.5">
                  Susun kisi-kisi otomatis dari soal dengan AI, tinjau/edit manual, lalu terbitkan ke HP & Portal Web siswa (aman anti-bocor soal).
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
              <span className="px-3 py-1.5 rounded-xl bg-emerald-50 text-emerald-700 border border-emerald-200">
                ✓ {kisiKisiTabData.terbitCount} Terbit
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200">
                {kisiKisiTabData.draftCount} Draf
              </span>
              <span className="px-3 py-1.5 rounded-xl bg-gray-100 text-gray-600 border border-gray-200">
                {kisiKisiTabData.belumCount} Belum Dibuat
              </span>
            </div>
          </div>

          {/* Filter Status & Pencarian */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 bg-slate-50/90 p-3 rounded-2xl border border-slate-200/80">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { key: 'semua', label: `Semua (${kisiKisiTabData.totalCount})` },
                { key: 'published', label: `Terbit (${kisiKisiTabData.terbitCount})` },
                { key: 'draft', label: `Draf (${kisiKisiTabData.draftCount})` },
                { key: 'belum', label: `Belum Dibuat (${kisiKisiTabData.belumCount})` },
              ].map((st) => (
                <button
                  key={st.key}
                  type="button"
                  onClick={() => setFilterKisiStatus(st.key)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer ${filterKisiStatus === st.key
                    ? 'bg-[#1E257F] text-white shadow-sm'
                    : 'bg-white text-gray-600 border border-gray-200 hover:bg-gray-100'
                    }`}
                >
                  {st.label}
                </button>
              ))}
            </div>

            <div className="relative flex items-center sm:w-72">
              <Search size={15} className="absolute left-3.5 text-slate-400 pointer-events-none" />
              <input
                type="text"
                value={searchKisiKisi}
                onChange={(e) => setSearchKisiKisi(e.target.value)}
                placeholder="Cari mapel, kelas, atau guru..."
                className="w-full pl-9 pr-8 py-2 text-xs font-medium bg-white border border-slate-200 rounded-xl outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 transition"
              />
              {searchKisiKisi && (
                <button
                  type="button"
                  onClick={() => setSearchKisiKisi('')}
                  className="absolute right-2.5 p-1 text-slate-400 hover:text-slate-600 rounded-full"
                >
                  <X size={13} />
                </button>
              )}
            </div>
          </div>

          {filteredKisiKisiList.length === 0 ? (
            <div className="py-12 text-center rounded-2xl border border-dashed border-gray-200 bg-gray-50/50 space-y-1.5">
              <p className="text-sm font-bold text-gray-600">
                {kisiKisiTabData.totalCount === 0
                  ? 'Belum ada paket soal yang terisi butir soal.'
                  : 'Tidak ada kisi-kisi yang cocok dengan filter.'}
              </p>
              <p className="text-xs text-gray-400">
                Buat butir soal terlebih dahulu di menu Paket Soal CBT, lalu susun kisi-kisinya di tab ini.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredKisiKisiList.map((item) => (
                <div
                  key={item.bankId}
                  className="p-4 rounded-2xl bg-white border border-gray-200 hover:border-indigo-300 shadow-sm flex flex-col justify-between gap-3 transition"
                >
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-black bg-[#ECEEFF] text-[#1E257F]">
                          Kelas {item.tingkat}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                          {item.jenisUjian}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-gray-100 text-gray-700">
                          {item.totalSoal} Soal
                        </span>
                      </div>

                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold ${item.kisiStatus === 'published'
                          ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                          : item.kisiStatus === 'draft'
                            ? 'bg-amber-100 text-amber-800 border border-amber-200'
                            : 'bg-gray-100 text-gray-500 border border-gray-200'
                          }`}
                      >
                        {item.kisiStatus === 'published'
                          ? '✓ Terbit ke Siswa'
                          : item.kisiStatus === 'draft'
                            ? 'Draf (Belum Tayang)'
                            : 'Belum Ada Kisi-Kisi'}
                      </span>
                    </div>

                    <h4 className="text-sm font-extrabold text-gray-900">
                      {item.mapelNama}
                    </h4>
                    <p className="text-xs text-gray-500">
                      {item.bank?.judul || item.bank?.kode_bank}
                      {item.guruPengampuNama ? ` • Guru: ${item.guruPengampuNama}` : ''}
                    </p>

                    {item.kisiKisi && (
                      <p className="text-[11px] text-gray-600 line-clamp-2 bg-gray-50 px-2.5 py-1.5 rounded-lg border border-gray-100">
                        {item.kisiKisi.items?.length || 0} pokok bahasan
                        {item.kisiKisi.ringkasan ? ` — ${item.kisiKisi.ringkasan}` : ''}
                      </p>
                    )}

                    {item.isOutdated && (
                      <p className="text-[11px] font-semibold text-amber-700 flex items-center gap-1">
                        <AlertTriangle size={12} /> Jumlah soal berubah sejak kisi-kisi terakhir disusun.
                      </p>
                    )}
                  </div>

                  <div className="pt-2 border-t border-gray-100 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedBankForKisi(item.bank);
                        setIsKisiModalOpen(true);
                      }}
                      className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold transition shadow-sm cursor-pointer ${item.kisiStatus === 'belum'
                        ? 'bg-gradient-to-r from-violet-600 to-indigo-600 hover:from-violet-700 hover:to-indigo-700 text-white'
                        : 'bg-[#1E257F] hover:bg-blue-900 text-white'
                        }`}
                    >
                      {item.kisiStatus === 'belum' ? <Sparkles size={14} /> : <ClipboardList size={14} />}
                      <span>
                        {item.kisiStatus === 'belum'
                          ? 'Susun Kisi-Kisi AI'
                          : 'Kelola / Edit Kisi-Kisi'}
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        navigate(
                          `/cbt/bank-soal?bankId=${item.bankId}&mapelId=${item.mapelId || ''}&tingkat=${item.tingkat}&jadwalId=${item.jadwalId || ''}&jenisUjian=${encodeURIComponent(item.jenisUjian || 'PSTS')}`
                        )
                      }
                      className="p-2 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-600 transition cursor-pointer"
                      title="Buka Paket & Butir Soal"
                    >
                      <BookOpen size={15} />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Modal Editor & Generator Kisi-Kisi */}
      <CbtKisiKisiModal
        isOpen={isKisiModalOpen}
        onClose={() => setIsKisiModalOpen(false)}
        bank={selectedBankForKisi}
        canEdit={true}
        onSaved={(updatedBank) => {
          setBankSoalList((prev) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
          setSelectedBankForKisi((prev) => (prev ? { ...prev, ...updatedBank } : prev));
        }}
      />

      {/* Modal Pengaturan Ujian CBT */}
      <CbtPengaturanUjianModal
        isOpen={isPengaturanModalOpen}
        onClose={() => setIsPengaturanModalOpen(false)}
        onSaved={() => fetchInitialData()}
      />

      {/* Pop-up Form Tambah / Edit Jadwal Ujian (OPS/Panitia) */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white rounded-2xl p-6 w-full max-w-2xl shadow-2xl my-8 animate-in fade-in zoom-in-95">
            <h3 className="text-lg font-bold text-primary mb-4 flex items-center gap-2">
              <Calendar size={20} />
              <span>{formData.id ? 'Edit Jadwal Ujian CBT' : 'Buat Jadwal Ujian CBT Baru'}</span>
            </h3>

            <form onSubmit={handleSaveJadwal} className="space-y-4 max-h-[75vh] overflow-y-auto pr-1">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Nama Sesi Ujian *</label>
                <input
                  type="text"
                  placeholder="Misal: PSTS Ganjil - Bahasa Indonesia Kelas 7"
                  value={formData.nama_ujian}
                  onChange={(e) => setFormData({ ...formData, nama_ujian: e.target.value })}
                  className="w-full text-xs font-semibold border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                  required
                />
              </div>

              {/* Mata Pelajaran */}
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Mata Pelajaran *</label>
                <select
                  value={formData.mapel_id}
                  onChange={handleMapelChange}
                  className="w-full text-xs border rounded-xl p-2.5 bg-white outline-none focus:ring-2 focus:ring-primary"
                  required
                >
                  <option value="">-- Pilih Mapel --</option>
                  {mapelList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.nama_mapel}
                    </option>
                  ))}
                </select>
              </div>

              {/* Tanggal & Hari Otomatis */}
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Tanggal Ujian *</label>
                  <input
                    type="date"
                    value={formData.tanggal_ujian}
                    onChange={handleTanggalChange}
                    className="w-full text-xs border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">
                    Hari <span className="text-[10px] text-green-600 font-normal">(Otomatis)</span>
                  </label>
                  <input
                    type="text"
                    value={formData.hari}
                    readOnly
                    className="w-full text-xs border rounded-xl p-2.5 bg-gray-50 font-bold text-gray-700 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Durasi (Menit)</label>
                  <input
                    type="number"
                    min="10"
                    max="240"
                    value={formData.durasi_menit}
                    onChange={(e) => setFormData({ ...formData, durasi_menit: e.target.value })}
                    className="w-full text-xs border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
              </div>

              {/* Waktu Pelaksanaan */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Jam Mulai</label>
                  <input
                    type="time"
                    value={formData.jam_mulai}
                    onChange={(e) => setFormData({ ...formData, jam_mulai: e.target.value })}
                    className="w-full text-xs border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-gray-700 mb-1">Jam Selesai</label>
                  <input
                    type="time"
                    value={formData.jam_selesai}
                    onChange={(e) => setFormData({ ...formData, jam_selesai: e.target.value })}
                    className="w-full text-xs border rounded-xl p-2.5 outline-none focus:ring-2 focus:ring-primary"
                    required
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md transition"
                >
                  Simpan Jadwal Ujian
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Pilih Kelas sebelum Masuk ke Soal Ujian atau Daftar Nilai */}
      {isKelasModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl p-6 w-full max-w-md shadow-2xl animate-in zoom-in-95">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div className="flex items-center gap-2 text-primary font-bold">
                {targetKelasAction === 'nilai' ? <Award size={20} /> : <BookOpen size={20} />}
                <span>
                  {targetKelasAction === 'nilai' ? 'Pilih Kelas - Daftar Nilai' : 'Pilih Kelas - Paket Soal'}
                </span>
              </div>
              <button
                onClick={() => setIsKelasModalOpen(false)}
                className="p-1 text-gray-400 hover:text-gray-600 rounded-lg hover:bg-gray-100 transition"
              >
                <X size={18} />
              </button>
            </div>

            <div className="py-4 space-y-3">
              <div>
                <p className="text-xs text-gray-500 font-medium">Mata Pelajaran:</p>
                <p className="text-sm font-bold text-gray-800">
                  {selectedJadwalForSoal?.data_mapel?.nama_mapel || selectedJadwalForSoal?.nama_ujian || 'Mata Pelajaran'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1.5">
                  Pilih Kelas Siswa:
                </label>
                <select
                  value={selectedKelasId}
                  onChange={(e) => setSelectedKelasId(e.target.value)}
                  className="w-full text-xs font-semibold border rounded-xl p-3 bg-white outline-none focus:ring-2 focus:ring-primary shadow-sm"
                >
                  {availableKelasList.map((k) => (
                    <option key={k.id} value={k.id}>
                      Kelas {k.nama_kelas}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-[11px] text-gray-400">
                {targetKelasAction === 'nilai'
                  ? 'Memilih kelas akan menampilkan leger daftar nilai dan hasil ujian siswa untuk kelas tersebut.'
                  : `Memilih kelas akan mengarahkan ${getSapaanPegawai()} ke pengelolaan paket soal & butir soal untuk kelas tersebut.`}
              </p>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setIsKelasModalOpen(false)}
                className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl transition"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmKelasModal}
                className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5"
              >
                {targetKelasAction === 'nilai' ? <Award size={14} /> : <BookOpen size={14} />}
                <span>{targetKelasAction === 'nilai' ? 'Lihat Daftar Nilai' : 'Lanjut ke Soal'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal Pengaturan Ruang Peserta (Default, Acak, Custom) */}
      {isRuangPesertaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in">
          <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl animate-in zoom-in-95">
            {/* Header Modal */}
            <div className="flex items-center justify-between p-5 border-b border-gray-100">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-blue-50 text-blue-700 rounded-xl">
                  <Building size={22} />
                </div>
                <div>
                  <h3 className="text-base font-black text-gray-800">Pengaturan Ruang Peserta</h3>
                  <p className="text-xs text-gray-500 font-medium">
                    {applyToAllJadwal
                      ? `Semua Jadwal Ujian CBT (${jadwalList.length} Jadwal Terhubung)`
                      : (targetJadwalForRuang?.data_mapel?.nama_mapel || targetJadwalForRuang?.nama_ujian || 'Ujian CBT')}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsRuangPesertaModalOpen(false)}
                className="p-1.5 text-gray-400 hover:text-gray-600 rounded-xl hover:bg-gray-100 transition"
              >
                <X size={20} />
              </button>
            </div>

            {/* Body Modal */}
            <div className="p-5 overflow-y-auto flex-1 space-y-4">
              {loadingRuangPeserta ? (
                <div className="py-16 text-center text-gray-400 font-medium text-xs">
                  Memuat data siswa & ruangan...
                </div>
              ) : (
                <>
                  {/* Checklist Kelas Peserta Ujian */}
                  <div className="bg-indigo-50/70 border border-indigo-200 rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-xs font-extrabold text-[#1E257F]">
                          Kelas Peserta Ujian ({selectedExamKelasNames.length}/{availableExamKelasNames.length} Kelas • {eligibleSiswaPesertaList.length} Siswa)
                        </p>
                        <p className="text-[11px] text-gray-500">
                          Ceklis kelas yang mengikuti ujian. Kelas yang tidak diceklis tidak termasuk peserta ujian.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          handleToggleAllExamKelas(selectedExamKelasNames.length < availableExamKelasNames.length)
                        }
                        className="text-[11px] font-bold text-primary hover:underline shrink-0 cursor-pointer"
                      >
                        {selectedExamKelasNames.length < availableExamKelasNames.length ? 'Pilih Semua' : 'Kosongkan'}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {availableExamKelasNames.map((kName) => {
                        const checked = selectedExamKelasNames.includes(kName);
                        const kelasCount = siswaPesertaList.filter((s) => s.kelas === kName).length;
                        return (
                          <button
                            key={kName}
                            type="button"
                            onClick={() => handleToggleExamKelas(kName)}
                            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-bold border transition cursor-pointer ${checked
                              ? 'bg-[#1E257F] text-white border-[#1E257F] shadow-2xs'
                              : 'bg-white text-gray-500 border-gray-200 hover:border-gray-300'
                              }`}
                          >
                            <span
                              className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[10px] ${checked ? 'bg-white text-[#1E257F]' : 'border border-gray-300'
                                }`}
                            >
                              {checked && <Check size={10} strokeWidth={3} />}
                            </span>
                            <span>{kName}</span>
                            <span className={`text-[10px] ${checked ? 'text-indigo-200' : 'text-gray-400'}`}>
                              ({kelasCount})
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Mode Tabs */}
                  <div className="grid grid-cols-3 gap-2 bg-gray-100 p-1.5 rounded-xl text-xs font-bold">
                    <button
                      onClick={() => {
                        setModeRuang('default');
                        handleResetToDefault();
                      }}
                      className={`py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition ${modeRuang === 'default'
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-gray-600 hover:bg-white/60'
                        }`}
                    >
                      <span>Default (Kelas)</span>
                    </button>
                    <button
                      onClick={() => setModeRuang('acak')}
                      className={`py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition ${modeRuang === 'acak'
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-gray-600 hover:bg-white/60'
                        }`}
                    >
                      <Shuffle size={14} />
                      <span>Acak Ruangan</span>
                    </button>
                    <button
                      onClick={() => setModeRuang('custom')}
                      className={`py-2 px-3 rounded-lg flex items-center justify-center gap-1.5 transition ${modeRuang === 'custom'
                        ? 'bg-primary text-white shadow-sm'
                        : 'text-gray-600 hover:bg-white/60'
                        }`}
                    >
                      <Users size={14} />
                      <span>Custom</span>
                    </button>
                  </div>

                  {/* Mode 1: Default (Sesuai Kelas Masing-masing Siswa) */}
                  {modeRuang === 'default' && (
                    <div className="space-y-3">
                      <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-900">
                        <p className="font-bold">Mode Default (Sesuai Kelas Siswa)</p>
                        <p className="text-[11px] text-blue-700 mt-0.5">
                          Setiap siswa otomatis ditempatkan di ruang kelasnya masing-masing (bukan kantor).
                        </p>
                      </div>

                      <div className="space-y-2">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-bold text-gray-700">Ringkasan Penempatan Ruang Kelas :</p>
                          <button
                            type="button"
                            onClick={handleResetToDefault}
                            className="text-[11px] font-bold text-primary hover:underline flex items-center gap-1"
                          >
                            <RotateCcw size={12} /> Terapkan Ulang Ruang Kelas
                          </button>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {kelasList
                            .filter((k) => selectedExamKelasNames.includes(k.nama_kelas))
                            .map((k) => {
                              const count = eligibleSiswaPesertaList.filter(
                                (s) => (s.kelas || '').toLowerCase() === (k.nama_kelas || '').toLowerCase()
                              ).length;
                              const sampleSiswa = eligibleSiswaPesertaList.find(
                                (s) => (s.kelas || '').toLowerCase() === (k.nama_kelas || '').toLowerCase()
                              );
                              const rId = sampleSiswa
                                ? (alokasiRuangMap[String(sampleSiswa.id)] || getRuangDefaultForSiswa(sampleSiswa, kelasList, ruangList))
                                : getRuangDefaultForSiswa({ kelas: k.nama_kelas }, kelasList, ruangList);
                              const r = ruangList.find((ru) => String(ru.id) === String(rId));
                              return (
                                <div
                                  key={k.id}
                                  className="p-3 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between"
                                >
                                  <div>
                                    <p className="text-xs font-black text-gray-800">Kelas {k.nama_kelas}</p>
                                    <p className="text-[11px] text-gray-500">{count} Siswa Terdaftar</p>
                                  </div>
                                  <span className="px-2.5 py-1 bg-white border border-gray-200 text-primary font-bold text-xs rounded-lg flex items-center gap-1">
                                    <Building size={12} className="text-blue-600" />
                                    {r?.nama_ruang || 'Ruang Kelas'}
                                  </span>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mode 2: Acak Ruangan */}
                  {modeRuang === 'acak' && (
                    <div className="space-y-3">
                      <div className="p-3.5 bg-blue-50/70 border border-blue-100 rounded-xl text-xs text-blue-900">
                        <p className="font-bold">Mode Acak Ruangan (Distribusi Merata)</p>
                        <p className="text-[11px] text-blue-700 mt-0.5">
                          Pilih ruangan-ruangan yang aktif digunakan, lalu klik tombol "Acak Ruangan Sekarang".
                        </p>
                      </div>

                      <div>
                        <p className="text-xs font-bold text-gray-700 mb-2">Pilih Ruangan yang Aktif :</p>
                        <div className="flex flex-wrap gap-2">
                          {ruangList.map((r) => {
                            const isChecked = selectedActiveRuangIds.includes(String(r.id));
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => {
                                  if (isChecked) {
                                    setSelectedActiveRuangIds((prev) => prev.filter((id) => id !== String(r.id)));
                                  } else {
                                    setSelectedActiveRuangIds((prev) => [...prev, String(r.id)]);
                                  }
                                }}
                                className={`px-3 py-1.5 rounded-xl text-xs font-bold border flex items-center gap-1.5 transition ${isChecked
                                  ? 'bg-primary text-white border-primary shadow-sm'
                                  : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                                  }`}
                              >
                                <span className="w-3.5 h-3.5 rounded border flex items-center justify-center text-[10px]">
                                  {isChecked ? '✓' : ''}
                                </span>
                                <span>{r.nama_ruang}</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={handleAcakRuangan}
                          className="w-full py-2.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-xl shadow flex items-center justify-center gap-2 transition"
                        >
                          <Shuffle size={15} />
                          <span>Acak Ruangan Sekarang</span>
                        </button>
                      </div>

                      <div className="space-y-2 pt-2">
                        <p className="text-xs font-bold text-gray-700">Hasil Distribusi per Ruangan :</p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {ruangList
                            .filter((r) => selectedActiveRuangIds.includes(String(r.id)))
                            .map((r) => {
                              const count = Object.values(alokasiRuangMap).filter(
                                (rId) => String(rId) === String(r.id)
                              ).length;
                              return (
                                <div
                                  key={r.id}
                                  className="p-3 bg-emerald-50/60 border border-emerald-200 rounded-xl flex items-center justify-between"
                                >
                                  <div>
                                    <p className="text-xs font-black text-gray-800">{r.nama_ruang}</p>
                                    <p className="text-[11px] text-gray-500">Ruang Ujian CBT</p>
                                  </div>
                                  <span className="px-2.5 py-1 bg-emerald-600 text-white font-extrabold text-xs rounded-lg">
                                    {count} Siswa
                                  </span>
                                </div>
                              );
                            })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Mode 3: Custom (UI/UX & Logika Checklist Seperti Ruang Ngaji) */}
                  {modeRuang === 'custom' && (
                    <div className="space-y-4">
                      {/* Pilihan Ruangan Tujuan */}
                      <div className="space-y-1.5">
                        <label className="text-xs font-bold text-gray-700 flex items-center gap-1.5">
                          <Building size={14} className="text-primary" />
                          <span>Pilih Ruangan Tujuan Penempatan :</span>
                        </label>
                        <div className="flex flex-wrap gap-1.5">
                          {ruangList.map((r) => {
                            const isSelected = String(customTargetRuangId) === String(r.id);
                            const countInThisRoom = Object.values(alokasiRuangMap).filter(
                              (rId) => String(rId) === String(r.id)
                            ).length;
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => setCustomTargetRuangId(String(r.id))}
                                className={`px-3 py-2 rounded-xl text-xs font-bold border transition flex items-center gap-1.5 ${isSelected
                                  ? 'bg-primary text-white border-primary shadow-sm'
                                  : 'bg-white text-gray-700 border-gray-200 hover:bg-gray-50'
                                  }`}
                              >
                                <span>{r.nama_ruang}</span>
                                <span
                                  className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold ${isSelected ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                                    }`}
                                >
                                  {countInThisRoom}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Info Ruangan Aktif */}
                      <div className="p-3 bg-blue-50/70 border border-blue-100 rounded-xl flex items-center justify-between text-xs text-blue-900">
                        <div>
                          <p className="font-bold">
                            Ruangan Aktif: {ruangList.find((r) => String(r.id) === String(customTargetRuangId))?.nama_ruang || 'Pilih Ruangan'}
                          </p>
                          <p className="text-[11px] text-blue-700 mt-0.5">
                            Centang siswa di bawah untuk menempatkannya ke ruangan ini (cukup gunakan checklist).
                          </p>
                        </div>
                        <div className="bg-white px-3 py-1.5 rounded-lg border border-blue-200 text-primary font-black text-xs shadow-xs">
                          {Object.values(alokasiRuangMap).filter((rId) => String(rId) === String(customTargetRuangId)).length} Dicentang
                        </div>
                      </div>

                      {/* Filter & Search */}
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={14} />
                          <input
                            type="text"
                            placeholder="Cari nama, NISN, atau kelas..."
                            value={searchSiswaRuang}
                            onChange={(e) => setSearchSiswaRuang(e.target.value)}
                            className="w-full text-xs border border-gray-200 rounded-xl pl-8 pr-3 py-2.5 outline-none focus:ring-2 focus:ring-primary"
                          />
                        </div>
                        <select
                          value={filterKelasRuang}
                          onChange={(e) => setFilterKelasRuang(e.target.value)}
                          className="text-xs border border-gray-200 rounded-xl p-2.5 bg-white font-bold text-gray-700 outline-none focus:ring-2 focus:ring-primary"
                        >
                          <option value="Semua">Semua Kelas</option>
                          {kelasList.map((k) => (
                            <option key={k.id} value={k.nama_kelas}>
                              Kelas {k.nama_kelas}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* Tabel Siswa dengan Checklist */}
                      {(() => {
                        const filteredSiswa = eligibleSiswaPesertaList.filter((s) => {
                          const matchKls =
                            filterKelasRuang === 'Semua' ||
                            (s.kelas || '').toLowerCase() === filterKelasRuang.toLowerCase();
                          const matchQuery =
                            !searchSiswaRuang ||
                            (s.nama || '').toLowerCase().includes(searchSiswaRuang.toLowerCase()) ||
                            (s.nisn || '').includes(searchSiswaRuang) ||
                            (s.nipd || '').includes(searchSiswaRuang);
                          return matchKls && matchQuery;
                        });

                        const isAllFilteredChecked =
                          filteredSiswa.length > 0 &&
                          filteredSiswa.every((s) => String(alokasiRuangMap[String(s.id)]) === String(customTargetRuangId));

                        const handleToggleAll = (checked) => {
                          setAlokasiRuangMap((prev) => {
                            const next = { ...prev };
                            filteredSiswa.forEach((s) => {
                              if (checked) {
                                next[String(s.id)] = String(customTargetRuangId);
                              } else if (String(next[String(s.id)]) === String(customTargetRuangId)) {
                                delete next[String(s.id)];
                              }
                            });
                            return next;
                          });
                        };

                        const handleToggleSiswa = (siswaId) => {
                          setAlokasiRuangMap((prev) => {
                            const next = { ...prev };
                            const cur = String(next[String(siswaId)]);
                            if (cur === String(customTargetRuangId)) {
                              delete next[String(siswaId)];
                            } else {
                              next[String(siswaId)] = String(customTargetRuangId);
                            }
                            return next;
                          });
                        };

                        return (
                          <div className="max-h-72 overflow-y-auto border border-gray-200 rounded-xl">
                            <table className="w-full text-left text-xs">
                              <thead className="bg-gray-100 text-gray-700 font-bold sticky top-0 z-10 border-b border-gray-200">
                                <tr>
                                  <th className="p-2.5 w-12 text-center">
                                    <input
                                      type="checkbox"
                                      checked={isAllFilteredChecked}
                                      onChange={(e) => handleToggleAll(e.target.checked)}
                                      className="w-4 h-4 cursor-pointer text-primary rounded"
                                    />
                                  </th>
                                  <th className="p-2.5">Nama Siswa</th>
                                  <th className="p-2.5">Kelas Asal</th>
                                  <th className="p-2.5">Ruang Saat Ini</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-gray-100">
                                {filteredSiswa.length === 0 ? (
                                  <tr>
                                    <td colSpan={4} className="p-6 text-center text-gray-400">
                                      Tidak ada siswa yang sesuai pencarian.
                                    </td>
                                  </tr>
                                ) : (
                                  filteredSiswa.map((s) => {
                                    const assignedRuangId = alokasiRuangMap[String(s.id)];
                                    const isChecked = String(assignedRuangId) === String(customTargetRuangId);
                                    const assignedRuang = ruangList.find((r) => String(r.id) === String(assignedRuangId));

                                    return (
                                      <tr
                                        key={s.id}
                                        onClick={() => handleToggleSiswa(s.id)}
                                        className={`cursor-pointer transition hover:bg-blue-50/60 ${isChecked ? 'bg-blue-50/40' : ''
                                          }`}
                                      >
                                        <td className="p-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                                          <input
                                            type="checkbox"
                                            checked={isChecked}
                                            onChange={() => handleToggleSiswa(s.id)}
                                            className="w-4 h-4 cursor-pointer text-primary rounded"
                                          />
                                        </td>
                                        <td className="p-2.5 font-bold text-gray-800">
                                          <div>{s.nama}</div>
                                          <div className="text-[10px] text-gray-400 font-mono">
                                            NISN: {s.nisn || '-'} • NIPD: {s.nipd || '-'}
                                          </div>
                                        </td>
                                        <td className="p-2.5 font-semibold text-gray-600">Kelas {s.kelas}</td>
                                        <td className="p-2.5">
                                          {isChecked ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 font-bold text-[11px]">
                                              ✓ {assignedRuang?.nama_ruang || 'Ruang Ini'}
                                            </span>
                                          ) : assignedRuang ? (
                                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold text-[11px]">
                                              {assignedRuang.nama_ruang}
                                            </span>
                                          ) : (
                                            <span className="text-gray-400 italic text-[11px]">Belum ada ruang</span>
                                          )}
                                        </td>
                                      </tr>
                                    );
                                  })
                                )}
                              </tbody>
                            </table>
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Footer Modal */}
            <div className="flex flex-col gap-3 p-4 border-t border-gray-100 bg-gray-50 rounded-b-2xl">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-gray-700 bg-blue-50/70 hover:bg-blue-100/70 px-3 py-1.5 rounded-xl border border-blue-200 transition">
                  <input
                    type="checkbox"
                    checked={applyToAllJadwal}
                    onChange={(e) => setApplyToAllJadwal(e.target.checked)}
                    className="w-4 h-4 text-primary rounded focus:ring-primary cursor-pointer"
                  />
                  <span>Terapkan ke <b>Semua Jadwal Ujian CBT</b> ({jadwalList.length} jadwal)</span>
                </label>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleOpenPrintRoomPicker('denah')}
                    disabled={loadingRuangPeserta}
                    className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                    title="Pilih Ruangan untuk Cetak Denah Tempat Duduk (1 Ruang = 1 Lembar + Foto)"
                  >
                    <Printer size={14} />
                    <span>Cetak Denah Duduk</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOpenPrintRoomPicker('kartu')}
                    disabled={loadingRuangPeserta}
                    className="px-3.5 py-2 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-xl shadow-sm transition flex items-center gap-1.5 cursor-pointer"
                    title="Pilih Ruangan untuk Cetak Kartu Tempel Meja"
                  >
                    <LayoutGrid size={14} />
                    <span>Cetak Kartu Meja</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-2 justify-end border-t border-gray-200/70 pt-2.5">
                <button
                  type="button"
                  onClick={() => setIsRuangPesertaModalOpen(false)}
                  disabled={savingRuangPeserta}
                  className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-200 rounded-xl transition cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleSavePengaturanRuang}
                  disabled={savingRuangPeserta}
                  className="px-5 py-2 bg-primary hover:bg-blue-900 text-white font-bold text-xs rounded-xl shadow-md transition flex items-center gap-1.5 cursor-pointer"
                >
                  {savingRuangPeserta ? 'Menyimpan...' : 'Simpan Alokasi Ruang'}
                </button>
              </div>
            </div>
          </div>

          {/* Pop-up Filter Ruangan untuk Cetak Denah Duduk / Kartu Meja (Per Ruang agar ringan) */}
          {printRoomPickerDocType && (
            <div className="fixed inset-0 z-[70] bg-black/55 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in">
              <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-gray-200 overflow-hidden animate-in zoom-in-95">
                <div
                  className={`px-5 py-4 text-white flex items-center justify-between ${printRoomPickerDocType === 'denah' ? 'bg-emerald-700' : 'bg-amber-600'
                    }`}
                >
                  <div>
                    <h4 className="text-sm font-black flex items-center gap-2">
                      {printRoomPickerDocType === 'denah' ? <Printer size={16} /> : <LayoutGrid size={16} />}
                      <span>
                        {printRoomPickerDocType === 'denah'
                          ? 'Pilih Ruangan — Cetak Denah Duduk'
                          : 'Pilih Ruangan — Cetak Kartu Meja'}
                      </span>
                    </h4>
                    <p className="text-[11px] text-white/85 mt-0.5">
                      Cetak dilakukan per ruangan agar lebih ringan dan cepat diproses.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPrintRoomPickerDocType(null)}
                    className="p-1.5 rounded-lg hover:bg-white/15 transition cursor-pointer"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-4 max-h-[60vh] overflow-y-auto space-y-2">
                  {printRoomPickerRooms.map((room) => {
                    const isPrintingThis = printingRoomId === String(room.ruangId);
                    return (
                      <div
                        key={room.ruangId}
                        className="flex items-center justify-between gap-3 p-3 rounded-xl border border-gray-200 bg-gray-50/70 hover:bg-white hover:border-indigo-300 transition"
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-gray-900 truncate flex items-center gap-1.5">
                            <Building size={14} className="text-[#1E257F] shrink-0" />
                            <span>{room.ruangNama}</span>
                          </div>
                          <p className="text-[11px] text-gray-500 mt-0.5">
                            {room.seats.length} Peserta dialokasikan
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(printingRoomId)}
                          onClick={() => handlePrintRuangDocument(printRoomPickerDocType, room.ruangId)}
                          className={`shrink-0 inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white rounded-xl shadow-xs transition cursor-pointer disabled:opacity-50 ${printRoomPickerDocType === 'denah'
                            ? 'bg-emerald-600 hover:bg-emerald-700'
                            : 'bg-amber-600 hover:bg-amber-700'
                            }`}
                        >
                          <Printer size={13} />
                          <span>{isPrintingThis ? 'Menyiapkan...' : 'Cetak'}</span>
                        </button>
                      </div>
                    );
                  })}
                </div>

                <div className="px-4 py-3 bg-gray-50 border-t border-gray-200 flex justify-end">
                  <button
                    type="button"
                    onClick={() => setPrintRoomPickerDocType(null)}
                    className="px-4 py-2 text-xs font-bold text-gray-600 hover:bg-gray-200 rounded-xl transition cursor-pointer"
                  >
                    Tutup
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* MODAL PENGATURAN PENGAWAS SETIAP RUANGAN */}
      {isPengawasRuangModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl w-full max-w-2xl overflow-hidden shadow-2xl flex flex-col my-8 border border-gray-100 max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-6 bg-gradient-to-r from-teal-700 to-emerald-800 text-white flex items-start justify-between shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <UserCheck size={22} className="text-teal-200" />
                  <h3 className="text-lg font-bold">Atur Pengawas Setiap Ruangan</h3>
                </div>
                <p className="text-xs text-teal-100 mt-1">
                  {targetJadwalForPengawas?.nama_ujian} • {targetJadwalForPengawas?.data_mapel?.nama_mapel}
                </p>
                <div className="flex flex-wrap gap-2 mt-2">
                  <span className="bg-black/20 text-white text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-white/10">
                    {targetJadwalForPengawas?.hari}, {targetJadwalForPengawas?.tanggal_ujian}
                  </span>
                  <span className="bg-black/20 text-white text-[11px] font-semibold px-2.5 py-0.5 rounded-full border border-white/10">
                    {targetJadwalForPengawas?.jam_mulai?.slice(0, 5)} - {targetJadwalForPengawas?.jam_selesai?.slice(0, 5)} WIB
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsPengawasRuangModalOpen(false)}
                className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-4 flex-1">
              {/* Quick Bulk Assign Bar */}
              <div className="bg-teal-50 border border-teal-200 rounded-2xl p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="flex-1 w-full">
                  <label className="block text-[11px] font-bold text-teal-900 mb-1">
                    Terapkan Satu Pengawas ke Semua Ruangan:
                  </label>
                  <select
                    value={globalPengawasId}
                    onChange={(e) => setGlobalPengawasId(e.target.value)}
                    className="w-full bg-white border border-teal-300 rounded-xl px-3 py-2 text-xs font-semibold text-gray-800 outline-none focus:ring-2 focus:ring-teal-500 cursor-pointer"
                  >
                    <option value="">-- Pilih Guru Pengawas Serentak --</option>
                    {guruList.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.nama}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (!globalPengawasId) {
                      Swal.fire('Peringatan', 'Silakan pilih guru pengawas terlebih dahulu.', 'warning');
                      return;
                    }
                    setPengawasRuangList(prev => prev.map(item => ({
                      ...item,
                      pengawas_guru_id: String(globalPengawasId)
                    })));
                  }}
                  className="w-full sm:w-auto px-4 py-2 bg-teal-600 hover:bg-teal-700 text-white text-xs font-bold rounded-xl shadow-xs transition flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer mt-auto"
                >
                  <Check size={14} /> Terapkan ke Semua
                </button>
              </div>

              {/* Room List */}
              {loadingPengawasRuang ? (
                <div className="py-12 flex flex-col items-center justify-center text-gray-400">
                  <div className="w-8 h-8 border-3 border-teal-600 border-t-transparent rounded-full animate-spin mb-2" />
                  <p className="text-xs font-semibold">Memuat daftar ruangan dan penugasan pengawas...</p>
                </div>
              ) : pengawasRuangList.length === 0 ? (
                <div className="py-8 text-center text-gray-400">
                  <Building size={36} className="mx-auto mb-2 text-gray-300" />
                  <p className="text-sm font-semibold">Tidak ada data ruangan ditemukan.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-gray-500 px-1 font-semibold">
                    <span>Ruangan Ujian ({pengawasRuangList.length} Ruang Tersedia)</span>
                    <span>Guru Pengawas Ruang</span>
                  </div>

                  {pengawasRuangList.map((item, index) => {
                    const isAssigned = Boolean(item.pengawas_guru_id);
                    return (
                      <div
                        key={item.ruang_id}
                        className={`p-4 rounded-2xl border transition-all ${isAssigned
                          ? 'bg-white border-teal-200 shadow-xs'
                          : 'bg-gray-50/60 border-gray-200'
                          }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          {/* Ruang Info */}
                          <div className="flex items-center gap-3">
                            <div className={`w-9 h-9 rounded-xl flex items-center justify-center font-bold text-xs shrink-0 ${isAssigned ? 'bg-teal-100 text-teal-800' : 'bg-gray-200 text-gray-600'
                              }`}>
                              {index + 1}
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-bold text-gray-900 text-sm">{item.nama_ruang}</h4>
                                {item.kode_ruang && (
                                  <span className="text-[10px] font-semibold bg-gray-100 text-gray-600 px-2 py-0.5 rounded-md">
                                    {item.kode_ruang}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-gray-500 mt-0.5">
                                {item.jumlah_peserta > 0 ? (
                                  <span className="text-emerald-600 font-semibold">{item.jumlah_peserta} Peserta Terdaftar</span>
                                ) : (
                                  <span>Ruangan Opsional / Cadangan</span>
                                )}
                              </p>
                            </div>
                          </div>

                          {/* Proctor Select */}
                          <div className="w-full sm:w-64">
                            <select
                              value={item.pengawas_guru_id || ''}
                              onChange={(e) => {
                                const val = e.target.value;
                                setPengawasRuangList(prev => prev.map(p =>
                                  p.ruang_id === item.ruang_id ? { ...p, pengawas_guru_id: val } : p
                                ));
                              }}
                              className={`w-full text-xs font-semibold rounded-xl px-3 py-2 border outline-none transition cursor-pointer ${isAssigned
                                ? 'border-teal-400 bg-teal-50/30 text-teal-950 font-bold focus:ring-2 focus:ring-teal-500'
                                : 'border-gray-300 bg-white text-gray-600 focus:ring-2 focus:ring-primary'
                                }`}
                            >
                              <option value="">-- Pilih Pengawas --</option>
                              {guruList.map((g) => (
                                <option key={g.id} value={g.id}>
                                  {g.nama}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Modal Footer */}
            <div className="p-5 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setIsPengawasRuangModalOpen(false)}
                className="px-5 py-2.5 text-xs font-bold text-gray-600 hover:bg-gray-200 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleSavePengawasRuang}
                disabled={savingPengawasRuang}
                className="px-6 py-2.5 bg-teal-600 hover:bg-teal-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Check size={16} />
                <span>{savingPengawasRuang ? 'Menyimpan...' : 'Simpan Pengawas Ruangan'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Popup Pilih Ruangan Pengawasan */}
      {isPilihRuangAwasiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-200">
          <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl overflow-hidden border border-slate-100 animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="p-5 bg-gradient-to-r from-red-600 to-rose-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-white/20 rounded-2xl backdrop-blur-xs">
                  <Video size={22} className="text-white" />
                </div>
                <div>
                  <h3 className="font-bold text-base leading-tight">Pilih Ruang Pengawasan</h3>
                  <p className="text-xs text-red-100 font-medium mt-0.5">
                    {targetJadwalForAwasi?.data_mapel?.nama_mapel || targetJadwalForAwasi?.nama_ujian}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsPilihRuangAwasiModalOpen(false)}
                className="p-1.5 hover:bg-white/20 text-white/80 hover:text-white rounded-full transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-6 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                  Pilih Ruang Ujian yang Diawasi :
                </label>
                <div className="relative">
                  <Building size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <select
                    value={selectedRuangIdForAwasi}
                    onChange={(e) => setSelectedRuangIdForAwasi(e.target.value)}
                    className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm font-semibold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-red-500 focus:bg-white transition"
                  >
                    {availableRuangForAwasi.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.nama_ruang}
                      </option>
                    ))}
                  </select>
                </div>
                <p className="text-[11.5px] text-slate-500 mt-2">
                  {getSapaanPegawai()} akan masuk ke monitor pengawasan khusus ruangan ini sehingga sistem bekerja sangat ringan dan cepat.
                </p>
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsPilihRuangAwasiModalOpen(false)}
                className="px-4 py-2.5 text-xs font-bold text-slate-600 hover:bg-slate-200/60 rounded-xl transition cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleConfirmAwasi}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-xl shadow-md shadow-red-600/20 flex items-center gap-1.5 transition cursor-pointer"
              >
                <Video size={14} /> Mulai Awasi
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}