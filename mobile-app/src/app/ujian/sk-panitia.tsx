import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  TextInput,
  Platform,
  DeviceEventEmitter,
  RefreshControl,
  StatusBar,
  Animated,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Picker } from '@react-native-picker/picker';
import {
  ChevronLeft,
  Printer,
  Save,
  RefreshCw,
  Wand2,
  AlertTriangle,
} from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { supabase } from '../../../services/supabaseClient';
import { usePullToRefresh } from '../../hooks/usePullToRefresh';
import { useKeyboardInset } from '../../hooks/useKeyboardInset';
import {
  getDefaultTahunPelajaran,
  getDefaultSemester,
  getDaftarTahunPelajaran,
} from '../../utils/nilaiHelper';
import { getLocalDate } from '../../utils/dateUtils';

const GOLDEN = {
  text: { xs: 10, sm: 13, base: 16, md: 20, lg: 26 },
  space: { '2xs': 4, xs: 6, sm: 10, md: 16, lg: 26, xl: 42 },
  radius: { sm: 6, md: 10, lg: 16, xl: 26, pill: 9999 },
} as const;

const BASE_JENIS_UJIAN_OPTIONS = [
  { value: 'PSTS', label: 'PSTS (Penilaian Sumatif Tengah Semester)' },
  { value: 'PSAS', label: 'PSAS (Penilaian Sumatif Akhir Semester)' },
  { value: 'PSAT', label: 'PSAT (Penilaian Sumatif Akhir Tahun)' },
  { value: 'PSAJ', label: 'PSAJ (Penilaian Sumatif Akhir Jenjang)' },
];

const escapeHtml = (val: any) =>
  String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

const formatNomorSk = (nomorUrut: number, year: number, code = 'SK-PAN') => {
  const padded = String(nomorUrut || 1).padStart(3, '0');
  return `421.3/${padded}/SMP-HM/${code}/${year}`;
};

const formatTanggalIndo = (dateStr: string) => {
  if (!dateStr) return '-';
  const d = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
};

const getJenisUjianFullTitle = (val: string) => {
  const found = BASE_JENIS_UJIAN_OPTIONS.find(
    (j) => j.value.toUpperCase() === String(val || '').toUpperCase()
  );
  return found ? found.label : val;
};

export default function SkPanitiaUjianScreen() {
  const insets = useSafeAreaInsets();
  const { keyboardHeight, isKeyboardVisible } = useKeyboardInset();
  const skeletonAnim = useRef(new Animated.Value(0.45)).current;
  const bottomSafe = Math.max(insets.bottom, Platform.OS === 'android' ? 24 : 16);

  const defaultTahun = getDefaultTahunPelajaran();
  const defaultSemester = getDefaultSemester();
  const tahunOptions = useMemo(() => getDaftarTahunPelajaran(2023), []);
  const todayStr = useMemo(() => getLocalDate(), []);

  const [filterTahun, setFilterTahun] = useState(defaultTahun);
  const [filterSemester, setFilterSemester] = useState<string>(defaultSemester);
  const [filterJenis, setFilterJenis] = useState(defaultSemester === 'Genap' ? 'PSAT' : 'PSAS');

  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [guruList, setGuruList] = useState<any[]>([]);
  const [dbJenisList, setDbJenisList] = useState<string[]>([]);
  const [nextNomorUrut, setNextNomorUrut] = useState<number>(1);
  const [jabatanDefaults, setJabatanDefaults] = useState({
    ketuaId: '',
    ketuaNama: '',
    sekretarisId: '',
    sekretarisNama: '',
    bendaharaId: '',
    bendaharaNama: '',
  });
  const [canEdit, setCanEdit] = useState(false);

  const [skRecordId, setSkRecordId] = useState<number | null>(null);
  const [skStatus, setSkStatus] = useState<'aktif' | 'diberhentikan'>('aktif');
  const [activeDocTab, setActiveDocTab] = useState<'pengangkatan' | 'pemberhentian'>('pengangkatan');
  const [tableMissing, setTableMissing] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(true);
  const [isLoadingSk, setIsLoadingSk] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isPrinting, setIsPrinting] = useState(false);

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
    const map = new Map<string, { value: string; label: string }>();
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

  const fetchNextNomorSurat = async (dateStr: string, code = 'SK-PAN') => {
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
      const nextNum =
        data && data.length > 0 && data[0].nomor_urut ? Number(data[0].nomor_urut) + 1 : 1;
      setNextNomorUrut(nextNum);
      return { nextNum, formatted: formatNomorSk(nextNum, year, code) };
    } catch {
      return { nextNum: 1, formatted: formatNomorSk(1, year, code) };
    }
  };

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(skeletonAnim, { toValue: 1, duration: 700, useNativeDriver: true }),
        Animated.timing(skeletonAnim, { toValue: 0.45, duration: 700, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [skeletonAnim]);

  const initMaster = async () => {
    setIsInitialLoading(true);
    try {
      const [userSession, storedPerms, lembagaRes, guruRes, jabatanRes, sopJenisRes, jadwalJenisRes] =
        await Promise.all([
          AsyncStorage.getItem('user_guru'),
          AsyncStorage.getItem('user_permissions'),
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
          supabase.from('cbt_jadwal_ujian').select('jenis_ujian').limit(50),
        ]);

      const userObj = userSession ? JSON.parse(userSession) : null;
      const permissions: string[] = storedPerms ? JSON.parse(storedPerms) : [];

      let userRoles: string[] = [];
      if (userObj?.id && jabatanRes.data) {
        const myRow = jabatanRes.data.find((j: any) => Number(j.guru_id) === Number(userObj.id));
        if (myRow) {
          userRoles = [
            myRow.jabatan_utama,
            myRow.jabatan_lain_1,
            myRow.jabatan_lain_2,
            myRow.jabatan_lain_3,
          ].filter(Boolean) as string[];
        }
      }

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

      if (lembagaRes.data) setDataLembaga(lembagaRes.data);

      const activeGurus = guruRes.data || [];
      setGuruList(activeGurus);

      const jenisFromDb = [
        ...(sopJenisRes.data || []).map((r: any) => r.jenis_ujian),
        ...(jadwalJenisRes.data || []).map((r: any) => r.jenis_ujian),
      ].filter(Boolean) as string[];
      setDbJenisList(Array.from(new Set(jenisFromDb)));

      const latestSopJenis = sopJenisRes.data?.[0]?.jenis_ujian;
      if (latestSopJenis) {
        setFilterJenis(String(latestSopJenis).trim());
      }

      const guruMap = new Map(activeGurus.map((g: any) => [String(g.id), g]));
      const findByKeyword = (keywords: string[]) => {
        const found = (jabatanRes.data || []).find((jg: any) => {
          const roles = [
            jg.jabatan_utama,
            jg.jabatan_lain_1,
            jg.jabatan_lain_2,
            jg.jabatan_lain_3,
          ].map((x) => String(x || '').toLowerCase());
          return roles.some((r) => keywords.some((kw) => r.includes(kw)));
        });
        if (!found) return { id: '', nama: '' };
        const g: any = guruMap.get(String(found.guru_id));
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
    } catch (err: any) {
      console.error('Gagal memuat master SK Panitia:', err);
    } finally {
      setIsInitialLoading(false);
    }
  };

  useEffect(() => {
    initMaster();
    const listener = DeviceEventEmitter.addListener('globalRefresh', () => {
      initMaster();
    });
    return () => listener.remove();
  }, []);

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
        setSkStatus(data.status === 'diberhentikan' ? 'diberhentikan' : 'aktif');
        const fallbackNo = data.nomor_sk
          ? null
          : await fetchNextNomorSurat(data.tanggal_sk || todayStr, 'SK-PAN');
        const fallbackPbp = data.nomor_sk_pemberhentian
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
          nomor_sk_pemberhentian: data.nomor_sk_pemberhentian || fallbackPbp?.formatted || '',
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
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Gagal memuat SK Panitia Ujian.');
    } finally {
      setIsLoadingSk(false);
    }
  };

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } =
    usePullToRefresh(fetchSkForPeriod);

  useEffect(() => {
    if (!isInitialLoading) {
      fetchSkForPeriod();
    }
  }, [isInitialLoading, filterTahun, filterSemester, filterJenis]);

  const handleSelectPanitia = (roleKey: 'ketua' | 'sekretaris' | 'bendahara', guruIdStr: string) => {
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
    Alert.alert('Disinkronkan', 'Susunan panitia ditarik dari Jabatan Pegawai.');
  };

  const syncPanitiaToJabatanGuru = async ({
    ketuaId,
    sekretarisId,
    bendaharaId,
  }: {
    ketuaId: number | null;
    sekretarisId: number | null;
    bendaharaId: number | null;
  }) => {
    const [masterJabRes, allJabGuruRes] = await Promise.all([
      supabase.from('data_jabatan').select('nama_jabatan'),
      supabase
        .from('jabatan_guru')
        .select('id, guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, hak_akses'),
    ]);

    const masterNames = (masterJabRes.data || [])
      .map((j: any) => String(j.nama_jabatan || '').trim())
      .filter(Boolean);
    const missingMasterNames: string[] = [];
    const resolveRoleLabel = (keywords: string[], fallback: string) => {
      const matched = masterNames.find((name: string) =>
        keywords.some((kw) => name.toLowerCase().includes(kw))
      );
      if (matched) return matched;
      missingMasterNames.push(fallback);
      return fallback;
    };

    const roleSpecs = [
      {
        targetId: ketuaId,
        label: resolveRoleLabel(['ketua panitia'], 'Ketua Panitia'),
        matchFn: (val: any) => String(val || '').toLowerCase().includes('ketua panitia'),
      },
      {
        targetId: sekretarisId,
        label: resolveRoleLabel(['sekretaris panitia'], 'Sekretaris Panitia'),
        matchFn: (val: any) => String(val || '').toLowerCase().includes('sekretaris panitia'),
      },
      {
        targetId: bendaharaId,
        label: resolveRoleLabel(['bendahara panitia'], 'Bendahara Panitia'),
        matchFn: (val: any) => String(val || '').toLowerCase().includes('bendahara panitia'),
      },
    ];

    if (missingMasterNames.length > 0) {
      try {
        await supabase
          .from('data_jabatan')
          .insert(missingMasterNames.map((nama_jabatan) => ({ nama_jabatan })));
      } catch (insErr) {
        console.warn('Info: gagal menambahkan jabatan panitia ke data_jabatan:', insErr);
      }
    }

    const rowsMap = new Map<number, any>();
    (allJabGuruRes.data || []).forEach((row: any) => {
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

    const ops: any[] = [];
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

  const releasePanitiaFromJabatanGuru = async ({
    ketuaId,
    sekretarisId,
    bendaharaId,
  }: {
    ketuaId: number | null;
    sekretarisId: number | null;
    bendaharaId: number | null;
  }) => {
    const targetIds = new Set(
      [ketuaId, sekretarisId, bendaharaId].filter(Boolean).map((id) => Number(id))
    );
    const { data: allJab } = await supabase
      .from('jabatan_guru')
      .select('id, guru_id, jabatan_utama, jabatan_lain_1, jabatan_lain_2, jabatan_lain_3, hak_akses');

    const isPanitiaRole = (val: any) => {
      const lower = String(val || '').toLowerCase();
      return (
        lower.includes('ketua panitia') ||
        lower.includes('sekretaris panitia') ||
        lower.includes('bendahara panitia')
      );
    };

    const ops: any[] = [];
    (allJab || []).forEach((row: any) => {
      if (targetIds.size > 0 && !targetIds.has(Number(row.guru_id))) return;
      let changed = false;
      const next: any = {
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

  const handleSavePemberhentian = () => {
    if (!canEdit) return;
    if (!skRecordId) {
      return Alert.alert(
        'Simpan SK Pengangkatan Dulu',
        'Simpan SK Pengangkatan terlebih dahulu sebelum menerbitkan SK Pemberhentian.'
      );
    }
    const nomorPbp = form.nomor_sk_pemberhentian.trim();
    if (!nomorPbp) {
      return Alert.alert('Perhatian', 'Nomor SK Pemberhentian wajib diisi.');
    }

    Alert.alert(
      'Terbitkan SK Pemberhentian?',
      'Jabatan Ketua, Sekretaris, dan Bendahara Panitia akan dilepas dari Data Pegawai. Honor panitia pada bulan ujian tetap tercatat aman dari arsip SK ini.',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Terbitkan & Lepas',
          style: 'destructive',
          onPress: async () => {
            setIsSaving(true);
            try {
              const wasActive = skStatus !== 'diberhentikan';
              const tglPbp = form.tanggal_pemberhentian || todayStr;
              const { error } = await supabase
                .from('cbt_sk_panitia')
                .update({
                  status: 'diberhentikan',
                  nomor_sk_pemberhentian: nomorPbp,
                  tanggal_pemberhentian: tglPbp,
                  catatan_pemberhentian: form.catatan_pemberhentian.trim(),
                  updated_at: new Date().toISOString(),
                })
                .eq('id', skRecordId);
              if (error) throw error;

              await releasePanitiaFromJabatanGuru({
                ketuaId: form.ketua_guru_id ? Number(form.ketua_guru_id) : null,
                sekretarisId: form.sekretaris_guru_id ? Number(form.sekretaris_guru_id) : null,
                bendaharaId: form.bendahara_guru_id ? Number(form.bendahara_guru_id) : null,
              });

              if (wasActive) {
                try {
                  const skYear =
                    new Date(`${tglPbp}T00:00:00`).getFullYear() || new Date().getFullYear();
                  const latestNo = await fetchNextNomorSurat(tglPbp, 'SK-PBP');
                  await supabase.from('data_surat').insert([
                    {
                      jenis_surat: 'SK_PEMBERHENTIAN_PANITIA',
                      tahun: skYear,
                      nomor_urut: latestNo.nextNum,
                      nipd: `Pembubaran Panitia ${filterJenis}`,
                      meta_data: {
                        no_surat: nomorPbp,
                        tgl_surat: tglPbp,
                        jenis_ujian: filterJenis,
                        tahun_ajaran: filterTahun,
                        semester: filterSemester,
                      },
                    },
                  ]);
                } catch (logErr) {
                  console.warn('Gagal mencatat log SK Pemberhentian:', logErr);
                }
              }

              setSkStatus('diberhentikan');
              Alert.alert(
                'Berhasil',
                'SK Pemberhentian diterbitkan & jabatan panitia telah dilepas dari Data Pegawai.'
              );
            } catch (err: any) {
              Alert.alert('Gagal', err?.message || 'Tidak dapat menyimpan SK Pemberhentian.');
            } finally {
              setIsSaving(false);
            }
          },
        },
      ]
    );
  };

  const handleSaveSk = async () => {
    if (!canEdit) return;
    if (!form.nomor_sk.trim()) {
      return Alert.alert('Perhatian', 'Nomor SK wajib diisi.');
    }
    if (!form.ketua_nama.trim() || !form.sekretaris_nama.trim() || !form.bendahara_nama.trim()) {
      return Alert.alert('Perhatian', 'Ketua Panitia, Sekretaris, dan Bendahara wajib dipilih.');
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

      if (isNewRecord) {
        try {
          const skYear =
            new Date(`${payload.tanggal_sk}T00:00:00`).getFullYear() || new Date().getFullYear();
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

      await syncPanitiaToJabatanGuru({
        ketuaId: payload.ketua_guru_id,
        sekretarisId: payload.sekretaris_guru_id,
        bendaharaId: payload.bendahara_guru_id,
      });

      Alert.alert(
        'Berhasil',
        'SK Panitia Ujian berhasil disimpan & jabatan panitia otomatis diperbarui di Data Pegawai.'
      );
    } catch (err: any) {
      Alert.alert('Gagal Menyimpan', err?.message || 'Tidak dapat menyimpan SK Panitia.');
    } finally {
      setIsSaving(false);
    }
  };

  const handlePrintPdf = async () => {
    setIsPrinting(true);
    try {
      const isPemberhentian = activeDocTab === 'pemberhentian';
      const namaSekolah = dataLembaga?.nama_lembaga || 'SMP IT Hidayatul Mubtadi-ien';
      const yayasan = (dataLembaga?.nama_yayasan || 'YAYASAN HIDAYATUL MUBTADI-IEN').toUpperCase();
      const alamat = dataLembaga?.alamat || 'Desa Compreng Kec. Compreng Kab. Subang';
      const lokasiTtd = alamat.split('Kec.')[0]?.split('Desa ')[1]?.trim() || 'Compreng';
      const logoUrl = dataLembaga?.logo_url || '';
      const nomorAktif = isPemberhentian ? form.nomor_sk_pemberhentian : form.nomor_sk;
      const tanggalAktif = isPemberhentian ? form.tanggal_pemberhentian : form.tanggal_sk;
      const catatanAktif = isPemberhentian ? form.catatan_pemberhentian : form.catatan_tambahan;

      const panitiaRows = [
        {
          jabatan: 'Ketua Panitia',
          nama: form.ketua_nama || '-',
          tugas: isPemberhentian
            ? 'Diberhentikan dengan hormat (Tugas Selesai)'
            : 'Mengkoordinasikan seluruh persiapan, pelaksanaan, pengawasan, serta pelaporan hasil ujian.',
        },
        {
          jabatan: 'Sekretaris',
          nama: form.sekretaris_nama || '-',
          tugas: isPemberhentian
            ? 'Diberhentikan dengan hormat (Tugas Selesai)'
            : 'Menyusun administrasi ujian, jadwal, daftar hadir, berita acara, serta pengarsipan dokumen ujian.',
        },
        {
          jabatan: 'Bendahara',
          nama: form.bendahara_nama || '-',
          tugas: isPemberhentian
            ? 'Diberhentikan dengan hormat (Tugas Selesai)'
            : 'Mengelola anggaran, mencatat pemasukan dan pengeluaran operasional, serta menyusun laporan keuangan panitia.',
        },
      ];

      const html = `<!DOCTYPE html><html lang="id"><head><meta charset="UTF-8"><style>
        @page { size: A4 portrait; margin: 15mm 18mm; }
        body { font-family: Arial, Helvetica, sans-serif; font-size: 10pt; color: #000; margin: 0; line-height: 1.45; }
        .kop { display: flex; align-items: center; border-bottom: 3px double #000; padding-bottom: 8px; margin-bottom: 14px; }
        .kop img { width: 64px; height: 64px; object-fit: contain; margin-right: 12px; }
        .kop-text { flex: 1; text-align: center; }
        .kop-text .yayasan { font-size: 10pt; font-weight: bold; }
        .kop-text .sekolah { font-size: 14pt; font-weight: 900; margin: 2px 0; }
        .kop-text .meta { font-size: 8.5pt; color: #222; }
        .title { text-align: center; margin-bottom: 14px; }
        .title h1 { font-size: 11pt; margin: 0; text-decoration: underline; }
        .title p { margin: 3px 0; font-size: 9.5pt; }
        table.info { width: 100%; border-collapse: collapse; margin-bottom: 8px; }
        table.info td { vertical-align: top; padding: 2px 0; text-align: justify; }
        table.grid { width: 100%; border-collapse: collapse; margin: 8px 0 12px; font-size: 9.5pt; }
        table.grid th, table.grid td { border: 1px solid #000; padding: 5px 6px; vertical-align: top; }
        table.grid th { background: #f3f4f6; text-align: center; }
        .ttd-wrap { margin-top: 26px; display: flex; justify-content: flex-end; }
        .ttd-box { width: 230px; font-size: 9.5pt; }
      </style></head><body>
        <div class="kop">
          ${logoUrl ? `<img src="${escapeHtml(logoUrl)}" />` : ''}
          <div class="kop-text">
            <div class="yayasan">${escapeHtml(yayasan)}</div>
            <div class="sekolah">${escapeHtml(namaSekolah.toUpperCase())}</div>
            <div class="meta">NPSN: ${escapeHtml(dataLembaga?.npsn || '70004822')} &bull; ${escapeHtml(alamat)}</div>
          </div>
        </div>
        <div class="title">
          <h1>SURAT KEPUTUSAN KEPALA ${escapeHtml(namaSekolah.toUpperCase())}</h1>
          <p><b>Nomor : ${escapeHtml(nomorAktif || '-')}</b></p>
          <p style="margin-top:8px;"><b>TENTANG</b></p>
          <p><b>${isPemberhentian ? 'PEMBERHENTIAN DAN PEMBUBARAN' : 'PEMBENTUKAN'} PANITIA PELAKSANAAN ${escapeHtml(getJenisUjianFullTitle(filterJenis).toUpperCase())}<br/>SEMESTER ${escapeHtml(filterSemester.toUpperCase())} TAHUN PELAJARAN ${escapeHtml(filterTahun)}</b></p>
        </div>
        <table class="info">
          <tr><td style="width:92px;"><b>Menimbang</b></td><td style="width:12px;">:</td><td>${isPemberhentian ? `Bahwa seluruh rangkaian kegiatan ${escapeHtml(getJenisUjianFullTitle(filterJenis))} Semester ${escapeHtml(filterSemester)} Tahun Pelajaran ${escapeHtml(filterTahun)} di ${escapeHtml(namaSekolah)} telah terlaksana dengan tertib dan lancar, sehingga dipandang perlu menerbitkan Surat Keputusan Pemberhentian dan Pembubaran Panitia Ujian.` : `Bahwa dalam rangka memperlancar pelaksanaan kegiatan ${escapeHtml(getJenisUjianFullTitle(filterJenis))} Semester ${escapeHtml(filterSemester)} Tahun Pelajaran ${escapeHtml(filterTahun)} di ${escapeHtml(namaSekolah)}, dipandang perlu membentuk dan menetapkan Susunan Panitia Pelaksanaan Ujian.`}</td></tr>
          <tr><td><b>Mengingat</b></td><td>:</td><td>1. Undang-Undang Nomor 20 Tahun 2003 tentang Sistem Pendidikan Nasional.<br/>2. Kalender Pendidikan ${escapeHtml(namaSekolah)} Tahun Pelajaran ${escapeHtml(filterTahun)}.<br/>3. ${isPemberhentian ? `Surat Keputusan Kepala ${escapeHtml(namaSekolah)} Nomor ${escapeHtml(form.nomor_sk || '-')} tanggal ${escapeHtml(formatTanggalIndo(form.tanggal_sk))} tentang Pembentukan Panitia Pelaksanaan ${escapeHtml(getJenisUjianFullTitle(filterJenis))}.` : 'Hasil Rapat Dewan Guru tentang Persiapan Pelaksanaan Ujian.'}</td></tr>
        </table>
        <p style="text-align:center;font-weight:bold;margin:10px 0 6px;">MEMUTUSKAN</p>
        <table class="info">
          <tr><td style="width:92px;"><b>Menetapkan</b></td><td style="width:12px;">:</td><td></td></tr>
          <tr><td><b>Pertama</b></td><td>:</td><td>${isPemberhentian ? `Memberhentikan dengan hormat dan membubarkan Susunan Panitia Inti Pelaksanaan ${escapeHtml(getJenisUjianFullTitle(filterJenis))} Semester ${escapeHtml(filterSemester)} Tahun Pelajaran ${escapeHtml(filterTahun)} sebagaimana tercantum di bawah ini:` : `Mengangkat dan menetapkan nama-nama di bawah ini sebagai Panitia Inti Pelaksanaan ${escapeHtml(getJenisUjianFullTitle(filterJenis))} Semester ${escapeHtml(filterSemester)} Tahun Pelajaran ${escapeHtml(filterTahun)}:`}</td></tr>
        </table>
        <table class="grid">
          <thead><tr><th style="width:30px;">No</th><th style="width:110px;">Jabatan Panitia</th><th style="width:150px;">Nama Pegawai</th><th>${isPemberhentian ? 'Keterangan' : 'Uraian Tugas Pokok'}</th></tr></thead>
          <tbody>
            ${panitiaRows
              .map(
                (r, idx) =>
                  `<tr><td style="text-align:center;">${idx + 1}</td><td><b>${escapeHtml(r.jabatan)}</b></td><td><b>${escapeHtml(r.nama)}</b></td><td>${escapeHtml(r.tugas)}</td></tr>`
              )
              .join('')}
          </tbody>
        </table>
        <table class="info">
          <tr><td style="width:92px;"><b>Kedua</b></td><td style="width:12px;">:</td><td>${isPemberhentian ? `Kepala ${escapeHtml(namaSekolah)} menyampaikan terima kasih dan penghargaan setinggi-tingginya atas dedikasi serta tanggung jawab panitia selama pelaksanaan ujian.` : 'Segala biaya yang timbul akibat pelaksanaan keputusan ini dibebankan pada anggaran sekolah yang sesuai.'}</td></tr>
          <tr><td><b>Ketiga</b></td><td>:</td><td>Keputusan ini berlaku sejak tanggal ditetapkan, dan apabila di kemudian hari terdapat kekeliruan akan diperbaiki sebagaimana mestinya.</td></tr>
          ${catatanAktif.trim() ? `<tr><td><b>Keempat</b></td><td>:</td><td>${escapeHtml(catatanAktif.trim())}</td></tr>` : ''}
        </table>
        <div class="ttd-wrap">
          <div class="ttd-box">
            <div>Ditetapkan di : ${escapeHtml(lokasiTtd)}</div>
            <div>Pada tanggal : ${escapeHtml(formatTanggalIndo(tanggalAktif))}</div>
            <div style="margin-top:8px;">Kepala Sekolah,</div>
            <div style="height:64px;"></div>
            <div style="font-weight:bold;text-decoration:underline;">${escapeHtml(dataLembaga?.kepala_sekolah || '.........................')}</div>
            <div>NIP. ${escapeHtml(dataLembaga?.nip_kepsek || '-')}</div>
          </div>
        </div>
      </body></html>`;

      const { uri } = await Print.printToFileAsync({ html, base64: false });
      await Sharing.shareAsync(uri, {
        UTI: '.pdf',
        mimeType: 'application/pdf',
        dialogTitle: `${isPemberhentian ? 'SK_Pemberhentian_Panitia' : 'SK_Panitia'}_${filterJenis}_${filterSemester}.pdf`,
      });
    } catch (err: any) {
      Alert.alert('Error', err?.message || 'Gagal membuat PDF SK Panitia.');
    } finally {
      setIsPrinting(false);
    }
  };

  const showSkeleton = isInitialLoading || isLoadingSk;

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="#1E257F" />

      {/* Fixed Solid #1E257F Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.headerBtn}
          hitSlop={8}
          activeOpacity={0.75}
          accessibilityLabel="Kembali"
        >
          <ChevronLeft color="#FFFFFF" size={24} />
        </TouchableOpacity>
        <View style={styles.headerTextWrap}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            SK Panitia Ujian
          </Text>
          <Text style={styles.headerSubtitle} numberOfLines={1}>
            Ketua, Sekretaris &amp; Bendahara • {filterJenis}
          </Text>
        </View>
        <TouchableOpacity
          onPress={fetchSkForPeriod}
          disabled={showSkeleton}
          style={[styles.headerBtn, showSkeleton && { opacity: 0.5 }]}
          activeOpacity={0.75}
          accessibilityLabel="Muat ulang SK"
        >
          <RefreshCw color="#FFFFFF" size={18} />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[
          styles.scrollContent,
          {
            paddingBottom:
              (!isKeyboardVisible ? 96 : 24) + bottomSafe + keyboardHeight,
          },
        ]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
      >
        {tableMissing && (
          <View style={styles.warnBox}>
            <AlertTriangle size={18} color="#B45309" />
            <Text style={styles.warnText}>
              Tabel cbt_sk_panitia belum dijalankan di Supabase. Anda tetap bisa mencetak PDF SK
              sekarang; jalankan Backend/setup_cbt_sk_panitia.sql untuk menyimpan arsip.
            </Text>
          </View>
        )}

        {/* Tab Switcher: Pengangkatan vs Pemberhentian */}
        <View style={styles.tabRow}>
          <TouchableOpacity
            style={[styles.tabBtn, activeDocTab === 'pengangkatan' && styles.tabBtnActive]}
            onPress={() => setActiveDocTab('pengangkatan')}
            activeOpacity={0.8}
          >
            <Text
              style={[styles.tabBtnText, activeDocTab === 'pengangkatan' && styles.tabBtnTextActive]}
            >
              1. SK Pengangkatan
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.tabBtn, activeDocTab === 'pemberhentian' && styles.tabBtnDanger]}
            onPress={async () => {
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
            activeOpacity={0.8}
          >
            <Text
              style={[
                styles.tabBtnText,
                activeDocTab === 'pemberhentian' && styles.tabBtnTextActive,
              ]}
            >
              2. SK Pemberhentian
            </Text>
          </TouchableOpacity>
        </View>

        {/* Ringkasan 3 Panitia */}
        <View style={styles.summaryCard}>
          <View style={styles.cardHeaderRow}>
            <Text style={styles.sectionTitle}>Susunan Panitia Inti</Text>
            <View
              style={[
                styles.statusPill,
                skStatus === 'diberhentikan' ? styles.statusPillOff : styles.statusPillOn,
              ]}
            >
              <Text
                style={[
                  styles.statusPillText,
                  skStatus === 'diberhentikan'
                    ? styles.statusPillTextOff
                    : styles.statusPillTextOn,
                ]}
              >
                {skStatus === 'diberhentikan'
                  ? 'Diberhentikan'
                  : skRecordId
                    ? 'Aktif'
                    : 'Draft'}
              </Text>
            </View>
          </View>
          <View style={styles.roleRow}>
            <Text style={styles.roleLabel}>Ketua Panitia</Text>
            <Text style={styles.roleValue} numberOfLines={1}>
              {showSkeleton ? '—' : form.ketua_nama || 'Belum dipilih'}
            </Text>
          </View>
          <View style={styles.roleRow}>
            <Text style={styles.roleLabel}>Sekretaris</Text>
            <Text style={styles.roleValue} numberOfLines={1}>
              {showSkeleton ? '—' : form.sekretaris_nama || 'Belum dipilih'}
            </Text>
          </View>
          <View style={[styles.roleRow, { borderBottomWidth: 0, paddingBottom: 0 }]}>
            <Text style={styles.roleLabel}>Bendahara</Text>
            <Text style={styles.roleValue} numberOfLines={1}>
              {showSkeleton ? '—' : form.bendahara_nama || 'Belum dipilih'}
            </Text>
          </View>
        </View>

        {/* Form Periode & Panitia */}
        {showSkeleton ? (
          <View style={{ gap: 10 }}>
            {[1, 2, 3].map((i) => (
              <Animated.View key={i} style={[styles.skeletonCard, { opacity: skeletonAnim }]} />
            ))}
          </View>
        ) : (
          <View style={styles.card}>
            <View style={styles.cardHeaderRow}>
              <Text style={styles.sectionTitle}>Pengaturan SK Panitia</Text>
              {canEdit && (
                <TouchableOpacity
                  style={styles.syncChip}
                  onPress={handleSyncFromJabatan}
                  activeOpacity={0.8}
                >
                  <Wand2 size={13} color="#1E257F" />
                  <Text style={styles.syncChipText}>Tarik Jabatan</Text>
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.twoColRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>TAHUN PELAJARAN</Text>
                <View style={styles.pickerWrap}>
                  <Picker
                    selectedValue={filterTahun}
                    onValueChange={(v) => setFilterTahun(String(v))}
                  >
                    {tahunOptions.map((tp) => (
                      <Picker.Item key={tp} label={tp} value={tp} />
                    ))}
                  </Picker>
                </View>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>SEMESTER</Text>
                <View style={styles.pickerWrap}>
                  <Picker
                    selectedValue={filterSemester}
                    onValueChange={(v) => setFilterSemester(String(v))}
                  >
                    <Picker.Item label="Ganjil" value="Ganjil" />
                    <Picker.Item label="Genap" value="Genap" />
                  </Picker>
                </View>
              </View>
            </View>

            <View>
              <Text style={styles.fieldLabel}>JENIS UJIAN</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  selectedValue={filterJenis}
                  onValueChange={(v) => setFilterJenis(String(v))}
                >
                  {jenisUjianOptions.map((j) => (
                    <Picker.Item key={j.value} label={j.label} value={j.value} />
                  ))}
                </Picker>
              </View>
            </View>

            {activeDocTab === 'pemberhentian' ? (
              <>
                <View style={styles.warnBox}>
                  <AlertTriangle size={16} color="#B91C1C" />
                  <Text style={styles.warnText}>
                    Menerbitkan SK Pemberhentian akan melepas jabatan panitia dari Data Pegawai,
                    sementara honor panitia bulan ujian tetap tercatat aman dari arsip SK.
                  </Text>
                </View>

                <View>
                  <Text style={styles.fieldLabel}>NOMOR SK PEMBERHENTIAN</Text>
                  <TextInput
                    style={[styles.input, !canEdit && styles.inputDisabled]}
                    editable={canEdit && !isSaving}
                    value={form.nomor_sk_pemberhentian}
                    onChangeText={(t) =>
                      setForm((prev) => ({ ...prev, nomor_sk_pemberhentian: t }))
                    }
                    placeholder="421.3/099/SMP-HM/SK-PBP/2026"
                    placeholderTextColor="#94A3B8"
                  />
                </View>

                <View>
                  <Text style={styles.fieldLabel}>TANGGAL PEMBERHENTIAN (YYYY-MM-DD)</Text>
                  <TextInput
                    style={[styles.input, !canEdit && styles.inputDisabled]}
                    editable={canEdit && !isSaving}
                    value={form.tanggal_pemberhentian}
                    onChangeText={(t) =>
                      setForm((prev) => ({ ...prev, tanggal_pemberhentian: t }))
                    }
                    placeholder="2026-12-22"
                    placeholderTextColor="#94A3B8"
                  />
                </View>

                {canEdit && (
                  <TouchableOpacity
                    style={[
                      styles.btnSave,
                      { backgroundColor: '#DC2626' },
                      (isSaving || tableMissing) && { opacity: 0.55 },
                    ]}
                    onPress={handleSavePemberhentian}
                    disabled={isSaving || tableMissing}
                    activeOpacity={0.85}
                  >
                    {isSaving ? (
                      <ActivityIndicator color="#FFFFFF" size="small" />
                    ) : (
                      <Save color="#FFFFFF" size={16} />
                    )}
                    <Text style={styles.btnSaveText}>
                      {isSaving
                        ? 'Memproses...'
                        : skStatus === 'diberhentikan'
                          ? 'Perbarui SK Pemberhentian'
                          : 'Terbitkan SK & Lepas Jabatan'}
                    </Text>
                  </TouchableOpacity>
                )}
              </>
            ) : (
              <>
            <View>
              <Text style={styles.fieldLabel}>NOMOR SK</Text>
              <TextInput
                style={[styles.input, !canEdit && styles.inputDisabled]}
                editable={canEdit && !isSaving}
                value={form.nomor_sk}
                onChangeText={(t) => setForm((prev) => ({ ...prev, nomor_sk: t }))}
                placeholder="001/SK-PAN/SMPIT-HM/XII/2026"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View>
              <Text style={styles.fieldLabel}>TANGGAL PENETAPAN (YYYY-MM-DD)</Text>
              <TextInput
                style={[styles.input, !canEdit && styles.inputDisabled]}
                editable={canEdit && !isSaving}
                value={form.tanggal_sk}
                onChangeText={(t) => setForm((prev) => ({ ...prev, tanggal_sk: t }))}
                placeholder="2026-12-22"
                placeholderTextColor="#94A3B8"
              />
            </View>

            <View>
              <Text style={styles.fieldLabel}>KETUA PANITIA *</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  enabled={canEdit && !isSaving}
                  selectedValue={form.ketua_guru_id}
                  onValueChange={(v) => handleSelectPanitia('ketua', String(v))}
                >
                  <Picker.Item label="-- Pilih Ketua Panitia --" value="" />
                  {guruList.map((g) => (
                    <Picker.Item key={g.id} label={g.nama} value={String(g.id)} />
                  ))}
                </Picker>
              </View>
            </View>

            <View>
              <Text style={styles.fieldLabel}>SEKRETARIS *</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  enabled={canEdit && !isSaving}
                  selectedValue={form.sekretaris_guru_id}
                  onValueChange={(v) => handleSelectPanitia('sekretaris', String(v))}
                >
                  <Picker.Item label="-- Pilih Sekretaris --" value="" />
                  {guruList.map((g) => (
                    <Picker.Item key={g.id} label={g.nama} value={String(g.id)} />
                  ))}
                </Picker>
              </View>
            </View>

            <View>
              <Text style={styles.fieldLabel}>BENDAHARA *</Text>
              <View style={styles.pickerWrap}>
                <Picker
                  enabled={canEdit && !isSaving}
                  selectedValue={form.bendahara_guru_id}
                  onValueChange={(v) => handleSelectPanitia('bendahara', String(v))}
                >
                  <Picker.Item label="-- Pilih Bendahara --" value="" />
                  {guruList.map((g) => (
                    <Picker.Item key={g.id} label={g.nama} value={String(g.id)} />
                  ))}
                </Picker>
              </View>
            </View>

            {canEdit && (
              <TouchableOpacity
                style={[styles.btnSave, (isSaving || tableMissing) && { opacity: 0.55 }]}
                onPress={handleSaveSk}
                disabled={isSaving || tableMissing}
                activeOpacity={0.85}
              >
                {isSaving ? (
                  <ActivityIndicator color="#FFFFFF" size="small" />
                ) : (
                  <Save color="#FFFFFF" size={16} />
                )}
                <Text style={styles.btnSaveText}>
                  {isSaving ? 'Menyimpan...' : skRecordId ? 'Perbarui Arsip SK' : 'Simpan SK'}
                </Text>
              </TouchableOpacity>
            )}
              </>
            )}
          </View>
        )}
      </ScrollView>

      {/* Floating Print PDF Button */}
      {!showSkeleton && !isKeyboardVisible && (
        <View style={[styles.floatingAction, { bottom: bottomSafe + 12 }]}>
          <TouchableOpacity
            style={[styles.btnPrintFull, isPrinting && { opacity: 0.7 }]}
            onPress={handlePrintPdf}
            disabled={isPrinting}
            activeOpacity={0.85}
          >
            {isPrinting ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <>
                <Printer color="#FFFFFF" size={18} />
                <Text style={styles.btnPrintFullText}>
                  {activeDocTab === 'pemberhentian'
                    ? 'Cetak / Bagikan PDF SK Pemberhentian'
                    : 'Cetak / Bagikan PDF SK Pengangkatan'}
                </Text>
              </>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#F8F9FA' },
  header: {
    backgroundColor: '#1E257F',
    paddingBottom: 14,
    paddingHorizontal: GOLDEN.space.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: GOLDEN.space.sm,
  },
  headerBtn: {
    width: GOLDEN.space.xl,
    height: GOLDEN.space.xl,
    borderRadius: GOLDEN.radius.md,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTextWrap: { flex: 1 },
  headerTitle: { fontSize: 18, fontWeight: '700', color: '#FFFFFF' },
  headerSubtitle: { fontSize: 12, color: '#E0E7FF', marginTop: 2 },

  scroll: { flex: 1 },
  scrollContent: { padding: GOLDEN.space.md, gap: 12 },

  warnBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: '#FFFBEB',
    borderWidth: 1,
    borderColor: '#FDE68A',
    borderRadius: GOLDEN.radius.lg,
    padding: 12,
  },
  warnText: { flex: 1, fontSize: 12, color: '#92400E', lineHeight: 17 },

  tabRow: {
    flexDirection: 'row',
    backgroundColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md + 2,
    padding: 4,
    gap: 4,
  },
  tabBtn: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: GOLDEN.radius.md,
    alignItems: 'center',
  },
  tabBtnActive: { backgroundColor: '#1E257F' },
  tabBtnDanger: { backgroundColor: '#DC2626' },
  tabBtnText: { fontSize: 12, fontWeight: '700', color: '#475569' },
  tabBtnTextActive: { color: '#FFFFFF' },
  statusPill: { paddingHorizontal: 9, paddingVertical: 3, borderRadius: GOLDEN.radius.pill },
  statusPillOn: { backgroundColor: '#DCFCE7' },
  statusPillOff: { backgroundColor: '#E2E8F0' },
  statusPillText: { fontSize: 11, fontWeight: '700' },
  statusPillTextOn: { color: '#15803D' },
  statusPillTextOff: { color: '#475569' },

  summaryCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 8,
  },
  roleRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
    gap: 10,
  },
  roleLabel: { fontSize: 12.5, fontWeight: '600', color: '#64748B' },
  roleValue: { fontSize: 13.5, fontWeight: '700', color: '#0F172A', flex: 1, textAlign: 'right' },

  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: GOLDEN.radius.lg,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    padding: GOLDEN.space.md,
    gap: 11,
  },
  cardHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#1E257F' },
  syncChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#ECEEFF',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: GOLDEN.radius.pill,
  },
  syncChipText: { fontSize: 11.5, fontWeight: '700', color: '#1E257F' },

  twoColRow: { flexDirection: 'row', gap: 10 },
  fieldLabel: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748B',
    marginBottom: 4,
    letterSpacing: 0.4,
  },
  pickerWrap: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    overflow: 'hidden',
  },
  input: {
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    borderRadius: GOLDEN.radius.md,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 13.5,
    fontWeight: '600',
    color: '#0F172A',
  },
  inputDisabled: { opacity: 0.7 },

  btnSave: {
    backgroundColor: '#059669',
    minHeight: 44,
    borderRadius: GOLDEN.radius.md + 2,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 4,
  },
  btnSaveText: { color: '#FFFFFF', fontSize: 13.5, fontWeight: '700' },

  skeletonCard: { height: 110, borderRadius: GOLDEN.radius.lg, backgroundColor: '#E2E8F0' },

  floatingAction: { position: 'absolute', left: GOLDEN.space.md, right: GOLDEN.space.md },
  btnPrintFull: {
    backgroundColor: '#1E257F',
    minHeight: 48,
    paddingVertical: 13,
    borderRadius: GOLDEN.radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#1E257F',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 5,
  },
  btnPrintFullText: { color: '#FFFFFF', fontSize: 14.5, fontWeight: '700' },
});
