import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Swal from 'sweetalert2';
import {
  ClipboardList,
  RefreshCw,
  Search,
  RotateCcw,
  CheckCircle2,
  AlertTriangle,
  FileEdit,
  Sparkles,
  BookOpen,
} from 'lucide-react';
import { supabase } from '../../services/supabaseClient';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import CbtKisiKisiModal from '../../components/cbt/CbtKisiKisiModal';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import {
  parseBankDeskripsiMeta,
  isKisiKisiOutdated,
} from '../../utils/cbtKisiKisiHelper';

const JENIS_OPTIONS = ['PSTS', 'PSAS', 'PSAT', 'PSAJ', 'Tugas'];
const TINGKAT_OPTIONS = ['7', '8', '9'];

export default function CbtKisiKisi() {
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();

  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('Semua');
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [filterStatus, setFilterStatus] = useState('semua'); // 'semua' | 'published' | 'draft' | 'belum'
  const [searchQuery, setSearchQuery] = useState('');

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [bankList, setBankList] = useState([]);
  const [mapelList, setMapelList] = useState([]);
  const [kelasList, setKelasList] = useState([]);
  const [pembelajaranList, setPembelajaranList] = useState([]);
  const [guruList, setGuruList] = useState([]);
  const [currentUser, setCurrentUser] = useState(null);
  const [canViewAll, setCanViewAll] = useState(false);

  const [selectedBank, setSelectedBank] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);

  const fetchData = async (isSoftRefresh = false) => {
    if (isSoftRefresh) setIsRefreshing(true);
    else setIsInitialLoading(true);

    try {
      const userSession = localStorage.getItem('user_guru');
      const userObj = userSession ? JSON.parse(userSession) : null;
      setCurrentUser(userObj);

      const storedRoles = localStorage.getItem('user_roles');
      const userRoles = storedRoles ? JSON.parse(storedRoles) : [];
      const storedPerms = localStorage.getItem('user_permissions');
      const permissions = storedPerms ? JSON.parse(storedPerms) : [];

      let viewAll =
        userObj?.role === 'admin' ||
        permissions.includes('*') ||
        userRoles.some((r) => {
          const lower = String(r || '').toLowerCase();
          return (
            lower.includes('operator') ||
            lower.includes('admin') ||
            lower.includes('kepala sekolah') ||
            lower.includes('kepsek') ||
            lower.includes('waka') ||
            lower.includes('kurikulum') ||
            lower.includes('ketua panitia') ||
            lower.includes('sekretaris')
          );
        });

      const [bankRes, mapelRes, kelasRes, pembRes, guruRes, skRes, sopRes] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('*, data_mapel(id, nama_mapel, urutan)')
          .order('created_at', { ascending: false }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan')
          .order('urutan', { ascending: true, nullsFirst: false })
          .order('nama_mapel', { ascending: true }),
        supabase.from('data_kelas').select('id, nama_kelas, tingkat'),
        supabase.from('pembelajaran').select('kelas_id, mapel_id, guru_id'),
        supabase.from('data_guru').select('id, nama'),
        supabase
          .from('cbt_sk_panitia')
          .select('ketua_guru_id, sekretaris_guru_id, status')
          .neq('status', 'diberhentikan')
          .order('updated_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
        supabase
          .from('cbt_sop_persetujuan')
          .select('jenis_ujian')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (skRes.data && userObj?.id) {
        if (
          Number(skRes.data.ketua_guru_id) === Number(userObj.id) ||
          Number(skRes.data.sekretaris_guru_id) === Number(userObj.id)
        ) {
          viewAll = true;
        }
      }
      setCanViewAll(viewAll);

      if (bankRes.error) throw bankRes.error;
      setBankList(bankRes.data || []);
      setMapelList(mapelRes.data || []);
      setKelasList(kelasRes.data || []);
      setPembelajaranList(pembRes.data || []);
      setGuruList(guruRes.data || []);

      if (!isSoftRefresh && sopRes.data?.jenis_ujian) {
        setFilterJenis(String(sopRes.data.jenis_ujian).trim());
      }
    } catch (err) {
      console.error('Gagal memuat Kisi-Kisi Soal:', err);
      Swal.fire('Gagal Memuat', err?.message || 'Tidak dapat memuat daftar kisi-kisi soal.', 'error');
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const mapelMap = useMemo(() => {
    const m = new Map();
    mapelList.forEach((item) => m.set(Number(item.id), item));
    return m;
  }, [mapelList]);

  const guruNameMap = useMemo(() => {
    const m = new Map();
    guruList.forEach((g) => m.set(Number(g.id), g.nama));
    return m;
  }, [guruList]);

  const kelasTingkatMap = useMemo(() => {
    const m = new Map();
    kelasList.forEach((k) => {
      if (k.tingkat !== undefined && k.tingkat !== null && String(k.tingkat).trim() !== '') {
        m.set(Number(k.id), String(k.tingkat));
      } else {
        const up = String(k.nama_kelas || '').toUpperCase();
        if (up.includes('IX') || /\b9\b/.test(up)) m.set(Number(k.id), '9');
        else if (up.includes('VIII') || /\b8\b/.test(up)) m.set(Number(k.id), '8');
        else if (up.includes('VII') || /\b7\b/.test(up)) m.set(Number(k.id), '7');
      }
    });
    return m;
  }, [kelasList]);

  const myTeachingKeys = useMemo(() => {
    const set = new Set();
    if (!currentUser?.id) return set;
    const myId = Number(currentUser.id);
    pembelajaranList.forEach((p) => {
      if (Number(p.guru_id) === myId) {
        const tk = kelasTingkatMap.get(Number(p.kelas_id)) || '';
        set.add(`${Number(p.mapel_id)}|${tk}`);
        set.add(`${Number(p.mapel_id)}|*`);
      }
    });
    return set;
  }, [pembelajaranList, kelasTingkatMap, currentUser]);

  const scopedBanks = useMemo(() => {
    return (bankList || [])
      .filter((b) => {
        if (!canViewAll) {
          const isOwner = currentUser?.id && Number(b.guru_id) === Number(currentUser.id);
          const tk = String(b.tingkat_kelas || '');
          const isAssigned =
            myTeachingKeys.has(`${Number(b.mapel_id)}|${tk}`) ||
            (tk === '' && myTeachingKeys.has(`${Number(b.mapel_id)}|*`));
          if (!isOwner && !isAssigned) return false;
        }
        if (filterTahun && b.tahun_pelajaran && String(b.tahun_pelajaran).trim() !== filterTahun) {
          return false;
        }
        if (
          filterSemester &&
          b.semester &&
          String(b.semester).trim().toLowerCase() !== filterSemester.toLowerCase()
        ) {
          return false;
        }
        if (
          filterJenis !== 'Semua' &&
          String(b.jenis_ujian || '').trim().toLowerCase() !== filterJenis.toLowerCase()
        ) {
          return false;
        }
        if (filterTingkat !== 'Semua' && String(b.tingkat_kelas || '') !== String(filterTingkat)) {
          return false;
        }
        return true;
      })
      .map((b) => {
        const mapelInfo = mapelMap.get(Number(b.mapel_id)) || b.data_mapel;
        const { kisiKisi } = parseBankDeskripsiMeta(b.deskripsi);
        const kisiStatus = !kisiKisi
          ? 'belum'
          : kisiKisi.status === 'published'
          ? 'published'
          : 'draft';
        const totalSoal = Number(b.total_soal || 0);
        return {
          bank: b,
          mapelInfo,
          mapelNama: mapelInfo?.nama_mapel || b.judul || '-',
          guruNama: guruNameMap.get(Number(b.guru_id)) || '',
          totalSoal,
          kisiKisi,
          kisiStatus,
          isOutdated: Boolean(kisiKisi && isKisiKisiOutdated(kisiKisi, totalSoal)),
        };
      })
      .sort((a, b) => {
        const uA = a.mapelInfo?.urutan ?? 9999;
        const uB = b.mapelInfo?.urutan ?? 9999;
        if (uA !== uB) return Number(uA) - Number(uB);
        const tA = Number(a.bank.tingkat_kelas || 0);
        const tB = Number(b.bank.tingkat_kelas || 0);
        if (tA !== tB) return tA - tB;
        return String(a.mapelNama).localeCompare(String(b.mapelNama));
      });
  }, [
    bankList,
    canViewAll,
    currentUser,
    myTeachingKeys,
    filterTahun,
    filterSemester,
    filterJenis,
    filterTingkat,
    mapelMap,
    guruNameMap,
  ]);

  const kpiStats = useMemo(() => {
    const total = scopedBanks.length;
    const terbit = scopedBanks.filter((i) => i.kisiStatus === 'published').length;
    const draft = scopedBanks.filter((i) => i.kisiStatus === 'draft').length;
    const belum = scopedBanks.filter((i) => i.kisiStatus === 'belum').length;
    return { total, terbit, draft, belum };
  }, [scopedBanks]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedBanks.filter((item) => {
      if (filterStatus !== 'semua' && item.kisiStatus !== filterStatus) return false;
      if (q) {
        const hay = `${item.bank.kode_bank || ''} ${item.bank.judul || ''} ${item.mapelNama} ${item.guruNama}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [scopedBanks, filterStatus, searchQuery]);

  const hasActiveFilter =
    filterTahun !== defaultTahun ||
    filterSemester !== defaultSemester ||
    filterTingkat !== 'Semua' ||
    filterStatus !== 'semua' ||
    searchQuery.trim() !== '';

  const handleResetFilter = () => {
    setFilterTahun(defaultTahun);
    setFilterSemester(defaultSemester);
    setFilterTingkat('Semua');
    setFilterStatus('semua');
    setSearchQuery('');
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
              <ClipboardList size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Kisi-Kisi Soal Ujian
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Susun kisi-kisi otomatis dari butir soal dengan AI, edit manual, &amp; terbitkan ke siswa
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => fetchData(true)}
            disabled={isRefreshing || isInitialLoading}
            aria-busy={isRefreshing}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50 shrink-0"
          >
            <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
            <span>Muat Ulang</span>
          </button>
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
              Total Paket Soal
            </p>
            <p className="text-2xl font-extrabold text-primary tabular-nums mt-1">
              {kpiStats.total}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Sesuai periode aktif</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Sudah Terbit
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {kpiStats.terbit}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Tampil di portal siswa</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Masih Draf
            </p>
            <p className="text-2xl font-extrabold text-amber-700 tabular-nums mt-1">
              {kpiStats.draft}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Belum diterbitkan ke siswa</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Belum Dibuat
            </p>
            <p
              className={`text-2xl font-extrabold tabular-nums mt-1 ${
                kpiStats.belum > 0 ? 'text-rose-700' : 'text-emerald-700'
              }`}
            >
              {kpiStats.belum}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              {kpiStats.belum > 0 ? 'Perlu disusun guru mapel' : 'Seluruh paket memiliki kisi-kisi'}
            </p>
          </div>
        </div>
      )}

      {/* Panel Filter Terpadu */}
      <div className="bg-white rounded-2xl border border-gray-200 p-4 mb-5 shadow-sm">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Tahun Pelajaran
            </label>
            <select
              value={filterTahun}
              onChange={(e) => setFilterTahun(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              {daftarTahun.map((tp) => (
                <option key={tp} value={tp}>{tp}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Semester
            </label>
            <select
              value={filterSemester}
              onChange={(e) => setFilterSemester(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Ganjil">Ganjil</option>
              <option value="Genap">Genap</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Jenis Ujian
            </label>
            <select
              value={filterJenis}
              onChange={(e) => setFilterJenis(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Semua">Semua Jenis</option>
              {JENIS_OPTIONS.map((j) => (
                <option key={j} value={j}>{j}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Tingkat Kelas
            </label>
            <select
              value={filterTingkat}
              onChange={(e) => setFilterTingkat(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="Semua">Semua Tingkat (7–9)</option>
              {TINGKAT_OPTIONS.map((t) => (
                <option key={t} value={t}>Kelas {t}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
              Status Kisi-Kisi
            </label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
            >
              <option value="semua">Semua Status</option>
              <option value="published">Terbit ({kpiStats.terbit})</option>
              <option value="draft">Draf ({kpiStats.draft})</option>
              <option value="belum">Belum Dibuat ({kpiStats.belum})</option>
            </select>
          </div>
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                Cari
              </label>
              <div className="relative flex items-center">
                <Search size={14} className="absolute left-3 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Mapel / kode..."
                  className="w-full pl-9 pr-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-medium text-gray-800 outline-none focus:bg-white focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>
            {hasActiveFilter && (
              <button
                type="button"
                onClick={handleResetFilter}
                title="Reset filter"
                className="inline-flex items-center gap-1 px-3 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-gray-600 text-xs font-bold transition cursor-pointer shrink-0"
              >
                <RotateCcw size={14} />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Tabel Daftar Kisi-Kisi Paket Soal */}
      {isInitialLoading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3 shadow-sm">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-12 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center shadow-sm">
          <ClipboardList className="w-11 h-11 text-gray-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-gray-800">Tidak Ada Paket Soal</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
            {scopedBanks.length === 0
              ? 'Belum ada paket soal pada periode ini. Buat paket di menu Paket Soal dan isi butirnya di menu Butir Soal.'
              : 'Tidak ada kisi-kisi yang sesuai dengan filter atau pencarian saat ini.'}
          </p>
        </div>
      ) : (
        <div
          className={`bg-white rounded-2xl border border-gray-200 shadow-sm overflow-clip transition-opacity ${
            isRefreshing ? 'opacity-60 pointer-events-none' : ''
          }`}
        >
          <table className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky-page-thead bg-primary text-white">
              <tr>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-12">
                  No
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40">
                  Paket Soal &amp; Mata Pelajaran
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-24">
                  Tingkat
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-28">
                  Butir Soal
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-48">
                  Status Kisi-Kisi
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-64">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody>
              {filteredItems.map((item, idx) => (
                <tr
                  key={item.bank.id}
                  className={`${idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-primaryContainer/35 transition`}
                >
                  <td className="py-3 px-3 text-center font-bold text-gray-500 border-b border-gray-100 tabular-nums">
                    {idx + 1}
                  </td>
                  <td className="py-3 px-3 border-b border-gray-100 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 mb-1">
                      <span className="px-2 py-0.5 rounded-md bg-primary text-white font-mono font-bold text-[10px]">
                        {item.bank.kode_bank}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-primaryContainer text-primary font-bold text-[10px]">
                        {item.bank.jenis_ujian || 'CBT'}
                      </span>
                      <span className="text-[11px] font-bold text-gray-600">{item.mapelNama}</span>
                    </div>
                    <p className="font-bold text-gray-900 leading-snug">{item.bank.judul}</p>
                  </td>
                  <td className="py-3 px-3 text-center border-b border-gray-100">
                    <span className="inline-flex px-2.5 py-1 rounded-full bg-primaryContainer text-primary font-bold text-[11px]">
                      Kelas {item.bank.tingkat_kelas || '-'}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-center border-b border-gray-100">
                    <span
                      className={`inline-flex px-2.5 py-1 rounded-full font-bold text-[11px] tabular-nums ${
                        item.totalSoal > 0
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {item.totalSoal} Soal
                    </span>
                  </td>
                  <td className="py-3 px-3 border-b border-gray-100">
                    <div className="space-y-1">
                      {item.kisiStatus === 'published' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                          <CheckCircle2 size={12} />
                          <span>Terbit ke Siswa</span>
                        </span>
                      ) : item.kisiStatus === 'draft' ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-50 text-amber-800 border border-amber-200 font-bold text-[11px]">
                          <FileEdit size={12} />
                          <span>Draf (Privat)</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 font-bold text-[11px]">
                          <AlertTriangle size={12} />
                          <span>Belum Dibuat</span>
                        </span>
                      )}
                      {item.isOutdated && (
                        <p className="text-[10px] font-bold text-amber-700">
                          Jumlah soal berubah — perlu diperbarui
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-3 border-b border-gray-100">
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          navigate(
                            `/cbt/bank-soal?bankId=${item.bank.id}&mapelId=${item.bank.mapel_id || ''}&tingkat=${item.bank.tingkat_kelas || ''}&jenisUjian=${item.bank.jenis_ujian || ''}`
                          )
                        }
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-[11px] transition cursor-pointer"
                        title="Buka Butir Soal"
                      >
                        <BookOpen size={13} />
                        <span>Butir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (item.totalSoal === 0) {
                            Swal.fire(
                              'Belum Ada Butir Soal',
                              'Isi minimal 1 butir soal terlebih dahulu di menu Butir Soal sebelum menyusun kisi-kisi.',
                              'info'
                            );
                            return;
                          }
                          setSelectedBank(item.bank);
                          setIsModalOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-primary hover:bg-indigo-900 text-white font-bold text-[11px] transition cursor-pointer"
                      >
                        {item.kisiStatus === 'belum' ? (
                          <>
                            <Sparkles size={13} />
                            <span>Susun Kisi-Kisi AI</span>
                          </>
                        ) : (
                          <>
                            <ClipboardList size={13} />
                            <span>Kelola / Edit</span>
                          </>
                        )}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal Editor & Generator Kisi-Kisi */}
      <CbtKisiKisiModal
        isOpen={isModalOpen}
        onClose={() => setIsModalOpen(false)}
        bank={selectedBank}
        canEdit={true}
        onSaved={(updatedBank) => {
          setBankList((prev) =>
            prev.map((b) => (Number(b.id) === Number(updatedBank.id) ? { ...b, ...updatedBank } : b))
          );
          setSelectedBank((prev) =>
            prev && Number(prev.id) === Number(updatedBank.id) ? { ...prev, ...updatedBank } : prev
          );
        }}
      />
    </div>
  );
}
