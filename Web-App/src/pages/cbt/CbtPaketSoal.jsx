import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../../services/supabaseClient';
import Swal from 'sweetalert2';
import {
  Layers,
  Sparkles,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Edit3,
  Trash2,
  BookOpen,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  RotateCcw,
  Printer,
} from 'lucide-react';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import CbtPaketSoalPrintModal, {
  CbtPaketSoalPrintSheet,
} from '../../components/cbt/CbtPaketSoalPrintModal';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import {
  DEFAULT_PAKET_POLICY,
  parseBankDeskripsiMeta,
  getBankPlainDeskripsi,
  serializeBankDeskripsiMeta,
} from '../../utils/cbtKisiKisiHelper';
import {
  collectSoalImageUrls,
  removeCbtAssetUrls,
} from '../../utils/cbtStorageHelper';
import {
  DEFAULT_CBT_KKM,
  extractKkmAkademik,
  getSkemaKonversiLabel,
} from '../../services/cbt/scoringService';
import { normalizeJenisSoal } from '../../utils/cbtSoalGroupingHelper';

const JENIS_OPTIONS = ['PSTS', 'PSAS', 'PSAT', 'PSAJ', 'Tugas'];
const TINGKAT_OPTIONS = ['7', '8', '9'];
const JENIS_SOAL_OPTIONS = [
  { id: 'pilihan_ganda', label: 'Pilihan Ganda (PG)', short: 'PG' },
  { id: 'isian_singkat', label: 'Isian Singkat', short: 'Isian' },
  { id: 'esai', label: 'Esai / Uraian', short: 'Esai' },
];

function buildKodePaket({ jenisUjian, namaMapel, tingkat, tahunPelajaran, semester }) {
  const cleanJenis = String(jenisUjian || 'PSAS').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const words = String(namaMapel || 'MAPEL')
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const mapelCode =
    words.length === 1
      ? words[0].slice(0, 8)
      : words
          .map((w) => w.slice(0, 3))
          .join('')
          .slice(0, 10);
  const startYear = String(tahunPelajaran || '2026/2027').split('/')[0] || '2026';
  const semCode = String(semester || 'Ganjil').toLowerCase() === 'genap' ? 'G2' : 'G1';
  return `${cleanJenis}-${mapelCode}-${tingkat}-${startYear}${semCode}`;
}

export default function CbtPaketSoal() {
  const navigate = useNavigate();
  const stickyHeaderRef = useStickyPageHeader();

  const defaultTahun = useMemo(() => getDefaultTahunPelajaran(), []);
  const defaultSemester = useMemo(() => getDefaultSemester(), []);
  const daftarTahun = useMemo(() => getDaftarTahunPelajaran(), []);

  const [currentUser, setCurrentUser] = useState(null);
  const [canManagePaket, setCanManagePaket] = useState(false);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [filterJenis, setFilterJenis] = useState('PSAS');
  const [filterTingkat, setFilterTingkat] = useState('Semua');
  const [searchQuery, setSearchQuery] = useState('');

  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isGeneratingBulk, setIsGeneratingBulk] = useState(false);
  const [isSubmittingModal, setIsSubmittingModal] = useState(false);
  const [deletingBankId, setDeletingBankId] = useState(null);

  const [bankList, setBankList] = useState([]);
  const [mapelList, setMapelList] = useState([]);

  // Modal Generate Paket Soal (Mandiri, tidak bergantung filter halaman)
  const [isGenerateOpen, setIsGenerateOpen] = useState(false);
  const [genTahun, setGenTahun] = useState(defaultTahun);
  const [genSemester, setGenSemester] = useState(defaultSemester);
  const [genJenis, setGenJenis] = useState('PSAS');
  const [genTingkat, setGenTingkat] = useState(['7', '8', '9']);
  const [genSelectedMapelIds, setGenSelectedMapelIds] = useState([]);

  // Modal Edit / Tambah Paket Soal
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [editForm, setEditForm] = useState({
    id: null,
    kode_bank: '',
    judul: '',
    mapel_id: '',
    tingkat_kelas: '7',
    jenis_ujian: 'PSAS',
    tahun_pelajaran: defaultTahun,
    semester: defaultSemester,
    deskripsi: '',
  });

  // Modal Pengaturan Paket Soal (Tunggal maupun Massal)
  const [isPengaturanOpen, setIsPengaturanOpen] = useState(false);
  const [isBulkPengaturan, setIsBulkPengaturan] = useState(false);
  const [targetPengaturanBank, setTargetPengaturanBank] = useState(null);
  const [pengaturanForm, setPengaturanForm] = useState({
    acak_soal: true,
    acak_opsi: true,
    wajib_dijawab: false,
    mode_berkelanjutan: false,
    skema_konversi: 'tanpa_konversi',
    keyboard_aman: false,
    min_soal: DEFAULT_PAKET_POLICY.minSoal,
    max_soal: DEFAULT_PAKET_POLICY.maxSoal,
    jenis_soal: [...DEFAULT_PAKET_POLICY.jenisSoal],
    min_kata_esai: DEFAULT_PAKET_POLICY.minEsaiWords,
  });

  // Modal & state Cetak Kartu Paket Soal A4 (khusus kotak Dokumen Rahasia)
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isLoadingPrint, setIsLoadingPrint] = useState(false);
  const [printItems, setPrintItems] = useState([]);

  const orderedMapels = useMemo(
    () =>
      (mapelList || [])
        .filter((m) => m.urutan !== null && m.urutan !== undefined && String(m.urutan).trim() !== '')
        .sort((a, b) => Number(a.urutan) - Number(b.urutan)),
    [mapelList]
  );

  const mapelUrutanMap = useMemo(() => {
    const m = new Map();
    mapelList.forEach((item) => m.set(Number(item.id), item));
    return m;
  }, [mapelList]);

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

      let isPanitiaEditor =
        userObj?.role === 'admin' ||
        permissions.includes('*') ||
        userRoles.some((r) => {
          const lower = String(r || '').toLowerCase();
          return (
            lower.includes('ketua panitia') ||
            lower.includes('sekretaris') ||
            lower.includes('operator') ||
            lower.includes('admin') ||
            lower.includes('kepala sekolah') ||
            lower.includes('kepsek') ||
            lower.includes('waka') ||
            lower.includes('kurikulum')
          );
        });

      const [bankRes, mapelRes, skRes, sopRes] = await Promise.all([
        supabase
          .from('cbt_bank_soal')
          .select('*, data_mapel(id, nama_mapel, urutan, kkm_mapel(kkm_akademik))')
          .order('created_at', { ascending: false }),
        supabase
          .from('data_mapel')
          .select('id, nama_mapel, urutan, kkm_mapel(kkm_akademik)')
          .order('urutan', { ascending: true, nullsFirst: false })
          .order('nama_mapel', { ascending: true }),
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
          isPanitiaEditor = true;
        }
      }
      setCanManagePaket(isPanitiaEditor);

      if (bankRes.error) throw bankRes.error;
      setBankList(bankRes.data || []);
      setMapelList(mapelRes.data || []);

      if (!isSoftRefresh && sopRes.data?.jenis_ujian) {
        setFilterJenis(String(sopRes.data.jenis_ujian).trim());
      }
    } catch (err) {
      console.error('Gagal memuat Paket Soal:', err);
      Swal.fire('Gagal Memuat', err?.message || 'Tidak dapat memuat daftar paket soal.', 'error');
    } finally {
      setIsInitialLoading(false);
      setIsRefreshing(false);
    }
  };

  useEffect(() => {
    fetchData(false);
  }, []);

  const filteredBanks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return (bankList || [])
      .filter((b) => {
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
        if (q) {
          const hay = `${b.kode_bank || ''} ${b.judul || ''} ${b.data_mapel?.nama_mapel || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const uA = mapelUrutanMap.get(Number(a.mapel_id))?.urutan ?? 9999;
        const uB = mapelUrutanMap.get(Number(b.mapel_id))?.urutan ?? 9999;
        if (uA !== uB) return Number(uA) - Number(uB);
        const tA = Number(a.tingkat_kelas || 0);
        const tB = Number(b.tingkat_kelas || 0);
        if (tA !== tB) return tA - tB;
        return String(a.judul || '').localeCompare(String(b.judul || ''));
      });
  }, [bankList, filterTahun, filterSemester, filterJenis, filterTingkat, searchQuery, mapelUrutanMap]);

  const kpiStats = useMemo(() => {
    const total = filteredBanks.length;
    const terisi = filteredBanks.filter((b) => Number(b.total_soal || 0) > 0).length;
    const kosong = total - terisi;
    return { total, terisi, kosong, mapelUrut: orderedMapels.length };
  }, [filteredBanks, orderedMapels.length]);

  const hasActiveFilter =
    filterTahun !== defaultTahun ||
    filterSemester !== defaultSemester ||
    filterTingkat !== 'Semua' ||
    searchQuery.trim() !== '';

  const handleResetFilter = () => {
    setFilterTahun(defaultTahun);
    setFilterSemester(defaultSemester);
    setFilterTingkat('Semua');
    setSearchQuery('');
  };

  const handleOpenGenerateModal = () => {
    setGenTahun(filterTahun || defaultTahun);
    setGenSemester(filterSemester || defaultSemester);
    setGenJenis(filterJenis === 'Semua' ? 'PSAS' : filterJenis);
    setGenTingkat(['7', '8', '9']);
    setGenSelectedMapelIds(orderedMapels.map((m) => Number(m.id)));
    setIsGenerateOpen(true);
  };

  const handleExecuteGenerate = async () => {
    if (!canManagePaket) return;
    if (genTingkat.length === 0 || genSelectedMapelIds.length === 0) {
      Swal.fire('Belum Dipilih', 'Pilih minimal 1 tingkat kelas dan 1 mata pelajaran.', 'warning');
      return;
    }

    const jenisTarget = genJenis || 'PSAS';
    const tahunTarget = genTahun || defaultTahun;
    const semesterTarget = genSemester || defaultSemester;

    const existingKeys = new Set(
      bankList.map(
        (b) =>
          `${Number(b.mapel_id)}|${String(b.tingkat_kelas)}|${String(b.jenis_ujian || '').toUpperCase()}|${String(b.tahun_pelajaran || '')}|${String(b.semester || '').toLowerCase()}`
      )
    );

    const toInsert = [];
    orderedMapels
      .filter((m) => genSelectedMapelIds.includes(Number(m.id)))
      .forEach((m) => {
        genTingkat.forEach((tk) => {
          const key = `${Number(m.id)}|${String(tk)}|${jenisTarget.toUpperCase()}|${tahunTarget}|${semesterTarget.toLowerCase()}`;
          if (existingKeys.has(key)) return;
          toInsert.push({
            kode_bank: buildKodePaket({
              jenisUjian: jenisTarget,
              namaMapel: m.nama_mapel,
              tingkat: tk,
              tahunPelajaran: tahunTarget,
              semester: semesterTarget,
            }),
            judul: `${jenisTarget} - ${m.nama_mapel} - Kelas ${tk} (Semester ${semesterTarget} TP ${tahunTarget})`,
            mapel_id: Number(m.id),
            tingkat_kelas: String(tk),
            jenis_ujian: jenisTarget,
            tahun_pelajaran: tahunTarget,
            semester: semesterTarget,
            guru_id: currentUser?.id || null,
            total_soal: 0,
            acak_soal: true,
            acak_opsi: true,
            wajib_dijawab: false,
            mode_berkelanjutan: false,
            skema_konversi: 'tanpa_konversi',
          });
        });
      });

    if (toInsert.length === 0) {
      Swal.fire(
        'Semua Paket Sudah Ada',
        `Seluruh paket soal ${jenisTarget} Semester ${semesterTarget} (${tahunTarget}) untuk mapel & tingkat terpilih sudah tersedia.`,
        'info'
      );
      setIsGenerateOpen(false);
      return;
    }

    setIsGeneratingBulk(true);
    try {
      const { error } = await supabase.from('cbt_bank_soal').insert(toInsert);
      if (error) throw error;
      setIsGenerateOpen(false);
      // Sinkronkan filter halaman agar paket yang baru digenerate langsung tampil
      setFilterTahun(tahunTarget);
      setFilterSemester(semesterTarget);
      setFilterJenis(jenisTarget);
      setFilterTingkat('Semua');
      Swal.fire({
        icon: 'success',
        title: `${toInsert.length} Paket Soal Dibuat`,
        text: `Paket soal ${jenisTarget} Semester ${semesterTarget} (${tahunTarget}) berhasil digenerate.`,
        timer: 2000,
        showConfirmButton: false,
      });
      await fetchData(true);
    } catch (err) {
      console.error('Gagal generate paket soal:', err);
      Swal.fire('Gagal Generate', err?.message || 'Terjadi kesalahan saat generate paket soal.', 'error');
    } finally {
      setIsGeneratingBulk(false);
    }
  };

  const updateEditFormAutoMeta = (patch) => {
    setEditForm((prev) => {
      const next = { ...prev, ...patch };
      const matchedMapel = mapelList.find((m) => String(m.id) === String(next.mapel_id));
      const namaMapel = matchedMapel?.nama_mapel || '';
      if (namaMapel) {
        next.kode_bank = buildKodePaket({
          jenisUjian: next.jenis_ujian || 'PSAS',
          namaMapel,
          tingkat: next.tingkat_kelas || '7',
          tahunPelajaran: next.tahun_pelajaran || defaultTahun,
          semester: next.semester || defaultSemester,
        });
        next.judul = `${next.jenis_ujian || 'PSAS'} - ${namaMapel} - Kelas ${next.tingkat_kelas || '7'} (Semester ${next.semester || defaultSemester} TP ${next.tahun_pelajaran || defaultTahun})`;
      }
      return next;
    });
  };

  const handleOpenEditModal = (bank = null) => {
    if (bank) {
      setEditForm({
        id: bank.id,
        kode_bank: bank.kode_bank || '',
        judul: bank.judul || '',
        mapel_id: bank.mapel_id ? String(bank.mapel_id) : '',
        tingkat_kelas: String(bank.tingkat_kelas || '7'),
        jenis_ujian: bank.jenis_ujian || 'PSAS',
        tahun_pelajaran: bank.tahun_pelajaran || filterTahun,
        semester: bank.semester || filterSemester,
        deskripsi: getBankPlainDeskripsi(bank.deskripsi),
      });
    } else {
      const firstMapel = orderedMapels[0] || mapelList[0];
      const jenisTarget = filterJenis === 'Semua' ? 'PSAS' : filterJenis;
      setEditForm({
        id: null,
        kode_bank: firstMapel
          ? buildKodePaket({
              jenisUjian: jenisTarget,
              namaMapel: firstMapel.nama_mapel,
              tingkat: '7',
              tahunPelajaran: filterTahun,
              semester: filterSemester,
            })
          : '',
        judul: firstMapel
          ? `${jenisTarget} - ${firstMapel.nama_mapel} - Kelas 7 (Semester ${filterSemester} TP ${filterTahun})`
          : '',
        mapel_id: firstMapel ? String(firstMapel.id) : '',
        tingkat_kelas: '7',
        jenis_ujian: jenisTarget,
        tahun_pelajaran: filterTahun,
        semester: filterSemester,
        deskripsi: '',
      });
    }
    setIsEditOpen(true);
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editForm.kode_bank.trim() || !editForm.judul.trim()) {
      Swal.fire('Lengkapi Data', 'Kode Paket dan Judul Paket wajib diisi.', 'warning');
      return;
    }

    setIsSubmittingModal(true);
    try {
      const existingBank = editForm.id
        ? bankList.find((b) => String(b.id) === String(editForm.id))
        : null;
      const existingMeta = existingBank
        ? parseBankDeskripsiMeta(existingBank.deskripsi)
        : { kisiKisi: null, keyboardAman: false, soalDifficulty: null };
      const encodedDeskripsi = serializeBankDeskripsiMeta({
        catatan: editForm.deskripsi,
        kisiKisi: existingMeta.kisiKisi,
        keyboardAman: existingMeta.keyboardAman,
        soalDifficulty: existingMeta.soalDifficulty,
        paketPolicy: existingMeta.paketPolicy,
      });

      const payload = {
        kode_bank: editForm.kode_bank.trim().toUpperCase(),
        judul: editForm.judul.trim(),
        mapel_id: editForm.mapel_id ? Number(editForm.mapel_id) : null,
        tingkat_kelas: String(editForm.tingkat_kelas || '7'),
        jenis_ujian: editForm.jenis_ujian || 'PSAS',
        tahun_pelajaran: editForm.tahun_pelajaran || filterTahun,
        semester: editForm.semester || filterSemester,
        deskripsi: encodedDeskripsi,
        updated_at: new Date().toISOString(),
      };

      if (editForm.id) {
        const { error } = await supabase
          .from('cbt_bank_soal')
          .update(payload)
          .eq('id', editForm.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from('cbt_bank_soal').insert([
          {
            ...payload,
            guru_id: currentUser?.id || null,
            total_soal: 0,
            acak_soal: true,
            acak_opsi: true,
          },
        ]);
        if (error) throw error;
      }

      setIsEditOpen(false);
      Swal.fire({
        icon: 'success',
        title: editForm.id ? 'Paket Diperbarui' : 'Paket Ditambahkan',
        timer: 1600,
        showConfirmButton: false,
      });
      await fetchData(true);
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err?.message || 'Gagal menyimpan paket soal.', 'error');
    } finally {
      setIsSubmittingModal(false);
    }
  };

  const handleOpenPengaturan = (bank) => {
    const meta = parseBankDeskripsiMeta(bank.deskripsi);
    const policy = meta.paketPolicy || DEFAULT_PAKET_POLICY;
    setIsBulkPengaturan(false);
    setTargetPengaturanBank(bank);
    setPengaturanForm({
      acak_soal: bank.acak_soal !== false,
      acak_opsi: bank.acak_opsi !== false,
      wajib_dijawab: Boolean(bank.wajib_dijawab),
      mode_berkelanjutan: Boolean(bank.mode_berkelanjutan),
      skema_konversi: bank.skema_konversi || 'tanpa_konversi',
      keyboard_aman: Boolean(meta.keyboardAman),
      min_soal: policy.minSoal ?? 30,
      max_soal: policy.maxSoal ?? 40,
      jenis_soal: [...(policy.jenisSoal || DEFAULT_PAKET_POLICY.jenisSoal)],
      min_kata_esai: policy.minEsaiWords ?? 5,
    });
    setIsPengaturanOpen(true);
  };

  const handleOpenBulkPengaturan = () => {
    if (filteredBanks.length === 0) return;
    const sample = filteredBanks[0];
    const meta = parseBankDeskripsiMeta(sample.deskripsi);
    const policy = meta.paketPolicy || DEFAULT_PAKET_POLICY;
    setIsBulkPengaturan(true);
    setTargetPengaturanBank(null);
    setPengaturanForm({
      acak_soal: sample.acak_soal !== false,
      acak_opsi: sample.acak_opsi !== false,
      wajib_dijawab: Boolean(sample.wajib_dijawab),
      mode_berkelanjutan: Boolean(sample.mode_berkelanjutan),
      skema_konversi: sample.skema_konversi || 'tanpa_konversi',
      keyboard_aman: Boolean(meta.keyboardAman),
      min_soal: policy.minSoal ?? 30,
      max_soal: policy.maxSoal ?? 40,
      jenis_soal: [...(policy.jenisSoal || DEFAULT_PAKET_POLICY.jenisSoal)],
      min_kata_esai: policy.minEsaiWords ?? 5,
    });
    setIsPengaturanOpen(true);
  };

  const handleSavePengaturan = async (e) => {
    e.preventDefault();
    if (!isBulkPengaturan && !targetPengaturanBank) return;
    if (!pengaturanForm.jenis_soal || pengaturanForm.jenis_soal.length === 0) {
      Swal.fire('Jenis Soal Kosong', 'Pilih minimal 1 jenis soal yang digunakan.', 'warning');
      return;
    }

    const minVal = Math.max(0, Number(pengaturanForm.min_soal) || 0);
    const rawMax = Math.max(0, Number(pengaturanForm.max_soal) || 0);
    const maxVal = rawMax > 0 && rawMax < minVal ? minVal : rawMax;
    const nextPolicy = {
      minSoal: minVal,
      maxSoal: maxVal,
      jenisSoal: [...pengaturanForm.jenis_soal],
      minEsaiWords: Math.max(2, Math.min(50, parseInt(pengaturanForm.min_kata_esai, 10) || 5)),
    };

    const targets = isBulkPengaturan ? filteredBanks : [targetPengaturanBank];
    if (isBulkPengaturan) setIsGeneratingBulk(true);
    else setIsSubmittingModal(true);

    try {
      const nowIso = new Date().toISOString();
      const updates = targets.map((bank) => {
        const existingMeta = parseBankDeskripsiMeta(bank.deskripsi);
        const updatedDeskripsi = serializeBankDeskripsiMeta({
          catatan: existingMeta.catatan,
          kisiKisi: existingMeta.kisiKisi,
          keyboardAman: existingMeta.keyboardAman,
          soalDifficulty: existingMeta.soalDifficulty,
          paketPolicy: nextPolicy,
        });
        return supabase
          .from('cbt_bank_soal')
          .update({
            acak_soal: pengaturanForm.acak_soal,
            acak_opsi: pengaturanForm.acak_opsi,
            wajib_dijawab: pengaturanForm.wajib_dijawab,
            mode_berkelanjutan: pengaturanForm.mode_berkelanjutan,
            skema_konversi: pengaturanForm.skema_konversi,
            deskripsi: updatedDeskripsi,
            updated_at: nowIso,
          })
          .eq('id', bank.id);
      });

      const results = await Promise.all(updates);
      const firstErr = results.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;

      try {
        const targetIds = targets.map((b) => b.id);
        await supabase
          .from('cbt_jadwal_ujian')
          .update({
            acak_soal: pengaturanForm.acak_soal,
            acak_opsi: pengaturanForm.acak_opsi,
            wajib_dijawab: pengaturanForm.wajib_dijawab,
            mode_berkelanjutan: pengaturanForm.mode_berkelanjutan,
            skema_konversi: pengaturanForm.skema_konversi,
          })
          .in('bank_soal_id', targetIds);
      } catch (_) {}

      setIsPengaturanOpen(false);
      Swal.fire({
        icon: 'success',
        title: isBulkPengaturan
          ? `Pengaturan Diterapkan ke ${targets.length} Paket`
          : 'Pengaturan Disimpan',
        timer: 1800,
        showConfirmButton: false,
      });
      await fetchData(true);
    } catch (err) {
      Swal.fire('Gagal Menyimpan', err?.message || 'Gagal menyimpan pengaturan paket.', 'error');
    } finally {
      setIsSubmittingModal(false);
      setIsGeneratingBulk(false);
    }
  };

  const handleBulkDeleteFiltered = async () => {
    if (!canManagePaket || filteredBanks.length === 0) return;
    const res = await Swal.fire({
      title: `Hapus Semua (${filteredBanks.length} Paket)?`,
      html: `Seluruh <b>${filteredBanks.length} paket soal</b> yang tampil pada filter aktif beserta semua butir soal &amp; gambarnya akan dihapus permanen!`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Semua',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#DC2626',
    });
    if (!res.isConfirmed) return;

    setIsGeneratingBulk(true);
    try {
      const ids = filteredBanks.map((b) => b.id);
      const { data: soalInBanks } = await supabase
        .from('cbt_soal')
        .select('gambar_url, opsi_jawaban')
        .in('bank_soal_id', ids);

      const assetUrls = (soalInBanks || []).flatMap((item) => collectSoalImageUrls(item));
      const { error: delSoalErr } = await supabase.from('cbt_soal').delete().in('bank_soal_id', ids);
      if (delSoalErr) throw delSoalErr;

      const { error } = await supabase.from('cbt_bank_soal').delete().in('id', ids);
      if (error) throw error;

      if (assetUrls.length > 0) {
        await removeCbtAssetUrls(supabase, assetUrls);
      }

      Swal.fire({
        icon: 'success',
        title: `${ids.length} Paket Dihapus`,
        timer: 1800,
        showConfirmButton: false,
      });
      await fetchData(true);
    } catch (err) {
      Swal.fire('Gagal Menghapus', err?.message || 'Tidak dapat menghapus paket soal.', 'error');
    } finally {
      setIsGeneratingBulk(false);
    }
  };

  const handleDeleteBank = async (bank) => {
    const res = await Swal.fire({
      title: 'Hapus Paket Soal?',
      html: `Paket <b>${bank.judul}</b> beserta seluruh butir soal &amp; gambarnya akan dihapus permanen.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Ya, Hapus Paket',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#DC2626',
    });
    if (!res.isConfirmed) return;

    setDeletingBankId(bank.id);
    try {
      const { data: soalInBank } = await supabase
        .from('cbt_soal')
        .select('gambar_url, opsi_jawaban')
        .eq('bank_soal_id', bank.id);

      const assetUrls = (soalInBank || []).flatMap((item) => collectSoalImageUrls(item));
      const { error: delSoalErr } = await supabase
        .from('cbt_soal')
        .delete()
        .eq('bank_soal_id', bank.id);
      if (delSoalErr) throw delSoalErr;

      const { error } = await supabase.from('cbt_bank_soal').delete().eq('id', bank.id);
      if (error) throw error;

      if (assetUrls.length > 0) {
        await removeCbtAssetUrls(supabase, assetUrls);
      }

      Swal.fire({
        icon: 'success',
        title: 'Paket Terhapus',
        timer: 1600,
        showConfirmButton: false,
      });
      await fetchData(true);
    } catch (err) {
      Swal.fire('Gagal Menghapus', err?.message || 'Tidak dapat menghapus paket soal.', 'error');
    } finally {
      setDeletingBankId(null);
    }
  };

  const handleOpenPrintPackages = async (targetBanks = []) => {
    const validTargets = (Array.isArray(targetBanks) ? targetBanks : []).filter(Boolean);
    if (validTargets.length === 0) return;

    setIsPrintModalOpen(true);
    setIsLoadingPrint(true);
    setPrintItems([]);

    try {
      const bankIds = validTargets.map((b) => b.id);
      const CHUNK_SIZE = 20;
      const chunks = [];
      for (let i = 0; i < bankIds.length; i += CHUNK_SIZE) {
        chunks.push(bankIds.slice(i, i + CHUNK_SIZE));
      }

      const responses = await Promise.all(
        chunks.map((ids) =>
          supabase
            .from('cbt_soal')
            .select('bank_soal_id, jenis_soal')
            .in('bank_soal_id', ids)
        )
      );

      const firstErr = responses.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;

      const countsByBank = new Map();
      responses.forEach((res) => {
        (res.data || []).forEach((row) => {
          const k = String(row.bank_soal_id);
          if (!countsByBank.has(k)) {
            countsByBank.set(k, { pg: 0, isian: 0, esai: 0 });
          }
          const jenis = normalizeJenisSoal(row.jenis_soal);
          countsByBank.get(k)[jenis] += 1;
        });
      });

      const prepared = validTargets.map((bank) => {
        const mapelInfo = mapelUrutanMap.get(Number(bank.mapel_id)) || bank.data_mapel;
        return {
          bank,
          mapelName: mapelInfo?.nama_mapel || '-',
          counts: countsByBank.get(String(bank.id)) || { pg: 0, isian: 0, esai: 0 },
        };
      });
      setPrintItems(prepared);
    } catch (err) {
      setIsPrintModalOpen(false);
      Swal.fire(
        'Gagal Menyiapkan Cetak',
        err?.message || 'Tidak dapat memuat data paket soal untuk dicetak.',
        'error'
      );
    } finally {
      setIsLoadingPrint(false);
    }
  };

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 15mm 15mm 18mm 15mm;
            @bottom-center {
              content: "Halaman " counter(page) " dari " counter(pages);
              font-family: Calibri, Arial, sans-serif;
              font-size: 8.5pt;
              color: #475569;
            }
          }
          body {
            background: #ffffff !important;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
        }
      `}</style>
      <div className="min-h-screen pb-12 print:hidden">
      {/* Centered Floating Overlay khusus proses berat Generate Massal */}
      {isGeneratingBulk && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="bg-white rounded-2xl shadow-2xl border border-gray-200 px-6 py-5 max-w-[380px] w-full flex items-center gap-4">
            <Loader2 size={24} className="text-primary animate-spin shrink-0" />
            <div>
              <p className="text-sm font-bold text-gray-900">Menggenerate Paket Soal...</p>
              <p className="text-xs text-gray-500 mt-0.5">
                Menyusun paket sesuai urutan mata pelajaran di database
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Sticky Page Header (Standar SMP IT HM 4B + useStickyPageHeader) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 sm:gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Layers size={20} />
            </div>
            <div className="min-w-0">
              <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                Paket Soal Ujian
              </h2>
              <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                Generate &amp; kelola paket soal sesuai mata pelajaran bernomor urut
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => fetchData(true)}
              disabled={isRefreshing || isInitialLoading}
              aria-busy={isRefreshing}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 bg-white text-gray-700 text-xs font-bold hover:bg-gray-50 transition cursor-pointer disabled:opacity-50"
            >
              <RefreshCw size={14} className={isRefreshing ? 'animate-spin' : ''} />
              <span>Muat Ulang</span>
            </button>
            {filteredBanks.length > 0 && (
              <button
                type="button"
                onClick={() => handleOpenPrintPackages(filteredBanks)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl border border-gray-200 bg-white hover:bg-gray-50 text-primary text-xs font-bold transition cursor-pointer"
              >
                <Printer size={14} />
                <span>Cetak Semua ({filteredBanks.length})</span>
              </button>
            )}
            {canManagePaket && (
              <>
                <button
                  type="button"
                  onClick={() => handleOpenEditModal(null)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primaryContainer hover:bg-indigo-100 text-primary border border-indigo-200 text-xs font-bold transition cursor-pointer"
                >
                  <Plus size={14} />
                  <span>Tambah Manual</span>
                </button>
                <button
                  type="button"
                  onClick={handleOpenGenerateModal}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white text-xs font-bold shadow-sm transition cursor-pointer"
                >
                  <Sparkles size={14} />
                  <span>Generate Paket</span>
                </button>
              </>
            )}
          </div>
        </div>
      </header>

      {/* 4 Kartu Metrik KPI Seragam Putih (Standar SMP IT HM 4C) */}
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
            <p className="text-xs text-gray-500 mt-0.5">Sesuai filter aktif</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Mapel Bernomor Urut
            </p>
            <p className="text-2xl font-extrabold text-gray-900 tabular-nums mt-1">
              {kpiStats.mapelUrut}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Siap digenerate panitia</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Sudah Terisi Butir
            </p>
            <p className="text-2xl font-extrabold text-emerald-700 tabular-nums mt-1">
              {kpiStats.terisi}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">Memiliki minimal 1 soal</p>
          </div>
          <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-sm">
            <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
              Belum Terisi Soal
            </p>
            <p
              className={`text-2xl font-extrabold tabular-nums mt-1 ${
                kpiStats.kosong > 0 ? 'text-amber-700' : 'text-emerald-700'
              }`}
            >
              {kpiStats.kosong}
            </p>
            <p className="text-xs text-gray-500 mt-0.5">
              {kpiStats.kosong > 0 ? 'Perlu diisi guru mapel' : 'Seluruh paket terisi'}
            </p>
          </div>
        </div>
      )}

      {/* Panel Filter Terpadu (Standar SMP IT HM 4C) */}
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
          <div className="lg:col-span-2 flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <label className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5">
                Cari Paket / Mapel
              </label>
              <div className="relative flex items-center">
                <Search size={14} className="absolute left-3 text-gray-400 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Cari kode paket atau mata pelajaran..."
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
                <span>Reset</span>
              </button>
            )}
          </div>
        </div>

        {/* Bar Aksi Massal untuk Semua Paket Terfilter */}
        {filteredBanks.length > 0 && (
          <div className="mt-3 pt-3 border-t border-gray-100 flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-gray-500">
              Aksi massal untuk <strong className="text-gray-800">{filteredBanks.length} paket soal</strong> yang tampil:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenPrintPackages(filteredBanks)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-gray-50 text-primary border border-gray-200 text-xs font-bold transition cursor-pointer"
              >
                <Printer size={14} />
                <span>Cetak Semua ({filteredBanks.length})</span>
              </button>
              {canManagePaket && (
                <>
                  <button
                    type="button"
                    onClick={handleOpenBulkPengaturan}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primaryContainer hover:bg-indigo-100 text-primary border border-indigo-200 text-xs font-bold transition cursor-pointer"
                  >
                    <Settings size={14} />
                    <span>Pengaturan Semua ({filteredBanks.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkDeleteFiltered}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 border border-red-200 text-xs font-bold transition cursor-pointer"
                  >
                    <Trash2 size={14} />
                    <span>Hapus Semua ({filteredBanks.length})</span>
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Tabel Daftar Paket Soal (Standar SMP IT HM 4G: overflow-clip + .sticky-page-thead + border-separate) */}
      {isInitialLoading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-4 space-y-3 shadow-sm">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-12 rounded-xl bg-gray-200 animate-pulse" />
          ))}
        </div>
      ) : filteredBanks.length === 0 ? (
        <div className="bg-white rounded-2xl border border-dashed border-gray-300 p-12 text-center shadow-sm">
          <Layers className="w-11 h-11 text-gray-300 mx-auto mb-3" />
          <h3 className="text-sm font-bold text-gray-800">Belum Ada Paket Soal</h3>
          <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
            {canManagePaket
              ? 'Klik tombol "Generate Paket" di kanan atas untuk membuat paket soal otomatis sesuai mata pelajaran yang memiliki nomor urut.'
              : 'Belum ada paket soal yang dibuat panitia untuk periode dan filter ini.'}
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
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-16">
                  Urut
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40">
                  Paket Soal &amp; Mata Pelajaran
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-24">
                  Tingkat
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-48">
                  Progres Butir Soal
                </th>
                <th className="py-3 px-3 text-left text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-56">
                  Pengaturan
                </th>
                <th className="py-3 px-3 text-center text-[11px] font-bold uppercase tracking-wider border-b border-indigo-900/40 w-72">
                  Aksi
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {filteredBanks.map((bank, idx) => {
                const mapelInfo = mapelUrutanMap.get(Number(bank.mapel_id)) || bank.data_mapel;
                const bankKkm = extractKkmAkademik(mapelInfo?.kkm_mapel, DEFAULT_CBT_KKM);
                const bankMeta = parseBankDeskripsiMeta(bank.deskripsi);
                const policy = bankMeta.paketPolicy || DEFAULT_PAKET_POLICY;
                const totalSoal = Number(bank.total_soal || 0);
                const targetMin = Number(policy.minSoal || 0) || Number(policy.maxSoal || 0) || 40;
                const targetMax = Number(policy.maxSoal || 0);
                const progressPct = Math.min(100, Math.round((totalSoal / Math.max(1, targetMin)) * 100));
                const isOverMax = targetMax > 0 && totalSoal > targetMax;
                const isComplete = totalSoal >= targetMin && !isOverMax;
                const isDeletingThis = deletingBankId === bank.id;
                return (
                  <tr
                    key={bank.id}
                    className={`${idx % 2 === 1 ? 'bg-slate-50/50' : 'bg-white'} hover:bg-primaryContainer/35 transition`}
                  >
                    <td className="py-3 px-3 text-center font-bold text-gray-500 border-b border-gray-100 tabular-nums">
                      {idx + 1}
                    </td>
                    <td className="py-3 px-3 text-center border-b border-gray-100">
                      <span className="inline-flex items-center justify-center px-2 py-0.5 rounded-full bg-gray-100 text-gray-700 font-bold text-[11px] tabular-nums">
                        {mapelInfo?.urutan ?? '-'}
                      </span>
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100 min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5 mb-1">
                        <span className="px-2 py-0.5 rounded-md bg-primary text-white font-mono font-bold text-[10px]">
                          {bank.kode_bank}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-primaryContainer text-primary font-bold text-[10px]">
                          {bank.jenis_ujian || 'CBT'}
                        </span>
                        <span className="text-[11px] font-bold text-gray-600">
                          {mapelInfo?.nama_mapel || '-'}
                        </span>
                      </div>
                      <p className="font-bold text-gray-900 leading-snug">{bank.judul}</p>
                    </td>
                    <td className="py-3 px-3 text-center border-b border-gray-100">
                      <span className="inline-flex px-2.5 py-1 rounded-full bg-primaryContainer text-primary font-bold text-[11px]">
                        Kelas {bank.tingkat_kelas || '-'}
                      </span>
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                          <span className="font-bold text-gray-800">
                            {totalSoal} / {targetMin}
                            {targetMax > targetMin ? `–${targetMax}` : ''} soal
                          </span>
                          <span
                            className={`font-extrabold ${
                              isOverMax
                                ? 'text-amber-700'
                                : isComplete
                                ? 'text-emerald-700'
                                : totalSoal > 0
                                ? 'text-primary'
                                : 'text-gray-400'
                            }`}
                          >
                            {progressPct}%
                          </span>
                        </div>
                        <div className="w-full h-2 rounded-full bg-gray-100 overflow-hidden">
                          <div
                            className={`h-full rounded-full transition-all ${
                              isOverMax
                                ? 'bg-amber-500'
                                : isComplete
                                ? 'bg-emerald-600'
                                : 'bg-primary'
                            }`}
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-1 text-[10px]">
                          {(policy.jenisSoal || DEFAULT_PAKET_POLICY.jenisSoal).map((jId) => {
                            const found = JENIS_SOAL_OPTIONS.find((o) => o.id === jId);
                            return (
                              <span
                                key={jId}
                                className="px-1.5 py-0.5 rounded bg-gray-100 text-gray-600 font-semibold"
                              >
                                {found?.short || jId}
                              </span>
                            );
                          })}
                          {isOverMax && (
                            <span className="text-amber-700 font-bold">Melebihi maks</span>
                          )}
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100">
                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            bank.acak_soal !== false
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {bank.acak_soal !== false ? 'Acak Soal' : 'Soal Urut'}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold ${
                            bank.acak_opsi !== false
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-gray-100 text-gray-600'
                          }`}
                        >
                          {bank.acak_opsi !== false ? 'Acak Opsi' : 'Opsi Urut'}
                        </span>
                        <span className="px-2 py-0.5 rounded-full font-bold bg-primaryContainer text-primary">
                          {getSkemaKonversiLabel(bank.skema_konversi, bankKkm)}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100">
                      <div className="flex flex-wrap items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(
                              `/cbt/bank-soal?bankId=${bank.id}&mapelId=${bank.mapel_id || ''}&tingkat=${bank.tingkat_kelas || ''}&jenisUjian=${bank.jenis_ujian || ''}`
                            )
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-primaryContainer hover:bg-indigo-100 text-primary font-bold text-[11px] transition cursor-pointer"
                          title="Buka Butir Soal"
                        >
                          <BookOpen size={13} />
                          <span>Butir</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenPrintPackages([bank])}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] transition cursor-pointer"
                          title="Cetak Paket Soal (A4)"
                        >
                          <Printer size={13} />
                          <span>Cetak</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenPengaturan(bank)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold text-[11px] transition cursor-pointer"
                          title="Pengaturan Paket Soal"
                        >
                          <Settings size={13} />
                          <span>Pengaturan</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(bank)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 font-bold text-[11px] transition cursor-pointer"
                          title="Edit Paket Soal"
                        >
                          <Edit3 size={13} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          disabled={isDeletingThis}
                          onClick={() => handleDeleteBank(bank)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-red-50 hover:bg-red-100 text-red-700 font-bold text-[11px] transition cursor-pointer disabled:opacity-50"
                          title="Hapus Paket Soal"
                        >
                          {isDeletingThis ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Trash2 size={13} />
                          )}
                          <span>{isDeletingThis ? 'Menghapus...' : 'Hapus'}</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* MODAL GENERATE PAKET SOAL OTOMATIS */}
      {isGenerateOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isGeneratingBulk && setIsGenerateOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-primary text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Sparkles size={18} />
                <div>
                  <h3 className="text-sm font-bold">Generate Paket Soal Otomatis</h3>
                  <p className="text-[11px] text-indigo-200">
                    Pilih periode, jenis ujian, tingkat, &amp; mapel secara mandiri
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isGeneratingBulk}
                onClick={() => setIsGenerateOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/20 cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto text-xs">
              {/* Periode & Jenis Ujian Mandiri */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Tahun Pelajaran *</label>
                  <select
                    value={genTahun}
                    onChange={(e) => setGenTahun(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    {daftarTahun.map((tp) => (
                      <option key={tp} value={tp}>{tp}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Semester *</label>
                  <select
                    value={genSemester}
                    onChange={(e) => setGenSemester(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Jenis Ujian *</label>
                  <select
                    value={genJenis}
                    onChange={(e) => setGenJenis(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    {JENIS_OPTIONS.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-2">
                  Pilih Tingkat Kelas
                </label>
                <div className="flex flex-wrap gap-2">
                  {TINGKAT_OPTIONS.map((tk) => {
                    const checked = genTingkat.includes(tk);
                    return (
                      <button
                        key={tk}
                        type="button"
                        onClick={() =>
                          setGenTingkat((prev) =>
                            prev.includes(tk) ? prev.filter((x) => x !== tk) : [...prev, tk]
                          )
                        }
                        className={`px-4 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                          checked
                            ? 'bg-primary text-white border-primary'
                            : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                        }`}
                      >
                        Kelas {tk}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <label className="text-xs font-bold text-gray-700">
                    2. Mata Pelajaran Bernomor Urut ({genSelectedMapelIds.length}/{orderedMapels.length})
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setGenSelectedMapelIds(
                        genSelectedMapelIds.length === orderedMapels.length
                          ? []
                          : orderedMapels.map((m) => Number(m.id))
                      )
                    }
                    className="text-xs font-bold text-primary hover:underline cursor-pointer"
                  >
                    {genSelectedMapelIds.length === orderedMapels.length ? 'Kosongkan' : 'Pilih Semua'}
                  </button>
                </div>

                {orderedMapels.length === 0 ? (
                  <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                    <AlertCircle size={16} />
                    <span>Belum ada mata pelajaran yang memiliki nomor urut di halaman Mata Pelajaran.</span>
                  </div>
                ) : (
                  <div className="max-h-60 overflow-y-auto border border-gray-200 rounded-xl divide-y divide-gray-100">
                    {orderedMapels.map((m) => {
                      const checked = genSelectedMapelIds.includes(Number(m.id));
                      return (
                        <label
                          key={m.id}
                          className="flex items-center gap-2.5 px-3 py-2.5 text-xs hover:bg-gray-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) =>
                              setGenSelectedMapelIds((prev) =>
                                e.target.checked
                                  ? [...prev, Number(m.id)]
                                  : prev.filter((id) => id !== Number(m.id))
                              )
                            }
                            className="accent-[#1E257F]"
                          />
                          <span className="w-8 text-center px-1.5 py-0.5 rounded-full bg-gray-100 text-gray-700 font-bold text-[10px]">
                            #{m.urutan}
                          </span>
                          <span className="font-semibold text-gray-800">{m.nama_mapel}</span>
                        </label>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            <div className="p-4 border-t border-gray-100 flex justify-end gap-2">
              <button
                type="button"
                disabled={isGeneratingBulk}
                onClick={() => setIsGenerateOpen(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-gray-600 hover:bg-gray-100 cursor-pointer disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={handleExecuteGenerate}
                disabled={isGeneratingBulk || orderedMapels.length === 0}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                {isGeneratingBulk ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                <span>{isGeneratingBulk ? 'Menggenerate...' : 'Generate Sekarang'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL EDIT / TAMBAH PAKET SOAL */}
      {isEditOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isSubmittingModal && setIsEditOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-primary text-white flex items-center justify-between">
              <h3 className="text-sm font-bold">
                {editForm.id ? 'Edit Paket Soal' : 'Tambah Paket Soal Manual'}
              </h3>
              <button
                type="button"
                disabled={isSubmittingModal}
                onClick={() => setIsEditOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/20 cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Jenis Ujian *</label>
                  <select
                    value={editForm.jenis_ujian}
                    disabled={isSubmittingModal}
                    onChange={(e) => updateEditFormAutoMeta({ jenis_ujian: e.target.value })}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    {JENIS_OPTIONS.map((j) => (
                      <option key={j} value={j}>{j}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Tingkat Kelas *</label>
                  <select
                    value={editForm.tingkat_kelas}
                    disabled={isSubmittingModal}
                    onChange={(e) => updateEditFormAutoMeta({ tingkat_kelas: e.target.value })}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    {TINGKAT_OPTIONS.map((t) => (
                      <option key={t} value={t}>Kelas {t}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Tahun Pelajaran</label>
                  <select
                    value={editForm.tahun_pelajaran}
                    disabled={isSubmittingModal}
                    onChange={(e) => updateEditFormAutoMeta({ tahun_pelajaran: e.target.value })}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    {daftarTahun.map((tp) => (
                      <option key={tp} value={tp}>{tp}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-gray-700 mb-1.5">Semester</label>
                  <select
                    value={editForm.semester}
                    disabled={isSubmittingModal}
                    onChange={(e) => updateEditFormAutoMeta({ semester: e.target.value })}
                    className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">Mata Pelajaran *</label>
                <select
                  value={editForm.mapel_id}
                  disabled={isSubmittingModal}
                  onChange={(e) => updateEditFormAutoMeta({ mapel_id: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                >
                  <option value="">-- Pilih Mata Pelajaran --</option>
                  {mapelList.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.urutan ? `[#${m.urutan}] ` : ''}{m.nama_mapel}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">Kode Paket *</label>
                <input
                  type="text"
                  disabled={isSubmittingModal}
                  value={editForm.kode_bank}
                  onChange={(e) => setEditForm({ ...editForm, kode_bank: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none font-mono font-bold uppercase"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">Judul Paket Soal *</label>
                <input
                  type="text"
                  disabled={isSubmittingModal}
                  value={editForm.judul}
                  onChange={(e) => setEditForm({ ...editForm, judul: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none font-semibold"
                />
              </div>

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">Catatan (Opsional)</label>
                <textarea
                  rows={2}
                  disabled={isSubmittingModal}
                  value={editForm.deskripsi}
                  onChange={(e) => setEditForm({ ...editForm, deskripsi: e.target.value })}
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                />
              </div>

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmittingModal}
                  onClick={() => setIsEditOpen(false)}
                  className="px-4 py-2.5 rounded-xl font-bold text-gray-600 hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {isSubmittingModal && <Loader2 size={14} className="animate-spin" />}
                  <span>{isSubmittingModal ? 'Menyimpan...' : 'Simpan Paket'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL PENGATURAN PAKET SOAL (TUNGGAL & MASSAL) */}
      {isPengaturanOpen && (isBulkPengaturan || targetPengaturanBank) && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !isSubmittingModal && !isGeneratingBulk && setIsPengaturanOpen(false)}
        >
          <div
            className="bg-white rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 bg-primary text-white flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h3 className="text-sm font-bold flex items-center gap-2">
                  <Settings size={16} />
                  {isBulkPengaturan
                    ? `Pengaturan Semua Paket (${filteredBanks.length} Paket)`
                    : 'Pengaturan Paket Soal'}
                </h3>
                <p className="text-[11px] text-indigo-200 truncate max-w-sm mt-0.5">
                  {isBulkPengaturan
                    ? 'Akan diterapkan serentak ke semua paket soal yang tampil pada filter aktif'
                    : targetPengaturanBank?.judul}
                </p>
              </div>
              <button
                type="button"
                disabled={isSubmittingModal || isGeneratingBulk}
                onClick={() => setIsPengaturanOpen(false)}
                className="p-1.5 rounded-xl hover:bg-white/20 cursor-pointer disabled:opacity-40"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSavePengaturan} className="p-5 space-y-3.5 text-xs overflow-y-auto">
              {/* Batas Minimal & Maksimal Butir Soal */}
              <div className="grid grid-cols-2 gap-3 p-3 rounded-xl bg-primaryContainer/50 border border-indigo-100">
                <div>
                  <label className="block font-bold text-primary mb-1.5">
                    Minimal Butir Soal
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    disabled={isSubmittingModal || isGeneratingBulk}
                    value={pengaturanForm.min_soal}
                    onChange={(e) =>
                      setPengaturanForm({ ...pengaturanForm, min_soal: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 border border-indigo-200 rounded-xl bg-white font-bold text-gray-900 focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block font-bold text-primary mb-1.5">
                    Maksimal Butir Soal
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={200}
                    disabled={isSubmittingModal || isGeneratingBulk}
                    value={pengaturanForm.max_soal}
                    onChange={(e) =>
                      setPengaturanForm({ ...pengaturanForm, max_soal: Number(e.target.value) || 0 })
                    }
                    className="w-full px-3 py-2 border border-indigo-200 rounded-xl bg-white font-bold text-gray-900 focus:ring-2 focus:ring-primary outline-none"
                  />
                </div>
              </div>

              {/* Jenis Soal yang Digunakan */}
              <div>
                <label className="block font-bold text-gray-700 mb-1.5">
                  Jenis Soal yang Digunakan
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {JENIS_SOAL_OPTIONS.map((opt) => {
                    const checked = (pengaturanForm.jenis_soal || []).includes(opt.id);
                    return (
                      <label
                        key={opt.id}
                        className={`flex items-center gap-2 px-3 py-2.5 rounded-xl border font-bold cursor-pointer transition ${
                          checked
                            ? 'bg-primaryContainer border-primary text-primary'
                            : 'bg-gray-50 border-gray-200 text-gray-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          disabled={isSubmittingModal || isGeneratingBulk}
                          checked={checked}
                          onChange={(e) =>
                            setPengaturanForm((prev) => ({
                              ...prev,
                              jenis_soal: e.target.checked
                                ? [...(prev.jenis_soal || []), opt.id]
                                : (prev.jenis_soal || []).filter((id) => id !== opt.id),
                            }))
                          }
                          className="accent-[#1E257F]"
                        />
                        <span className="text-[11px] leading-tight">{opt.label}</span>
                      </label>
                    );
                  })}
                </div>

                {/* Batas Kata Jawaban (Ketat) */}
                <div className="pt-2 border-t border-indigo-100 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-bold text-primary">
                      Minimal Kata Jawaban Esai (Ketat)
                    </div>
                    <p className="text-[10.5px] text-gray-600 mt-0.5">
                      Jawaban Singkat otomatis maks.{' '}
                      <strong>{Math.max(1, (parseInt(pengaturanForm.min_kata_esai, 10) || 5) - 1)} kata</strong> • Esai min.{' '}
                      <strong>{Math.max(2, parseInt(pengaturanForm.min_kata_esai, 10) || 5)} kata</strong>
                    </p>
                  </div>
                  <input
                    type="number"
                    min="2"
                    max="50"
                    value={pengaturanForm.min_kata_esai}
                    onChange={(e) =>
                      setPengaturanForm((prev) => ({ ...prev, min_kata_esai: e.target.value }))
                    }
                    className="w-20 px-2.5 py-1.5 border border-indigo-200 rounded-xl bg-white font-bold text-center outline-none focus:ring-2 focus:ring-primary shrink-0"
                  />
                </div>
              </div>

              {[
                { key: 'acak_soal', label: 'Acak Urutan Soal' },
                { key: 'acak_opsi', label: 'Acak Urutan Opsi Jawaban (A–D)' },
                { key: 'wajib_dijawab', label: 'Wajib Jawab Semua Soal Sebelum Selesai' },
                { key: 'mode_berkelanjutan', label: 'Mode Berkelanjutan (Linear)' },
              ].map((item) => (
                <label
                  key={item.key}
                  className="flex items-center justify-between p-3 rounded-xl bg-gray-50 border border-gray-200 cursor-pointer"
                >
                  <span className="font-bold text-gray-700">{item.label}</span>
                  <input
                    type="checkbox"
                    disabled={isSubmittingModal || isGeneratingBulk}
                    checked={Boolean(pengaturanForm[item.key])}
                    onChange={(e) =>
                      setPengaturanForm((prev) => ({ ...prev, [item.key]: e.target.checked }))
                    }
                    className="w-4 h-4 accent-[#1E257F]"
                  />
                </label>
              ))}

              <div>
                <label className="block font-bold text-gray-700 mb-1.5">Skema Konversi Nilai</label>
                <select
                  disabled={isSubmittingModal || isGeneratingBulk}
                  value={pengaturanForm.skema_konversi}
                  onChange={(e) =>
                    setPengaturanForm({ ...pengaturanForm, skema_konversi: e.target.value })
                  }
                  className="w-full px-3 py-2.5 border border-gray-200 rounded-xl bg-gray-50 font-semibold focus:bg-white focus:ring-2 focus:ring-primary outline-none"
                >
                  <option value="tanpa_konversi">Tanpa Konversi (Nilai Murni 0–100)</option>
                  <option value="kompres_kkm">Kompres ke KKM</option>
                  <option value="katrol_kkm">Katrol Minimum KKM</option>
                </select>
              </div>

              <div className="pt-3 border-t border-gray-100 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isSubmittingModal || isGeneratingBulk}
                  onClick={() => setIsPengaturanOpen(false)}
                  className="px-4 py-2.5 rounded-xl font-bold text-gray-600 hover:bg-gray-100 cursor-pointer disabled:opacity-50"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingModal || isGeneratingBulk}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-primary hover:bg-indigo-900 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {(isSubmittingModal || isGeneratingBulk) && <Loader2 size={14} className="animate-spin" />}
                  <span>
                    {isSubmittingModal || isGeneratingBulk
                      ? 'Menyimpan...'
                      : isBulkPengaturan
                      ? `Terapkan ke ${filteredBanks.length} Paket`
                      : 'Simpan Pengaturan'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <CbtPaketSoalPrintModal
        isOpen={isPrintModalOpen}
        isLoading={isLoadingPrint}
        items={printItems}
        onPrint={() => window.print()}
        onClose={() => setIsPrintModalOpen(false)}
      />
    </div>

    {/* Container Cetak A4 Khusus Kotak Paket Soal (`@media print`) */}
    {printItems.length > 0 && (
      <div className="hidden print:block">
        <CbtPaketSoalPrintSheet items={printItems} />
      </div>
    )}
    </>
  );
}
