import { useState, useEffect, useMemo } from 'react';
import {
  FileBadge,
  Printer,
  Save,
  RefreshCw,
  Users,
  Loader2,
  AlertTriangle,
  Wand2,
} from 'lucide-react';
import Swal from 'sweetalert2';
import { supabase } from '../../services/supabaseClient';
import KopSurat from '../../components/KopSurat';
import { useStickyPageHeader } from '../../hooks/useStickyPageHeader';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import { getLocalDate } from '../../utils/dateUtils';

const BASE_JENIS_UJIAN_OPTIONS = [
  { value: 'PSTS', label: 'PSTS (Penilaian Sumatif Tengah Semester)' },
  { value: 'PSAS', label: 'PSAS (Penilaian Sumatif Akhir Semester)' },
  { value: 'PSAT', label: 'PSAT (Penilaian Sumatif Akhir Tahun)' },
  { value: 'PSAJ', label: 'PSAJ (Penilaian Sumatif Akhir Jenjang)' },
];

const formatNomorSk = (nomorUrut, year, code = 'SK-PAN') => {
  const padded = String(nomorUrut || 1).padStart(3, '0');
  return `421.3/${padded}/SMP-HM/${code}/${year}`;
};

const formatTanggalIndo = (dateStr) => {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
};

const getJenisUjianFullTitle = (val) => {
  const found = BASE_JENIS_UJIAN_OPTIONS.find(
    (j) => j.value.toUpperCase() === String(val || '').toUpperCase()
  );
  return found ? found.label : val;
};

export default function CbtSkPanitia() {
  const stickyHeaderRef = useStickyPageHeader();

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState(defaultSemester);
  const [filterJenis, setFilterJenis] = useState(defaultSemester === 'Genap' ? 'PSAT' : 'PSAS');

  const [dataLembaga, setDataLembaga] = useState(null);
  const [guruList, setGuruList] = useState([]);
  const [dbJenisList, setDbJenisList] = useState([]);
  const [nextNomorUrut, setNextNomorUrut] = useState(1);
  const [jabatanDefaults, setJabatanDefaults] = useState({
    ketuaId: '',
    ketuaNama: '',
    sekretarisId: '',
    sekretarisNama: '',
    bendaharaId: '',
    bendaharaNama: '',
  });
  const [canEdit, setCanEdit] = useState(false);

  const [skRecordId, setSkRecordId] = useState(null);
  const [skStatus, setSkStatus] = useState('aktif'); // 'aktif' | 'diberhentikan'
  const [activeDocTab, setActiveDocTab] = useState('pengangkatan'); // 'pengangkatan' | 'pemberhentian'
  const [tableMissing, setTableMissing] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingSk, setIsLoadingSk] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  const todayStr = useMemo(() => getLocalDate(), []);
  const [form, setForm] = useState({
    nomor_sk: '',
    tanggal_sk: todayStr,
    ketua_guru_id: '',
    ketua_nama: '',
    sekretaris_guru_id: '',
    sekretaris_nama: '',
    bendahara_guru_id: '',
    bendahara_nama: '',
    catatan_tambahan: '',
    nomor_sk_pemberhentian: '',
    tanggal_pemberhentian: todayStr,
    catatan_pemberhentian: '',
  });

  const jenisUjianOptions = useMemo(() => {
    const map = new Map();
    BASE_JENIS_UJIAN_OPTIONS.forEach((opt) => map.set(opt.value.toUpperCase(), opt));
    dbJenisList.forEach((raw) => {
      const clean = String(raw || '').trim();
      if (!clean) return;
      const key = clean.toUpperCase();
      if (!map.has(key)) {
        map.set(key, { value: clean, label: clean });
      }
    });
    return Array.from(map.values());
  }, [dbJenisList]);

  const fetchNextNomorSurat = async (dateStr, code = 'SK-PAN') => {
    const d = dateStr ? new Date(`${dateStr}T00:00:00`) : new Date();
    const year = Number.isNaN(d.getTime()) ? new Date().getFullYear() : d.getFullYear();
    try {
      const { data } = await supabase
        .from('data_surat')
        .select('nomor_urut')
        .eq('tahun', year)
        .not('nomor_urut', 'is', null)
        .order('nomor_urut', { ascending: false })
        .limit(1);
      const nextNum = data && data.length > 0 && data[0].nomor_urut ? Number(data[0].nomor_urut) + 1 : 1;
      setNextNomorUrut(nextNum);
      return { nextNum, formatted: formatNomorSk(nextNum, year, code) };
    } catch {
      return { nextNum: 1, formatted: formatNomorSk(1, year, code) };
    }
  };

  // 1. Muat master lembaga, daftar guru aktif, default jabatan panitia, jenis ujian dari DB, dan hak edit
  useEffect(() => {
    const initMaster = async () => {
      setIsInitialLoading(true);
      try {
        const userSession = localStorage.getItem('user_guru');
        const userObj = userSession ? JSON.parse(userSession) : null;
        const storedPerms = localStorage.getItem('user_permissions');
        const permissions = storedPerms ? JSON.parse(storedPerms) : [];
        const storedRoles = localStorage.getItem('user_roles');
        const userRoles = storedRoles ? JSON.parse(storedRoles) : [];

        const isEditor =
          userObj?.role === 'admin' ||
          permissions.includes('*') ||
          userRoles.some((r) => {
            const lower = String(r || '').toLowerCase();
            return (
              lower.includes('kepala sekolah') ||
              lower.includes('kepsek') ||
              lower.includes('operator') ||
              lower.includes('admin') ||
              lower.includes('waka') ||
              lower.includes('kurikulum') ||
              lower.includes('ketua panitia')
            );
          });
        setCanEdit(isEditor);

        const [lembagaRes, guruRes, jabatanRes, sopJenisRes, jadwalJenisRes] = await Promise.all([
          supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
          supabase
            .from('data_guru')
            .select('id, nama, nip, nik, tanggal_keluar')
            .is('tanggal_keluar', null)
            .order('nama', { ascending: true }),
          supabase
            .from('jabatan_guru')
            .select('guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3'),
          supabase
            .from('cbt_sop_persetujuan')
            .select('jenis_ujian')
            .order('created_at', { ascending: false })
            .limit(10),
          supabase
            .from('cbt_jadwal_ujian')
            .select('jenis_ujian')
            .limit(50),
        ]);

        if (lembagaRes.data) setDataLembaga(lembagaRes.data);
        if (guruRes.error) console.error('Gagal muat data_guru:', guruRes.error);

        const activeGurus = guruRes.data || [];
        setGuruList(activeGurus);

        const jenisFromDb = [
          ...(sopJenisRes.data || []).map((r) => r.jenis_ujian),
          ...(jadwalJenisRes.data || []).map((r) => r.jenis_ujian),
        ].filter(Boolean);
        setDbJenisList(Array.from(new Set(jenisFromDb)));

        const latestSopJenis = sopJenisRes.data?.[0]?.jenis_ujian;
        if (latestSopJenis) {
          setFilterJenis(String(latestSopJenis).trim());
        }

        const guruMap = new Map(activeGurus.map((g) => [String(g.id), g]));
        const findByKeyword = (keywords) => {
          const found = (jabatanRes.data || []).find((jg) => {
            const roles = [
              jg.jabatan_utama,
              jg.jabatan_lain_1,
              jg.jabatan_lain_2,
              jg.jabatan_lain_3,
            ].map((x) => String(x || '').toLowerCase());
            return roles.some((r) => keywords.some((kw) => r.includes(kw)));
          });
          if (!found) return { id: '', nama: '' };
          const g = guruMap.get(String(found.guru_id));
          return { id: g ? String(g.id) : '', nama: g?.nama || '' };
        };

        const ketuaDef = findByKeyword(['ketua panitia']);
        const sekDef = findByKeyword(['sekretaris panitia', 'sekretaris']);
        const bendDef = findByKeyword(['bendahara panitia', 'bendahara']);

        setJabatanDefaults({
          ketuaId: ketuaDef.id,
          ketuaNama: ketuaDef.nama,
          sekretarisId: sekDef.id,
          sekretarisNama: sekDef.nama,
          bendaharaId: bendDef.id,
          bendaharaNama: bendDef.nama,
        });
      } catch (err) {
        console.error('Gagal memuat master SK Panitia:', err);
      } finally {
        setIsInitialLoading(false);
      }
    };

    initMaster();
  }, []);

  // 2. Muat data SK tersimpan untuk periode terpilih
  const fetchSkForPeriod = async () => {
    setIsLoadingSk(true);
    try {
      const { data, error } = await supabase
        .from('cbt_sk_panitia')
        .select('*')
        .eq('tahun_ajaran', filterTahun)
        .eq('semester', filterSemester)
        .eq('jenis_ujian', filterJenis)
        .maybeSingle();

      if (error) {
        const msg = String(error.message || '').toLowerCase();
        if (error.code === '42P01' || msg.includes('does not exist') || msg.includes('schema cache')) {
          setTableMissing(true);
          setSkRecordId(null);
          setSkStatus('aktif');
          const autoNo = await fetchNextNomorSurat(todayStr, 'SK-PAN');
          setForm({
            nomor_sk: autoNo.formatted,
            tanggal_sk: todayStr,
            ketua_guru_id: jabatanDefaults.ketuaId,
            ketua_nama: jabatanDefaults.ketuaNama,
            sekretaris_guru_id: jabatanDefaults.sekretarisId,
            sekretaris_nama: jabatanDefaults.sekretarisNama,
            bendahara_guru_id: jabatanDefaults.bendaharaId,
            bendahara_nama: jabatanDefaults.bendaharaNama,
            catatan_tambahan: '',
            nomor_sk_pemberhentian: '',
            tanggal_pemberhentian: todayStr,
            catatan_pemberhentian: '',
          });
          return;
        }
        throw error;
      }

      setTableMissing(false);
      if (data) {
        setSkRecordId(data.id);
        setSkStatus(data.status || 'aktif');
        const fallbackNo = data.nomor_sk
          ? null
          : await fetchNextNomorSurat(data.tanggal_sk || todayStr, 'SK-PAN');
        const fallbackPemberhentian = data.nomor_sk_pemberhentian
          ? null
          : await fetchNextNomorSurat(data.tanggal_pemberhentian || todayStr, 'SK-PBP');
        setForm({
          nomor_sk: data.nomor_sk || fallbackNo?.formatted || '',
          tanggal_sk: data.tanggal_sk || todayStr,
          ketua_guru_id: data.ketua_guru_id ? String(data.ketua_guru_id) : '',
          ketua_nama: data.ketua_nama || '',
          sekretaris_guru_id: data.sekretaris_guru_id ? String(data.sekretaris_guru_id) : '',
          sekretaris_nama: data.sekretaris_nama || '',
          bendahara_guru_id: data.bendahara_guru_id ? String(data.bendahara_guru_id) : '',
          bendahara_nama: data.bendahara_nama || '',
          catatan_tambahan: data.catatan_tambahan || '',
          nomor_sk_pemberhentian:
            data.nomor_sk_pemberhentian || fallbackPemberhentian?.formatted || '',
          tanggal_pemberhentian: data.tanggal_pemberhentian || todayStr,
          catatan_pemberhentian: data.catatan_pemberhentian || '',
        });
      } else {
        setSkRecordId(null);
        setSkStatus('aktif');
        const autoNo = await fetchNextNomorSurat(todayStr, 'SK-PAN');
        setForm({
          nomor_sk: autoNo.formatted,
          tanggal_sk: todayStr,
          ketua_guru_id: jabatanDefaults.ketuaId,
          ketua_nama: jabatanDefaults.ketuaNama,
          sekretaris_guru_id: jabatanDefaults.sekretarisId,
          sekretaris_nama: jabatanDefaults.sekretarisNama,
          bendahara_guru_id: jabatanDefaults.bendaharaId,
          bendahara_nama: jabatanDefaults.bendaharaNama,
          catatan_tambahan: '',
          nomor_sk_pemberhentian: '',
          tanggal_pemberhentian: todayStr,
          catatan_pemberhentian: '',
        });
      }
    } catch (err) {
      console.error('Gagal memuat SK Panitia:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Memuat SK',
        text: err?.message || 'Terjadi kendala saat memuat SK Panitia Ujian.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsLoadingSk(false);
    }
  };

  useEffect(() => {
    if (!isInitialLoading) {
      fetchSkForPeriod();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isInitialLoading, filterTahun, filterSemester, filterJenis]);

  const handleSelectPanitia = (roleKey, guruIdStr) => {
    const found = guruList.find((g) => String(g.id) === String(guruIdStr));
    setForm((prev) => ({
      ...prev,
      [`${roleKey}_guru_id`]: guruIdStr,
      [`${roleKey}_nama`]: found?.nama || '',
    }));
  };

  const handleSyncFromJabatan = () => {
    setForm((prev) => ({
      ...prev,
      ketua_guru_id: jabatanDefaults.ketuaId || prev.ketua_guru_id,
      ketua_nama: jabatanDefaults.ketuaNama || prev.ketua_nama,
      sekretaris_guru_id: jabatanDefaults.sekretarisId || prev.sekretaris_guru_id,
      sekretaris_nama: jabatanDefaults.sekretarisNama || prev.sekretaris_nama,
      bendahara_guru_id: jabatanDefaults.bendaharaId || prev.bendahara_guru_id,
      bendahara_nama: jabatanDefaults.bendaharaNama || prev.bendahara_nama,
    }));
    Swal.fire({
      toast: true,
      position: 'top-end',
      icon: 'success',
      title: 'Susunan panitia disinkronkan dari Jabatan Pegawai',
      showConfirmButton: false,
      timer: 1800,
    });
  };

  const syncPanitiaToJabatanGuru = async ({ ketuaId, sekretarisId, bendaharaId }) => {
    const [masterJabRes, allJabGuruRes] = await Promise.all([
      supabase.from('data_jabatan').select('nama_jabatan'),
      supabase
        .from('jabatan_guru')
        .select('id, guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, hak_akses'),
    ]);

    const masterNames = (masterJabRes.data || []).map((j) => String(j.nama_jabatan || '').trim()).filter(Boolean);
    const missingMasterNames = [];
    const resolveRoleLabel = (keywords, fallback) => {
      const matched = masterNames.find((name) =>
        keywords.some((kw) => name.toLowerCase().includes(kw))
      );
      if (matched) return matched;
      missingMasterNames.push(fallback);
      return fallback;
    };

    const roleSpecs = [
      {
        targetId: ketuaId ? Number(ketuaId) : null,
        label: resolveRoleLabel(['ketua panitia'], 'Ketua Panitia'),
        matchFn: (val) => String(val || '').toLowerCase().includes('ketua panitia'),
      },
      {
        targetId: sekretarisId ? Number(sekretarisId) : null,
        label: resolveRoleLabel(['sekretaris panitia'], 'Sekretaris Panitia'),
        matchFn: (val) => String(val || '').toLowerCase().includes('sekretaris panitia'),
      },
      {
        targetId: bendaharaId ? Number(bendaharaId) : null,
        label: resolveRoleLabel(['bendahara panitia'], 'Bendahara Panitia'),
        matchFn: (val) => String(val || '').toLowerCase().includes('bendahara panitia'),
      },
    ];

    // Pastikan nama jabatan panitia juga terdaftar di master data_jabatan agar tampil di dropdown Data Pegawai
    if (missingMasterNames.length > 0) {
      try {
        await supabase
          .from('data_jabatan')
          .insert(missingMasterNames.map((nama_jabatan) => ({ nama_jabatan })));
      } catch (insErr) {
        console.warn('Info: gagal menambahkan jabatan panitia ke data_jabatan:', insErr);
      }
    }

    const rowsMap = new Map();
    (allJabGuruRes.data || []).forEach((row) => {
      rowsMap.set(Number(row.guru_id), {
        id: row.id,
        guru_id: Number(row.guru_id),
        jabatan_utama: row.jabatan_utama || '',
        jabatan_lain_1: row.jabatan_lain_1 || '',
        jabatan_lain_2: row.jabatan_lain_2 || '',
        jabatan_lain_3: row.jabatan_lain_3 || '',
        hak_akses: row.hak_akses || [],
        dirty: false,
      });
    });

    roleSpecs.forEach(({ targetId, label, matchFn }) => {
      // 1. Bersihkan jabatan panitia dari pemegang lama (selain targetId)
      rowsMap.forEach((row) => {
        if (targetId && row.guru_id === targetId) return;
        const fields = ['jabatan_lain_1', 'jabatan_lain_2', 'jabatan_lain_3'];
        let changed = false;
        fields.forEach((f) => {
          if (matchFn(row[f])) {
            row[f] = '';
            changed = true;
          }
        });
        if (matchFn(row.jabatan_utama)) {
          row.jabatan_utama = 'Guru';
          changed = true;
        }
        if (changed) {
          const compacted = [row.jabatan_lain_1, row.jabatan_lain_2, row.jabatan_lain_3].filter(
            (v) => String(v || '').trim() !== ''
          );
          row.jabatan_lain_1 = compacted[0] || '';
          row.jabatan_lain_2 = compacted[1] || '';
          row.jabatan_lain_3 = compacted[2] || '';
          row.dirty = true;
        }
      });

      // 2. Pasangkan jabatan panitia ke pegawai baru (di slot jabatan_lain agar jabatan_utama tetap aman)
      if (targetId) {
        let row = rowsMap.get(targetId);
        if (!row) {
          row = {
            id: null,
            guru_id: targetId,
            jabatan_utama: 'Guru',
            jabatan_lain_1: label,
            jabatan_lain_2: '',
            jabatan_lain_3: '',
            hak_akses: [],
            dirty: true,
          };
          rowsMap.set(targetId, row);
        } else {
          const allSlots = [
            row.jabatan_utama,
            row.jabatan_lain_1,
            row.jabatan_lain_2,
            row.jabatan_lain_3,
          ];
          if (!allSlots.some((v) => matchFn(v))) {
            if (!String(row.jabatan_lain_1 || '').trim()) {
              row.jabatan_lain_1 = label;
            } else if (!String(row.jabatan_lain_2 || '').trim()) {
              row.jabatan_lain_2 = label;
            } else {
              row.jabatan_lain_3 = label;
            }
            row.dirty = true;
          }
        }
      }
    });

    const ops = [];
    rowsMap.forEach((row) => {
      if (!row.dirty) return;
      const payload = {
        guru_id: row.guru_id,
        jabatan_utama: row.jabatan_utama || 'Guru',
        jabatan_lain_1: row.jabatan_lain_1 || '',
        jabatan_lain_2: row.jabatan_lain_2 || '',
        jabatan_lain_3: row.jabatan_lain_3 || '',
        hak_akses: row.hak_akses || [],
      };
      if (row.id) {
        ops.push(supabase.from('jabatan_guru').update(payload).eq('id', row.id));
      } else {
        ops.push(supabase.from('jabatan_guru').insert([payload]));
      }
    });

    if (ops.length > 0) {
      const results = await Promise.all(ops);
      const firstErr = results.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;
    }

    setJabatanDefaults({
      ketuaId: ketuaId ? String(ketuaId) : '',
      ketuaNama: form.ketua_nama.trim(),
      sekretarisId: sekretarisId ? String(sekretarisId) : '',
      sekretarisNama: form.sekretaris_nama.trim(),
      bendaharaId: bendaharaId ? String(bendaharaId) : '',
      bendaharaNama: form.bendahara_nama.trim(),
    });
  };

  const releasePanitiaFromJabatanGuru = async ({ ketuaId, sekretarisId, bendaharaId }) => {
    const targetIds = new Set(
      [ketuaId, sekretarisId, bendaharaId].filter(Boolean).map((id) => Number(id))
    );
    const { data: allJab } = await supabase
      .from('jabatan_guru')
      .select('id, guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, hak_akses');

    const isPanitiaRole = (val) => {
      const lower = String(val || '').toLowerCase();
      return (
        lower.includes('ketua panitia') ||
        lower.includes('sekretaris panitia') ||
        lower.includes('bendahara panitia')
      );
    };

    const ops = [];
    (allJab || []).forEach((row) => {
      if (targetIds.size > 0 && !targetIds.has(Number(row.guru_id))) return;
      let changed = false;
      const next = {
        jabatan_utama: row.jabatan_utama || 'Guru',
        jabatan_lain_1: row.jabatan_lain_1 || '',
        jabatan_lain_2: row.jabatan_lain_2 || '',
        jabatan_lain_3: row.jabatan_lain_3 || '',
        hak_akses: row.hak_akses || [],
      };
      ['jabatan_lain_1', 'jabatan_lain_2', 'jabatan_lain_3'].forEach((f) => {
        if (isPanitiaRole(next[f])) {
          next[f] = '';
          changed = true;
        }
      });
      if (isPanitiaRole(next.jabatan_utama)) {
        next.jabatan_utama = 'Guru';
        changed = true;
      }
      if (changed) {
        const compacted = [next.jabatan_lain_1, next.jabatan_lain_2, next.jabatan_lain_3].filter(
          (v) => String(v || '').trim() !== ''
        );
        next.jabatan_lain_1 = compacted[0] || '';
        next.jabatan_lain_2 = compacted[1] || '';
        next.jabatan_lain_3 = compacted[2] || '';
        ops.push(supabase.from('jabatan_guru').update(next).eq('id', row.id));
      }
    });

    if (ops.length > 0) {
      const results = await Promise.all(ops);
      const firstErr = results.find((r) => r?.error)?.error;
      if (firstErr) throw firstErr;
    }

    setJabatanDefaults({
      ketuaId: '',
      ketuaNama: '',
      sekretarisId: '',
      sekretarisNama: '',
      bendaharaId: '',
      bendaharaNama: '',
    });
  };

  const handleSavePemberhentian = async () => {
    if (!canEdit) return;
    if (!skRecordId) {
      Swal.fire({
        icon: 'warning',
        title: 'Simpan SK Pengangkatan Dulu',
        text: 'SK Pengangkatan untuk periode ini belum tersimpan. Simpan SK Pengangkatan terlebih dahulu sebelum menerbitkan SK Pemberhentian.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    const nomorPemberhentian = form.nomor_sk_pemberhentian.trim();
    if (!nomorPemberhentian) {
      Swal.fire({
        icon: 'warning',
        title: 'Nomor SK Pemberhentian Kosong',
        text: 'Mohon isi Nomor SK Pemberhentian terlebih dahulu.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    const confirm = await Swal.fire({
      icon: 'question',
      title: 'Terbitkan SK Pemberhentian Panitia?',
      html: `Jabatan <b>Ketua Panitia</b>, <b>Sekretaris Panitia</b>, dan <b>Bendahara Panitia</b> akan dilepas dari Data Pegawai.<br/><br/>Honor kepanitiaan pada bulan ujian tetap tercatat aman dari arsip SK ini.`,
      showCancelButton: true,
      confirmButtonText: 'Ya, Terbitkan & Lepas Jabatan',
      cancelButtonText: 'Batal',
      confirmButtonColor: '#DC2626',
    });
    if (!confirm.isConfirmed) return;

    setIsSaving(true);
    try {
      const wasActive = skStatus !== 'diberhentikan';
      const tglPemberhentian = form.tanggal_pemberhentian || todayStr;
      const { error } = await supabase
        .from('cbt_sk_panitia')
        .update({
          status: 'diberhentikan',
          nomor_sk_pemberhentian: nomorPemberhentian,
          tanggal_pemberhentian: tglPemberhentian,
          catatan_pemberhentian: form.catatan_pemberhentian.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', skRecordId);

      if (error) throw error;

      // Lepas jabatan panitia dari jabatan_guru
      await releasePanitiaFromJabatanGuru({
        ketuaId: form.ketua_guru_id ? Number(form.ketua_guru_id) : null,
        sekretarisId: form.sekretaris_guru_id ? Number(form.sekretaris_guru_id) : null,
        bendaharaId: form.bendahara_guru_id ? Number(form.bendahara_guru_id) : null,
      });

      // Catat ke data_surat saat pertama kali diterbitkan
      if (wasActive) {
        try {
          const skYear =
            new Date(`${tglPemberhentian}T00:00:00`).getFullYear() || new Date().getFullYear();
          const latestNo = await fetchNextNomorSurat(tglPemberhentian, 'SK-PBP');
          await supabase.from('data_surat').insert([
            {
              jenis_surat: 'SK_PEMBERHENTIAN_PANITIA',
              tahun: skYear,
              nomor_urut: latestNo.nextNum,
              nipd: `Pembubaran Panitia ${filterJenis}`,
              meta_data: {
                no_surat: nomorPemberhentian,
                tgl_surat: tglPemberhentian,
                jenis_ujian: filterJenis,
                tahun_ajaran: filterTahun,
                semester: filterSemester,
              },
            },
          ]);
        } catch (logErr) {
          console.warn('Gagal mencatat log SK Pemberhentian ke data_surat:', logErr);
        }
      }

      setSkStatus('diberhentikan');
      window.dispatchEvent(new Event('cbt-sk-updated'));
      Swal.fire({
        icon: 'success',
        title: 'SK Pemberhentian Diterbitkan',
        text: 'Jabatan panitia telah dilepas dari Data Pegawai dan SK Pemberhentian siap dicetak.',
        timer: 2200,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menerbitkan SK Pemberhentian:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan',
        text: err?.message || 'Pastikan kolom baru di Backend/setup_cbt_sk_panitia.sql sudah dijalankan di Supabase.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSk = async () => {
    if (!canEdit) return;
    if (!form.nomor_sk.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Nomor SK Kosong',
        text: 'Mohon isi Nomor SK Panitia terlebih dahulu.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    if (!form.ketua_nama.trim() || !form.sekretaris_nama.trim() || !form.bendahara_nama.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Susunan Panitia Belum Lengkap',
        text: 'Mohon pilih Ketua Panitia, Sekretaris, dan Bendahara terlebih dahulu.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        tahun_ajaran: filterTahun,
        semester: filterSemester,
        jenis_ujian: filterJenis,
        status: 'aktif',
        nomor_sk: form.nomor_sk.trim(),
        tanggal_sk: form.tanggal_sk || todayStr,
        ketua_guru_id: form.ketua_guru_id ? Number(form.ketua_guru_id) : null,
        ketua_nama: form.ketua_nama.trim(),
        sekretaris_guru_id: form.sekretaris_guru_id ? Number(form.sekretaris_guru_id) : null,
        sekretaris_nama: form.sekretaris_nama.trim(),
        bendahara_guru_id: form.bendahara_guru_id ? Number(form.bendahara_guru_id) : null,
        bendahara_nama: form.bendahara_nama.trim(),
        catatan_tambahan: form.catatan_tambahan.trim(),
        updated_at: new Date().toISOString(),
      };

      const isNewRecord = !skRecordId;
      const { data, error } = await supabase
        .from('cbt_sk_panitia')
        .upsert(payload, { onConflict: 'tahun_ajaran,semester,jenis_ujian' })
        .select('id')
        .maybeSingle();

      if (error) throw error;
      if (data?.id) setSkRecordId(data.id);
      setSkStatus('aktif');
      setTableMissing(false);

      // Catat juga ke tabel data_surat saat SK baru dibuat agar urutan nomor surat tetap sinkron
      if (isNewRecord) {
        try {
          const skYear = new Date(`${payload.tanggal_sk}T00:00:00`).getFullYear() || new Date().getFullYear();
          const { data: existingLog } = await supabase
            .from('data_surat')
            .select('id')
            .eq('jenis_surat', 'SK_PANITIA')
            .eq('tahun', skYear)
            .eq('nomor_urut', nextNomorUrut)
            .limit(1);
          if (!existingLog || existingLog.length === 0) {
            await supabase.from('data_surat').insert([
              {
                jenis_surat: 'SK_PANITIA',
                tahun: skYear,
                nomor_urut: nextNomorUrut,
                nipd: `Panitia ${filterJenis}`,
                meta_data: {
                  no_surat: payload.nomor_sk,
                  tgl_surat: payload.tanggal_sk,
                  jenis_ujian: filterJenis,
                  tahun_ajaran: filterTahun,
                  semester: filterSemester,
                },
              },
            ]);
          }
        } catch (logErr) {
          console.warn('Gagal mencatat log SK ke data_surat:', logErr);
        }
      }

      // Sinkronkan juga susunan Ketua, Sekretaris, Bendahara ke tabel jabatan_guru
      await syncPanitiaToJabatanGuru({
        ketuaId: payload.ketua_guru_id,
        sekretarisId: payload.sekretaris_guru_id,
        bendaharaId: payload.bendahara_guru_id,
      });
      window.dispatchEvent(new Event('cbt-sk-updated'));

      Swal.fire({
        icon: 'success',
        title: 'SK Panitia Tersimpan',
        text: `SK Panitia ${filterJenis} (${filterSemester} ${filterTahun}) berhasil disimpan & jabatan panitia otomatis diperbarui di Data Pegawai.`,
        timer: 2200,
        showConfirmButton: false,
      });
    } catch (err) {
      console.error('Gagal menyimpan SK Panitia:', err);
      Swal.fire({
        icon: 'error',
        title: 'Gagal Menyimpan SK',
        text:
          err?.code === '42P01'
            ? 'Tabel cbt_sk_panitia belum dibuat di Supabase. Jalankan Backend/setup_cbt_sk_panitia.sql terlebih dahulu.'
            : err?.message || 'Terjadi kesalahan saat menyimpan SK Panitia.',
        confirmButtonColor: '#1E257F',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrint = () => {
    if (!form.ketua_nama.trim() && !form.sekretaris_nama.trim() && !form.bendahara_nama.trim()) {
      Swal.fire({
        icon: 'warning',
        title: 'Panitia Belum Dipilih',
        text: 'Pilih susunan panitia ujian terlebih dahulu sebelum mencetak SK.',
        confirmButtonColor: '#1E257F',
      });
      return;
    }
    window.print();
  };

  const panitiaRows = [
    {
      jabatan: 'Ketua Panitia',
      nama: form.ketua_nama || '-',
      tugas:
        'Mengkoordinasikan seluruh persiapan, pelaksanaan, pengawasan, serta pelaporan hasil ujian.',
    },
    {
      jabatan: 'Sekretaris',
      nama: form.sekretaris_nama || '-',
      tugas:
        'Menyusun administrasi ujian, jadwal, daftar hadir, berita acara, serta pengarsipan dokumen ujian.',
    },
    {
      jabatan: 'Bendahara',
      nama: form.bendahara_nama || '-',
      tugas:
        'Mengelola anggaran, mencatat pemasukan dan pengeluaran operasional, serta menyusun laporan keuangan panitia.',
    },
  ];

  const lokasiTtd =
    dataLembaga?.alamat?.split('Kec.')[0]?.split('Desa ')[1]?.trim() || 'Compreng';
  const namaSekolah = dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien';
  const showSkeleton = isInitialLoading || isLoadingSk;

  const renderSkDocumentSheet = (isPrintCopy = false) => {
    const isPemberhentian = activeDocTab === 'pemberhentian';
    const nomorAktif = isPemberhentian ? form.nomor_sk_pemberhentian : form.nomor_sk;
    const tanggalAktif = isPemberhentian ? form.tanggal_pemberhentian : form.tanggal_sk;
    const catatanAktif = isPemberhentian ? form.catatan_pemberhentian : form.catatan_tambahan;

    return (
      <div
        className={`sk-a4-sheet ${isPrintCopy ? '' : 'mx-auto bg-white shadow-lg border border-gray-300'}`.trim()}
      >
        <KopSurat dataLembaga={dataLembaga} />

        <div className="text-center mb-5">
          <h1 className="text-sm font-bold uppercase tracking-wide underline underline-offset-4">
            SURAT KEPUTUSAN KEPALA {namaSekolah.toUpperCase()}
          </h1>
          <p className="text-xs font-semibold mt-1">
            Nomor : {nomorAktif || '........................................'}
          </p>
          <p className="text-xs font-bold uppercase mt-3">TENTANG</p>
          <p className="text-xs font-bold uppercase leading-snug mt-1">
            {isPemberhentian
              ? `PEMBERHENTIAN DAN PEMBUBARAN PANITIA PELAKSANAAN ${getJenisUjianFullTitle(filterJenis).toUpperCase()}`
              : `PEMBENTUKAN PANITIA PELAKSANAAN ${getJenisUjianFullTitle(filterJenis).toUpperCase()}`}
            <br />
            SEMESTER {filterSemester.toUpperCase()} TAHUN PELAJARAN {filterTahun}
          </p>
        </div>

        <div className="text-xs leading-relaxed space-y-2.5 text-justify">
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-28 align-top font-bold py-1">Menimbang</td>
                <td className="w-4 align-top py-1">:</td>
                <td className="align-top py-1">
                  {isPemberhentian
                    ? `Bahwa seluruh rangkaian kegiatan ${getJenisUjianFullTitle(filterJenis)} Semester ${filterSemester} Tahun Pelajaran ${filterTahun} di ${namaSekolah} telah terlaksana dengan tertib dan lancar, sehingga dipandang perlu menerbitkan Surat Keputusan Pemberhentian dan Pembubaran Panitia Ujian.`
                    : `Bahwa dalam rangka memperlancar pelaksanaan kegiatan ${getJenisUjianFullTitle(filterJenis)} Semester ${filterSemester} Tahun Pelajaran ${filterTahun} di ${namaSekolah}, dipandang perlu membentuk dan menetapkan Susunan Panitia Pelaksanaan Ujian.`}
                </td>
              </tr>
              <tr>
                <td className="align-top font-bold py-1">Mengingat</td>
                <td className="align-top py-1">:</td>
                <td className="align-top py-1">
                  <ol className="list-decimal pl-4 space-y-0.5 m-0">
                    <li>Undang-Undang Nomor 20 Tahun 2003 tentang Sistem Pendidikan Nasional.</li>
                    <li>Kalender Pendidikan {namaSekolah} Tahun Pelajaran {filterTahun}.</li>
                    {isPemberhentian ? (
                      <li>
                        Surat Keputusan Kepala {namaSekolah} Nomor {form.nomor_sk || '-'} tanggal{' '}
                        {formatTanggalIndo(form.tanggal_sk)} tentang Pembentukan Panitia Pelaksanaan{' '}
                        {getJenisUjianFullTitle(filterJenis)}.
                      </li>
                    ) : (
                      <li>
                        Hasil Rapat Dewan Guru {namaSekolah} tentang Persiapan Pelaksanaan Ujian.
                      </li>
                    )}
                  </ol>
                </td>
              </tr>
            </tbody>
          </table>

          <p className="text-center font-bold uppercase tracking-wider pt-2">MEMUTUSKAN</p>

          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-28 align-top font-bold py-1">Menetapkan</td>
                <td className="w-4 align-top py-1">:</td>
                <td className="align-top py-1"></td>
              </tr>
              <tr>
                <td className="align-top font-bold py-1">Pertama</td>
                <td className="align-top py-1">:</td>
                <td className="align-top py-1">
                  {isPemberhentian
                    ? `Memberhentikan dengan hormat dan membubarkan Susunan Panitia Inti Pelaksanaan ${getJenisUjianFullTitle(filterJenis)} Semester ${filterSemester} Tahun Pelajaran ${filterTahun} sebagaimana tercantum di bawah ini:`
                    : `Mengangkat dan menetapkan nama-nama di bawah ini sebagai Panitia Inti Pelaksanaan ${getJenisUjianFullTitle(filterJenis)} Semester ${filterSemester} Tahun Pelajaran ${filterTahun}:`}
                </td>
              </tr>
            </tbody>
          </table>

          <table className="w-full border-collapse border border-black text-xs my-2">
            <thead>
              <tr className="bg-gray-100 font-bold text-center">
                <th className="border border-black px-2 py-1.5 w-10">No</th>
                <th className="border border-black px-2.5 py-1.5 w-44">Jabatan Panitia</th>
                <th className="border border-black px-2.5 py-1.5 w-52">Nama Pegawai</th>
                <th className="border border-black px-2.5 py-1.5">
                  {isPemberhentian ? 'Keterangan' : 'Uraian Tugas Pokok'}
                </th>
              </tr>
            </thead>
            <tbody>
              {panitiaRows.map((row, idx) => (
                <tr key={`${isPrintCopy ? 'p' : 'v'}-${row.jabatan}`}>
                  <td className="border border-black px-2 py-1.5 text-center align-top">
                    {idx + 1}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 font-bold align-top">
                    {row.jabatan}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 font-semibold align-top">
                    {row.nama}
                  </td>
                  <td className="border border-black px-2.5 py-1.5 align-top leading-snug">
                    {isPemberhentian ? 'Diberhentikan dengan hormat (Tugas Selesai)' : row.tugas}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <td className="w-28 align-top font-bold py-1">Kedua</td>
                <td className="w-4 align-top py-1">:</td>
                <td className="align-top py-1">
                  {isPemberhentian
                    ? `Kepala ${namaSekolah} menyampaikan terima kasih dan penghargaan setinggi-tingginya atas dedikasi serta tanggung jawab panitia selama pelaksanaan ujian.`
                    : 'Segala biaya yang timbul akibat pelaksanaan keputusan ini dibebankan pada anggaran sekolah yang sesuai.'}
                </td>
              </tr>
              <tr>
                <td className="align-top font-bold py-1">Ketiga</td>
                <td className="align-top py-1">:</td>
                <td className="align-top py-1">
                  Keputusan ini berlaku sejak tanggal ditetapkan, dan apabila di kemudian hari
                  terdapat kekeliruan akan diperbaiki sebagaimana mestinya.
                </td>
              </tr>
              {String(catatanAktif || '').trim() && (
                <tr>
                  <td className="align-top font-bold py-1">Keempat</td>
                  <td className="align-top py-1">:</td>
                  <td className="align-top py-1">{String(catatanAktif).trim()}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Titimangsa & TTD Kepala Sekolah */}
        <div className="mt-8 flex justify-end text-xs">
          <div className="w-64 text-left">
            <table className="w-full border-collapse mb-2">
              <tbody>
                <tr>
                  <td className="w-24">Ditetapkan di</td>
                  <td className="w-3">:</td>
                  <td>{lokasiTtd}</td>
                </tr>
                <tr>
                  <td>Pada tanggal</td>
                  <td>:</td>
                  <td>{formatTanggalIndo(tanggalAktif)}</td>
                </tr>
              </tbody>
            </table>
            <p className="font-semibold m-0">Kepala Sekolah,</p>
            <div className="h-20" />
            <p className="font-bold underline underline-offset-2 m-0">
              {dataLembaga?.kepala_sekolah || '........................................'}
            </p>
            <p className="m-0 mt-0.5">NIP. {dataLembaga?.nip_kepsek || '-'}</p>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-full bg-bgSoft">
      {/* AREA LAYAR (Disembunyikan saat cetak) */}
      <div className="no-print">
        {/* Sticky Page Header (Standar SMP IT HM 4B) */}
        <header
          ref={stickyHeaderRef}
          className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 mb-6 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200"
        >
          <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-3 lg:gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
                <FileBadge className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0">
                <h2 className="text-xl sm:text-2xl font-bold text-primary leading-tight truncate">
                  SK Panitia Ujian
                </h2>
                <p className="text-xs sm:text-sm text-gray-500 mt-0.5 truncate">
                  Surat Keputusan penetapan Ketua, Sekretaris, dan Bendahara Panitia Ujian
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0 w-full lg:w-auto">
              <button
                type="button"
                onClick={fetchSkForPeriod}
                disabled={showSkeleton || isSaving}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 text-xs font-bold transition disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-4 h-4 ${isLoadingSk ? 'animate-spin text-primary' : ''}`}
                  aria-hidden="true"
                />
                <span>Muat Ulang</span>
              </button>

              {canEdit && activeDocTab === 'pengangkatan' && (
                <button
                  type="button"
                  onClick={handleSaveSk}
                  disabled={showSkeleton || isSaving || tableMissing}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan SK Pengangkatan'}</span>
                </button>
              )}

              {canEdit && activeDocTab === 'pemberhentian' && (
                <button
                  type="button"
                  onClick={handleSavePemberhentian}
                  disabled={showSkeleton || isSaving || tableMissing}
                  className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
                >
                  {isSaving ? (
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="w-4 h-4" aria-hidden="true" />
                  )}
                  <span>
                    {isSaving
                      ? 'Memproses...'
                      : skStatus === 'diberhentikan'
                        ? 'Perbarui SK Pemberhentian'
                        : 'Terbitkan SK & Lepas Jabatan'}
                  </span>
                </button>
              )}

              <button
                type="button"
                onClick={handlePrint}
                disabled={showSkeleton}
                className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-primary hover:bg-primary/90 text-white text-xs font-bold shadow-sm transition disabled:opacity-50"
              >
                <Printer className="w-4 h-4" aria-hidden="true" />
                <span>
                  {activeDocTab === 'pemberhentian' ? 'Cetak SK Pemberhentian' : 'Cetak SK (A4)'}
                </span>
              </button>
            </div>
          </div>
        </header>

        <div className="space-y-6 pb-8">
          {tableMissing && (
            <div
              role="status"
              className="rounded-2xl bg-amber-50 border border-amber-200 p-4 flex items-start gap-3 text-xs sm:text-sm text-amber-900"
            >
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-bold">Tabel database cbt_sk_panitia belum dijalankan</p>
                <p className="mt-0.5 text-amber-800">
                  Anda tetap dapat mengisi dan mencetak SK sekarang. Untuk menyimpan arsip SK ke
                  database, jalankan skrip{' '}
                  <code className="font-mono font-bold">Backend/setup_cbt_sk_panitia.sql</code> di
                  Supabase SQL Editor.
                </p>
              </div>
            </div>
          )}

          {/* KPI 3 Panitia Inti */}
          <section
            aria-label="Ringkasan panitia inti ujian"
            className="grid grid-cols-1 md:grid-cols-3 gap-4"
          >
            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Ketua Panitia
              </p>
              <p className="mt-1.5 text-base sm:text-lg font-extrabold text-primary truncate">
                {showSkeleton ? '—' : form.ketua_nama || 'Belum dipilih'}
              </p>
              <p className="mt-1 text-xs text-gray-600">Penanggung jawab operasional ujian</p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Sekretaris
              </p>
              <p className="mt-1.5 text-base sm:text-lg font-extrabold text-gray-900 truncate">
                {showSkeleton ? '—' : form.sekretaris_nama || 'Belum dipilih'}
              </p>
              <p className="mt-1 text-xs text-gray-600">Administrasi, jadwal &amp; berita acara</p>
            </div>

            <div className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm">
              <p className="text-[11px] font-bold uppercase tracking-wider text-gray-600">
                Bendahara
              </p>
              <p className="mt-1.5 text-base sm:text-lg font-extrabold text-gray-900 truncate">
                {showSkeleton ? '—' : form.bendahara_nama || 'Belum dipilih'}
              </p>
              <p className="mt-1 text-xs text-gray-600">
                {skRecordId ? 'Arsip SK tersimpan di database' : 'Draft siap disimpan & dicetak'}
              </p>
            </div>
          </section>

          {/* Filter Periode & Form Pengaturan SK */}
          <section
            aria-label="Pengaturan SK panitia ujian"
            className="rounded-2xl bg-white border border-gray-200 p-4 sm:p-5 shadow-sm space-y-5"
          >
            {/* Tab Switcher: SK Pengangkatan vs SK Pemberhentian */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100">
              <div className="inline-flex rounded-xl bg-gray-100 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setActiveDocTab('pengangkatan')}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                    activeDocTab === 'pengangkatan'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  1. SK Pengangkatan Panitia
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    setActiveDocTab('pemberhentian');
                    if (!form.nomor_sk_pemberhentian) {
                      const autoNo = await fetchNextNomorSurat(
                        form.tanggal_pemberhentian || todayStr,
                        'SK-PBP'
                      );
                      setForm((prev) => ({
                        ...prev,
                        nomor_sk_pemberhentian: prev.nomor_sk_pemberhentian || autoNo.formatted,
                      }));
                    }
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-bold transition ${
                    activeDocTab === 'pemberhentian'
                      ? 'bg-red-600 text-white shadow-sm'
                      : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  2. SK Pemberhentian / Pembubaran
                </button>
              </div>

              <span
                className={`inline-flex items-center px-3 py-1 rounded-full text-xs font-bold border ${
                  skStatus === 'diberhentikan'
                    ? 'bg-slate-100 text-slate-700 border-slate-200'
                    : skRecordId
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                      : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {skStatus === 'diberhentikan'
                  ? 'Status: Sudah Diberhentikan'
                  : skRecordId
                    ? 'Status: Aktif Menjabat'
                    : 'Status: Draft Belum Disimpan'}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                <Users className="w-4 h-4 text-primary" aria-hidden="true" />
                <span>
                  {activeDocTab === 'pemberhentian'
                    ? 'Pengaturan SK Pemberhentian / Pembubaran Panitia'
                    : 'Periode & Susunan Panitia Ujian'}
                </span>
              </h3>
              {canEdit && activeDocTab === 'pengangkatan' && (
                <button
                  type="button"
                  onClick={handleSyncFromJabatan}
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                >
                  <Wand2 className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Tarik dari Jabatan Pegawai</span>
                </button>
              )}
            </div>

            {/* Baris 1: Periode & Jenis Ujian */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor="sk-filter-tahun"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Tahun Pelajaran
                </label>
                <select
                  id="sk-filter-tahun"
                  value={filterTahun}
                  onChange={(e) => setFilterTahun(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums"
                >
                  {tahunOptions.map((tp) => (
                    <option key={tp} value={tp}>
                      {tp}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sk-filter-semester"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Semester
                </label>
                <select
                  id="sk-filter-semester"
                  value={filterSemester}
                  onChange={(e) => setFilterSemester(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  <option value="Ganjil">Semester Ganjil</option>
                  <option value="Genap">Semester Genap</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="sk-filter-jenis"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Jenis Ujian
                </label>
                <select
                  id="sk-filter-jenis"
                  value={filterJenis}
                  onChange={(e) => setFilterJenis(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900"
                >
                  {jenisUjianOptions.map((j) => (
                    <option key={j.value} value={j.value}>
                      {j.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {activeDocTab === 'pemberhentian' ? (
              <div className="space-y-4 pt-3 border-t border-gray-100">
                <div className="rounded-xl bg-red-50/70 border border-red-200 px-4 py-3 text-xs text-red-900 leading-relaxed">
                  <strong>Catatan Pemberhentian:</strong> Menerbitkan SK Pemberhentian akan
                  otomatis melepas jabatan panitia ujian dari <strong>Data Pegawai</strong>, namun{' '}
                  <strong>honor kepanitiaan pada bulan ujian tetap aman tercatat</strong> di Rekap
                  Honor Guru berdasarkan arsip SK ini.
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="sk-pemberhentian-nomor"
                      className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                    >
                      Nomor SK Pemberhentian
                    </label>
                    <input
                      id="sk-pemberhentian-nomor"
                      type="text"
                      disabled={!canEdit || isSaving}
                      value={form.nomor_sk_pemberhentian}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, nomor_sk_pemberhentian: e.target.value }))
                      }
                      placeholder="421.3/099/SMP-HM/SK-PBP/2026"
                      className="w-full min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-70"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="sk-pemberhentian-tgl"
                      className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                    >
                      Tanggal Pemberhentian
                    </label>
                    <input
                      id="sk-pemberhentian-tgl"
                      type="date"
                      disabled={!canEdit || isSaving}
                      value={form.tanggal_pemberhentian}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, tanggal_pemberhentian: e.target.value }))
                      }
                      className="w-full min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums disabled:opacity-70"
                    />
                  </div>
                </div>

                {canEdit && (
                  <div>
                    <label
                      htmlFor="sk-pemberhentian-catatan"
                      className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                    >
                      Catatan Pemberhentian (Opsional)
                    </label>
                    <textarea
                      id="sk-pemberhentian-catatan"
                      rows={2}
                      disabled={isSaving}
                      value={form.catatan_pemberhentian}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, catatan_pemberhentian: e.target.value }))
                      }
                      placeholder="Contoh: Seluruh laporan dan berita acara ujian telah diserahkan kepada Kepala Sekolah..."
                      className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm text-gray-900"
                    />
                  </div>
                )}
              </div>
            ) : (
              <>
            {/* Baris 2: Nomor SK & Tanggal Penetapan */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 pt-3 border-t border-gray-100">
              <div>
                <label
                  htmlFor="sk-nomor-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Nomor Surat Keputusan (SK)
                </label>
                <input
                  id="sk-nomor-input"
                  type="text"
                  disabled={!canEdit || isSaving}
                  value={form.nomor_sk}
                  onChange={(e) => setForm((prev) => ({ ...prev, nomor_sk: e.target.value }))}
                  placeholder="Contoh: 001/SK-PAN-PSAS/SMPIT-HM/XII/2026"
                  className="w-full min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-70"
                />
              </div>

              <div>
                <label
                  htmlFor="sk-tanggal-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Tanggal Penetapan SK
                </label>
                <input
                  id="sk-tanggal-input"
                  type="date"
                  disabled={!canEdit || isSaving}
                  value={form.tanggal_sk}
                  onChange={(e) => setForm((prev) => ({ ...prev, tanggal_sk: e.target.value }))}
                  className="w-full min-h-[42px] px-3.5 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 tabular-nums disabled:opacity-70"
                />
              </div>
            </div>

            {/* Baris 3: Ketua, Sekretaris, Bendahara */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              <div>
                <label
                  htmlFor="sk-ketua-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Ketua Panitia <span className="text-red-600">*</span>
                </label>
                <select
                  id="sk-ketua-select"
                  disabled={!canEdit || isSaving}
                  value={form.ketua_guru_id}
                  onChange={(e) => handleSelectPanitia('ketua', e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-70"
                >
                  <option value="">-- Pilih Ketua Panitia --</option>
                  {guruList.map((g) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sk-sekretaris-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Sekretaris <span className="text-red-600">*</span>
                </label>
                <select
                  id="sk-sekretaris-select"
                  disabled={!canEdit || isSaving}
                  value={form.sekretaris_guru_id}
                  onChange={(e) => handleSelectPanitia('sekretaris', e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-70"
                >
                  <option value="">-- Pilih Sekretaris --</option>
                  {guruList.map((g) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.nama}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="sk-bendahara-select"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Bendahara <span className="text-red-600">*</span>
                </label>
                <select
                  id="sk-bendahara-select"
                  disabled={!canEdit || isSaving}
                  value={form.bendahara_guru_id}
                  onChange={(e) => handleSelectPanitia('bendahara', e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm font-semibold text-gray-900 disabled:opacity-70"
                >
                  <option value="">-- Pilih Bendahara --</option>
                  {guruList.map((g) => (
                    <option key={g.id} value={String(g.id)}>
                      {g.nama}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {canEdit && (
              <div>
                <label
                  htmlFor="sk-catatan-input"
                  className="block text-[11px] font-bold uppercase tracking-wider text-gray-600 mb-1.5"
                >
                  Catatan / Diktum Tambahan (Opsional)
                </label>
                <textarea
                  id="sk-catatan-input"
                  rows={2}
                  disabled={isSaving}
                  value={form.catatan_tambahan}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, catatan_tambahan: e.target.value }))
                  }
                  placeholder="Contoh: Panitia bertugas mulai tanggal pelaksanaan persiapan hingga penyerahan laporan hasil ujian..."
                  className="w-full px-3.5 py-2.5 bg-gray-50 focus:bg-white border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary text-xs sm:text-sm text-gray-900"
                />
              </div>
            )}
              </>
            )}
          </section>

          {/* Pratinjau Dokumen Resmi SK */}
          <section
            aria-label="Pratinjau dokumen SK panitia"
            className="rounded-2xl bg-gray-100 border border-gray-200 p-4 sm:p-6 overflow-x-auto"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-gray-600">
              <span className="font-bold text-gray-800">Pratinjau Dokumen Resmi SK (A4 Portrait)</span>
              <span>Klik &ldquo;Cetak SK (A4)&rdquo; untuk mencetak atau menyimpan sebagai PDF.</span>
            </div>

            {showSkeleton ? (
              <div className="max-w-[210mm] mx-auto bg-white rounded-xl p-8 space-y-4 shadow-sm">
                <div className="h-20 rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-10 w-2/3 mx-auto rounded-xl bg-gray-100 animate-pulse" />
                <div className="h-44 rounded-xl bg-gray-100 animate-pulse" />
              </div>
            ) : (
              renderSkDocumentSheet(false)
            )}
          </section>
        </div>
      </div>

      {/* AREA CETAK KHUSUS PRINT */}
      <div id="skPanitiaPrintArea" className="hidden print:block bg-white">
        {renderSkDocumentSheet(true)}
      </div>

      <style>{`
        .sk-a4-sheet {
          width: 210mm;
          min-height: 297mm;
          padding: 15mm 18mm;
          box-sizing: border-box;
          font-family: Arial, Helvetica, sans-serif;
          color: #000000;
        }
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html,
          body,
          #root,
          #root > div,
          #root > div > div,
          main {
            display: block !important;
            height: auto !important;
            min-height: 0 !important;
            overflow: visible !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          .no-print,
          .no-print * {
            display: none !important;
          }
          #skPanitiaPrintArea {
            display: block !important;
          }
          #skPanitiaPrintArea .sk-a4-sheet {
            box-shadow: none !important;
            border: none !important;
            margin: 0 !important;
          }
        }
      `}</style>
    </div>
  );
}
