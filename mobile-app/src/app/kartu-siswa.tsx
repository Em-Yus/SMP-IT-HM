import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  TextInput,
  Platform,
  Alert,
  ScrollView,
  Image,
  Modal,
  RefreshControl,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
// @ts-ignore
import { supabase } from '../../services/supabaseClient';
import {
  Printer,
  Search,
  ArrowLeft,
  Users,
  Palette,
  CheckSquare,
  Square,
  X,
  Image as ImageIcon,
  Trash2,
  Check,
  RotateCcw,
  Type,
  QrCode,
  Minus,
  Plus,
  Save,
  FlipHorizontal,
} from 'lucide-react-native';
import { router } from 'expo-router';
import { Picker } from '@react-native-picker/picker';
import * as ImagePicker from 'expo-image-picker';
import CryptoJS from 'crypto-js';
import { usePullToRefresh } from '../hooks/usePullToRefresh';
import {
  CARD_DESIGN_STORAGE_KEY,
  DEFAULT_PRIMARY_COLOR,
  FONT_SIZE_MIN,
  FONT_SIZE_MAX,
  FONT_SIZE_STEP,
  QR_SIZE_MIN,
  QR_SIZE_MAX,
  QR_SIZE_DEFAULT,
  QR_SIZE_STEP,
  COLOR_PRESETS,
  CARD_ELEMENTS,
  CARD_ELEMENT_META,
  CardDesignConfig,
  clampFontSize,
  clampQrSize,
  isValidHex,
  normalizeHex,
  getContrastRatio,
  getCardPalette,
  createDefaultCardDesign,
  hasSavedDesignData,
  parseCardDesign,
  sortKelasList,
  formatTanggalLahirId,
} from '../utils/kartuSiswaHelper';

const SECRET_KEY = process.env.EXPO_PUBLIC_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';

export type Siswa = {
  id: number;
  nama: string;
  nisn: string;
  nipd: string;
  foto_url: string;
  kelas: string;
  tempat_lahir: string;
  tanggal_lahir: string;
  alamat_detail: string;
  desa: string;
  kecamatan: string;
  kabupaten: string;
  encryptedNipd?: string;
};

type CardOptions = {
  savedDesignId: number | null;
  orientation: 'portrait' | 'landscape';
  mirrorPVC: boolean;
  bgImage: string | null;
  bgImageBack: string | null;
  showFields: {
    photo: boolean;
    qrcode: boolean;
    schoolLogo: boolean;
    signature: boolean;
  };
};

const DEFAULT_CARD_OPTIONS: CardOptions = {
  savedDesignId: null,
  orientation: 'portrait',
  mirrorPVC: false,
  bgImage: null,
  bgImageBack: null,
  showFields: {
    photo: true,
    qrcode: true,
    schoolLogo: true,
    signature: true,
  },
};

const escapeHtml = (str: any) =>
  String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

export default function CetakKartu() {
  const insets = useSafeAreaInsets();
  const [allSiswa, setAllSiswa] = useState<Siswa[]>([]);
  const [dataLembaga, setDataLembaga] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedKelas, setSelectedKelas] = useState<string>('');
  const [activePreviewStudentId, setActivePreviewStudentId] = useState<number | null>(null);
  const [previewSide, setPreviewSide] = useState<'depan' | 'belakang'>('depan');

  // Popup Pilih Siswa (lintas kelas)
  const [customSelectedIds, setCustomSelectedIds] = useState<Set<number> | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftIds, setDraftIds] = useState<Set<number>>(new Set());
  const [pickerKelas, setPickerKelas] = useState<string>('SEMUA');
  const [pickerSearch, setPickerSearch] = useState('');

  // Pengaturan global kartu + desain per rombel/font/QR
  const [cardOptions, setCardOptions] = useState<CardOptions>(DEFAULT_CARD_OPTIONS);
  const [cardDesign, setCardDesign] = useState<CardDesignConfig>(createDefaultCardDesign);
  const [dbHasDesainKartu, setDbHasDesainKartu] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const dirtyRef = useRef(false);

  // Modal Pengaturan Desain (3 Tab + Live Preview)
  const [designOpen, setDesignOpen] = useState(false);
  const [designTab, setDesignTab] = useState<'warna' | 'depan' | 'belakang'>('warna');
  const [colorTargetKelas, setColorTargetKelas] = useState('');
  const [hexInput, setHexInput] = useState(DEFAULT_PRIMARY_COLOR);
  const [fontSizeDrafts, setFontSizeDrafts] = useState<Record<string, string>>({});
  const [qrSizeDraft, setQrSizeDraft] = useState<string | null>(null);
  const [isUploadingBg, setIsUploadingBg] = useState(false);
  const [isSavingSettings, setIsSavingSettings] = useState(false);

  const fetchData = useCallback(async () => {
    setIsLoading(true);
    try {
      // Muat cache desain lokal terlebih dahulu
      try {
        const localDesignStr = await AsyncStorage.getItem(CARD_DESIGN_STORAGE_KEY);
        if (localDesignStr && !dirtyRef.current) {
          setCardDesign(parseCardDesign(JSON.parse(localDesignStr)));
        }
      } catch {
        // abaikan
      }

      const [lembagaRes, siswaRes, settingsRes] = await Promise.all([
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('data_siswa')
          .select(
            'id, nama, nisn, nipd, foto_url, kelas, tempat_lahir, tanggal_lahir, alamat_detail, desa, kecamatan, kabupaten'
          )
          .neq('kelas', 'Calon Siswa')
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
        supabase
          .from('id_card_settings')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (!lembagaRes.error && lembagaRes.data) {
        setDataLembaga(lembagaRes.data);
      }

      if (siswaRes.error) throw siswaRes.error;

      const processedData: Siswa[] = (siswaRes.data || []).map((s: any) => {
        let enc = s.nipd || 'NO-DATA';
        try {
          if (CryptoJS && CryptoJS.AES) {
            enc = CryptoJS.AES.encrypt(s.nipd || 'NO-DATA', SECRET_KEY).toString();
          }
        } catch {
          enc = s.nipd || 'NO-DATA';
        }
        return {
          ...s,
          nama: s.nama || 'Tanpa Nama',
          nipd: s.nipd || '-',
          nisn: s.nisn || '-',
          kelas: s.kelas || '-',
          foto_url: s.foto_url || '',
          encryptedNipd: enc,
        };
      });
      setAllSiswa(processedData);

      const kList = sortKelasList(processedData.map((s) => s.kelas));
      if (kList.length > 0) {
        setSelectedKelas((prev) => prev || kList[0]);
      }

      if (settingsRes.data) {
        const saved = settingsRes.data;
        setCardOptions({
          savedDesignId: saved.id || null,
          orientation: saved.orientasi === 'landscape' ? 'landscape' : 'portrait',
          mirrorPVC: saved.mirror_pvc ?? false,
          bgImage: saved.bg_depan || null,
          bgImageBack: saved.bg_belakang || null,
          showFields: {
            photo: saved.tampil_foto ?? true,
            qrcode: saved.tampil_qr ?? true,
            schoolLogo: saved.tampil_logo ?? true,
            signature: saved.tampil_ttd ?? true,
          },
        });

        if (!dirtyRef.current && hasSavedDesignData(saved.desain_kartu)) {
          const parsed = parseCardDesign(saved.desain_kartu);
          setCardDesign(parsed);
          setDbHasDesainKartu(true);
          AsyncStorage.setItem(CARD_DESIGN_STORAGE_KEY, JSON.stringify(parsed)).catch(() => {});
        }
      }
    } catch (err) {
      console.error('Error fetching KartuSiswa mobile:', err);
      Alert.alert('Gagal', 'Gagal memuat data kartu siswa dari server.');
    } finally {
      setIsLoading(false);
    }
  }, []);

  const { refreshing: pullRefreshing, onRefresh: onPullRefresh } = usePullToRefresh(fetchData);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const kelasList = useMemo(() => sortKelasList(allSiswa.map((s) => s.kelas)), [allSiswa]);

  useEffect(() => {
    if (kelasList.length > 0 && (!colorTargetKelas || !kelasList.includes(colorTargetKelas))) {
      setColorTargetKelas(kelasList[0]);
    }
  }, [kelasList, colorTargetKelas]);

  const activeColorTarget = colorTargetKelas || kelasList[0] || 'VII-A';
  const activeClassColor =
    cardDesign.classColors[activeColorTarget] || DEFAULT_PRIMARY_COLOR;

  useEffect(() => {
    setHexInput(activeClassColor);
  }, [activeClassColor, activeColorTarget]);

  const sortedAll = useMemo(() => {
    const rankMap = new Map(kelasList.map((k, idx) => [k, idx]));
    return [...allSiswa].sort((a, b) => {
      const rA = rankMap.get(a.kelas) ?? 999;
      const rB = rankMap.get(b.kelas) ?? 999;
      if (rA !== rB) return rA - rB;
      return (a.nama || '').localeCompare(b.nama || '', 'id');
    });
  }, [allSiswa, kelasList]);

  const cards = useMemo(() => {
    if (customSelectedIds !== null) {
      return sortedAll.filter((s) => customSelectedIds.has(s.id));
    }
    if (!selectedKelas) return [];
    return selectedKelas === 'SEMUA'
      ? sortedAll
      : sortedAll.filter((s) => s.kelas === selectedKelas);
  }, [sortedAll, selectedKelas, customSelectedIds]);

  const totalPages = Math.ceil(cards.length / 5);

  const pickerFilteredList = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return sortedAll.filter((s) => {
      if (pickerKelas !== 'SEMUA' && s.kelas !== pickerKelas) return false;
      if (q) {
        return (
          (s.nama || '').toLowerCase().includes(q) ||
          (s.nipd || '').toLowerCase().includes(q) ||
          (s.nisn || '').toLowerCase().includes(q) ||
          (s.kelas || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [sortedAll, pickerKelas, pickerSearch]);

  const frontElements = useMemo(() => CARD_ELEMENTS.filter((el) => el.side === 'depan'), []);
  const backElements = useMemo(() => CARD_ELEMENTS.filter((el) => el.side === 'belakang'), []);

  const dummyStudent: Siswa = useMemo(
    () => ({
      id: 99999,
      nama: 'MUHAMMAD FAIZ ABDULLAH',
      nisn: '0124829105',
      nipd: '252607001',
      foto_url: '',
      kelas: activeColorTarget || 'VII-A',
      tempat_lahir: 'Subang',
      tanggal_lahir: '2012-08-17',
      alamat_detail: 'Dsn. Sukaseneng RT 02/01',
      desa: 'Compreng',
      kecamatan: 'Compreng',
      kabupaten: 'Subang',
      encryptedNipd: 'PREVIEW-SMPITHM-252607001',
    }),
    [activeColorTarget]
  );

  const activeMainPreviewStudent: Siswa = useMemo(() => {
    if (activePreviewStudentId) {
      const found = cards.find((s) => s.id === activePreviewStudentId);
      if (found) return found;
    }
    return cards[0] || dummyStudent;
  }, [cards, activePreviewStudentId, dummyStudent]);

  // Mutators dengan auto-cache AsyncStorage
  const mutateCardDesign = (updater: (prev: CardDesignConfig) => CardDesignConfig) => {
    dirtyRef.current = true;
    setHasUnsavedChanges(true);
    setCardDesign((prev) => {
      const next = updater(prev);
      AsyncStorage.setItem(CARD_DESIGN_STORAGE_KEY, JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const mutateCardOptions = (updater: (prev: CardOptions) => CardOptions) => {
    dirtyRef.current = true;
    setHasUnsavedChanges(true);
    setCardOptions(updater);
  };

  // Handlers Popup Pilih Siswa
  const openPicker = () => {
    setDraftIds(new Set(cards.map((s) => s.id)));
    setPickerKelas(customSelectedIds !== null ? 'SEMUA' : selectedKelas || 'SEMUA');
    setPickerSearch('');
    setPickerOpen(true);
  };

  const toggleDraftStudent = (id: number) => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAllVisibleInPicker = () => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      pickerFilteredList.forEach((s) => next.add(s.id));
      return next;
    });
  };

  const deselectVisibleInPicker = () => {
    setDraftIds((prev) => {
      const next = new Set(prev);
      pickerFilteredList.forEach((s) => next.delete(s.id));
      return next;
    });
  };

  const applyPickerSelection = () => {
    if (draftIds.size === 0) {
      Alert.alert('Info', 'Pilih minimal 1 siswa terlebih dahulu.');
      return;
    }
    setCustomSelectedIds(new Set(draftIds));
    setPickerOpen(false);
  };

  // Handlers Warna per Rombel
  const setClassColor = (kelasName: string, hex: string) => {
    if (!kelasName || !isValidHex(hex)) return;
    const normalized = normalizeHex(hex);
    mutateCardDesign((prev) => ({
      ...prev,
      classColors: { ...prev.classColors, [kelasName]: normalized },
    }));
  };

  const applyColorToAllClasses = (hex: string) => {
    if (!isValidHex(hex) || kelasList.length === 0) return;
    const normalized = normalizeHex(hex);
    mutateCardDesign((prev) => {
      const nextColors = { ...prev.classColors };
      kelasList.forEach((k) => {
        nextColors[k] = normalized;
      });
      return { ...prev, classColors: nextColors };
    });
  };

  const resetClassColor = (kelasName: string) => {
    if (!kelasName) return;
    mutateCardDesign((prev) => {
      const nextColors = { ...prev.classColors };
      delete nextColors[kelasName];
      return { ...prev, classColors: nextColors };
    });
  };

  const handleHexChange = (raw: string) => {
    let val = raw.toUpperCase();
    if (val && !val.startsWith('#')) val = `#${val}`;
    setHexInput(val);
    if (/^#[0-9A-F]{6}$/.test(val) && activeColorTarget) {
      setClassColor(activeColorTarget, val);
    }
  };

  const handleHexBlur = () => {
    if (isValidHex(hexInput) && activeColorTarget) {
      const norm = normalizeHex(hexInput);
      setClassColor(activeColorTarget, norm);
      setHexInput(norm);
    } else {
      setHexInput(activeClassColor);
    }
  };

  // Handlers Tipografi & QR
  const updateElementStyle = (
    key: string,
    patch: Partial<{ size: number; bold: boolean; italic: boolean }>
  ) => {
    mutateCardDesign((prev) => {
      const meta = CARD_ELEMENT_META[key];
      const current = prev.elements[key] || {
        size: meta.defaultSize,
        bold: meta.defaultBold,
        italic: meta.defaultItalic,
      };
      return {
        ...prev,
        elements: {
          ...prev.elements,
          [key]: {
            ...current,
            ...patch,
            size: patch.size !== undefined ? clampFontSize(patch.size) : current.size,
          },
        },
      };
    });
  };

  const stepElementSize = (key: string, delta: number) => {
    setFontSizeDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    const meta = CARD_ELEMENT_META[key];
    const current = cardDesign.elements[key]?.size ?? meta.defaultSize;
    updateElementStyle(key, { size: clampFontSize(current + delta) });
  };

  const commitFontDraft = (key: string, label: string) => {
    const raw = fontSizeDrafts[key];
    if (raw === undefined) return;
    setFontSizeDrafts((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    const trimmed = raw.trim().replace(',', '.');
    if (!trimmed) return;
    const num = parseFloat(trimmed);
    if (!Number.isFinite(num)) return;
    if (num < FONT_SIZE_MIN || num > FONT_SIZE_MAX) {
      Alert.alert(
        'Ukuran Font Di Luar Batas',
        `Ukuran untuk ${label} harus antara ${FONT_SIZE_MIN}pt sampai ${FONT_SIZE_MAX}pt.`
      );
      return;
    }
    updateElementStyle(key, { size: num });
  };

  const updateQrSize = (nextSize: number) => {
    setQrSizeDraft(null);
    mutateCardDesign((prev) => ({ ...prev, qrSize: clampQrSize(nextSize) }));
  };

  const commitQrDraft = () => {
    if (qrSizeDraft === null) return;
    const trimmed = qrSizeDraft.trim();
    setQrSizeDraft(null);
    if (!trimmed) return;
    const num = parseInt(trimmed, 10);
    if (!Number.isFinite(num)) return;
    if (num < QR_SIZE_MIN || num > QR_SIZE_MAX) {
      Alert.alert(
        'Ukuran QR Di Luar Batas',
        `Ukuran QR Code harus antara ${QR_SIZE_MIN}px sampai ${QR_SIZE_MAX}px.`
      );
      return;
    }
    updateQrSize(num);
  };

  const resetSideElements = (side: 'depan' | 'belakang') => {
    setFontSizeDrafts({});
    if (side === 'belakang') setQrSizeDraft(null);
    mutateCardDesign((prev) => {
      const nextElements = { ...prev.elements };
      CARD_ELEMENTS.filter((el) => el.side === side).forEach((el) => {
        nextElements[el.key] = {
          size: el.defaultSize,
          bold: el.defaultBold,
          italic: el.defaultItalic,
        };
      });
      return {
        ...prev,
        elements: nextElements,
        ...(side === 'belakang' ? { qrSize: QR_SIZE_DEFAULT } : {}),
      };
    });
  };

  const resetAllDesign = () => {
    Alert.alert(
      'Reset Semua Pengaturan',
      'Kembalikan warna kelas, orientasi, ukuran QR, dan semua font ke default?',
      [
        { text: 'Batal', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: () => {
            setFontSizeDrafts({});
            setQrSizeDraft(null);
            mutateCardDesign(() => createDefaultCardDesign());
            mutateCardOptions((prev) => ({
              ...prev,
              orientation: 'portrait',
              mirrorPVC: false,
              showFields: {
                photo: true,
                qrcode: true,
                schoolLogo: true,
                signature: true,
              },
            }));
          },
        },
      ]
    );
  };

  // Upload BG Image via ImagePicker
  const handleBgUpload = async (type: 'front' | 'back') => {
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Izin Dibutuhkan', 'Aplikasi membutuhkan izin akses galeri foto.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: false,
        quality: 0.85,
      });

      if (result.canceled || !result.assets?.length) return;

      setIsUploadingBg(true);
      const asset = result.assets[0];
      const fileExt = asset.uri.split('.').pop() || 'jpg';
      const fileName = `bg_${type}_${Date.now()}.${fileExt}`;

      const response = await fetch(asset.uri);
      const blob = await response.blob();

      const { error: uploadError } = await supabase.storage
        .from('id-card-backgrounds')
        .upload(fileName, blob, {
          contentType: `image/${fileExt === 'jpg' ? 'jpeg' : fileExt}`,
          upsert: true,
        });

      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from('id-card-backgrounds')
        .getPublicUrl(fileName);

      if (type === 'front') {
        mutateCardOptions((prev) => ({ ...prev, bgImage: urlData.publicUrl }));
      } else {
        mutateCardOptions((prev) => ({ ...prev, bgImageBack: urlData.publicUrl }));
      }
      Alert.alert(
        'Berhasil',
        `Background ${type === 'front' ? 'depan' : 'belakang'} berhasil diunggah. Klik Simpan untuk menyimpan perubahan.`
      );
    } catch (err: any) {
      console.error(err);
      Alert.alert('Gagal Mengunggah', err?.message || 'Gagal mengunggah gambar background.');
    } finally {
      setIsUploadingBg(false);
    }
  };

  // Save Settings to Supabase (with fallback jika kolom desain_kartu belum dimigrasi)
  const saveSettingsToDb = async () => {
    setIsSavingSettings(true);
    try {
      await AsyncStorage.setItem(CARD_DESIGN_STORAGE_KEY, JSON.stringify(cardDesign));

      const fallbackTheme =
        cardDesign.classColors[kelasList[0]] || activeClassColor || DEFAULT_PRIMARY_COLOR;

      const basePayload = {
        orientasi: cardOptions.orientation,
        warna_tema: fallbackTheme,
        warna_judul: fallbackTheme,
        warna_nama: '#0F172A',
        warna_identitas: '#334155',
        warna_ttd: '#0F172A',
        bg_depan: cardOptions.bgImage,
        bg_belakang: cardOptions.bgImageBack,
        mirror_pvc: cardOptions.mirrorPVC,
        tema_kartu: 'light',
        tampil_foto: cardOptions.showFields.photo,
        tampil_qr: cardOptions.showFields.qrcode,
        tampil_logo: cardOptions.showFields.schoolLogo,
        tampil_ttd: cardOptions.showFields.signature,
      };

      const fullPayload = { ...basePayload, desain_kartu: cardDesign };

      const saveRow = async (payloadObj: any) => {
        if (cardOptions.savedDesignId) {
          const { error } = await supabase
            .from('id_card_settings')
            .update(payloadObj)
            .eq('id', cardOptions.savedDesignId);
          return { id: cardOptions.savedDesignId, error };
        }
        const { data, error } = await supabase
          .from('id_card_settings')
          .insert([payloadObj])
          .select('id')
          .single();
        return { id: data?.id || null, error };
      };

      let result = await saveRow(fullPayload);
      let missingDesainCol = false;

      if (result.error) {
        const isMissing =
          /desain_kartu/i.test(result.error.message || '') ||
          result.error.code === 'PGRST204' ||
          result.error.code === '42703';
        if (isMissing) {
          missingDesainCol = true;
          result = await saveRow(basePayload);
        }
      }

      if (result.error) throw result.error;

      if (result.id) {
        setCardOptions((prev) => ({ ...prev, savedDesignId: result.id }));
      }
      dirtyRef.current = false;
      setHasUnsavedChanges(false);
      if (!missingDesainCol) setDbHasDesainKartu(true);
      setDesignOpen(false);

      if (missingDesainCol) {
        Alert.alert(
          'Tersimpan Sebagian',
          'Pengaturan dasar & BG tersimpan ke database, sedangkan warna per kelas/font/QR tersimpan lokal di perangkat ini. Jalankan Backend/setup_desain_kartu.sql di Supabase agar sinkron lintas perangkat.'
        );
      } else {
        Alert.alert(
          'Tersimpan!',
          'Warna per rombel, orientasi, BG, ukuran QR, dan tipografi berhasil disimpan ke database.'
        );
      }
    } catch (err: any) {
      console.error(err);
      Alert.alert('Gagal', err?.message || 'Gagal menyimpan pengaturan kartu.');
    } finally {
      setIsSavingSettings(false);
    }
  };

  // Helper CSS inline untuk PDF HTML (sinkron 100% dengan Web-App)
  const getHtmlFontCss = (key: string, extraCss = '') => {
    const meta = CARD_ELEMENT_META[key];
    const cfg = cardDesign.elements[key] || {
      size: meta.defaultSize,
      bold: meta.defaultBold,
      italic: meta.defaultItalic,
    };
    const weight = cfg.bold ? meta.boldWeight : 400;
    const style = cfg.italic ? 'italic' : 'normal';
    return `font-size:${cfg.size}pt;font-weight:${weight};font-style:${style};${extraCss}`;
  };

  // Helper TextStyle untuk React Native Live Preview
  const getRnTextStyle = (key: string, scale = 1.15, extra: any = {}) => {
    const meta = CARD_ELEMENT_META[key];
    const cfg = cardDesign.elements[key] || {
      size: meta.defaultSize,
      bold: meta.defaultBold,
      italic: meta.defaultItalic,
    };
    return {
      fontSize: Math.max(5, cfg.size * scale),
      fontWeight: (cfg.bold ? String(meta.boldWeight) : '400') as any,
      fontStyle: (cfg.italic ? 'italic' : 'normal') as any,
      ...extra,
    };
  };

  const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
  const schoolAddr = dataLembaga?.alamat || 'Sukaseneng - Compreng - Subang';
  const kepalaSekolah = dataLembaga?.kepala_sekolah || 'Kepala Sekolah';
  const logoSrc = dataLembaga?.logo_url || 'https://www.e-ujian.com/smpithm/logo';

  // HTML Generator PDF (5 siswa bolak-balik per lembar A4, sinkron dengan Web-App)
  const generateHTML = () => {
    const { orientation, mirrorPVC, bgImage, bgImageBack, showFields } = cardOptions;
    const isLandscape = orientation === 'landscape';
    const qrPx = clampQrSize(cardDesign.qrSize ?? QR_SIZE_DEFAULT);
    const qrPortraitMm = ((qrPx * 25.4) / 96).toFixed(1);
    const qrLandscapeMm = ((Math.min(qrPx, 130) * 25.4) / 96).toFixed(1);

    const qrMap: Record<number, string> = {};
    if (showFields.qrcode) {
      cards.forEach((s) => {
        const raw = s.encryptedNipd || s.nipd || 'NO-DATA';
        qrMap[s.id] =
          'https://api.qrserver.com/v1/create-qr-code/?size=350x350&data=' +
          encodeURIComponent(raw);
      });
    }

    const pages: Siswa[][] = [];
    for (let i = 0; i < cards.length; i += 5) {
      pages.push(cards.slice(i, i + 5));
    }

    let sheetsHTML = '';
    pages.forEach((pageStudents) => {
      let rowsHTML = '';
      pageStudents.forEach((s, idx) => {
        const palette = getCardPalette(
          cardDesign.classColors[s.kelas] || DEFAULT_PRIMARY_COLOR
        );
        const addr = [s.alamat_detail, s.desa, s.kecamatan, s.kabupaten]
          .filter(Boolean)
          .join(' - ')
          .toLowerCase();
        const ttl = `${(s.tempat_lahir || '-').toLowerCase()}, ${formatTanggalLahirId(
          s.tanggal_lahir
        )}`;
        const qrSrc = qrMap[s.id] || '';

        const bgDepanHTML = bgImage
          ? `<img src="${escapeHtml(
              bgImage
            )}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;" />`
          : `<div style="position:absolute;inset:0;z-index:0;background-color:${palette.softBg};"></div>`;

        const bgBelakangHTML = bgImageBack
          ? `<img src="${escapeHtml(
              bgImageBack
            )}" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;" />`
          : `<div style="position:absolute;inset:0;z-index:0;background-color:${palette.softBg};"></div>`;

        let frontCardContent = '';
        let backCardContent = '';

        if (isLandscape) {
          const photoHTML = showFields.photo
            ? `<div style="width:21mm;height:27mm;border-radius:6px;border:1.5pt solid #ffffff;box-shadow:0 0 0 0.75pt ${palette.softBorder};overflow:hidden;background:#f1f5f9;flex-shrink:0;display:flex;align-items:center;justify-content:center;">${
                s.foto_url
                  ? `<img src="${escapeHtml(
                      s.foto_url
                    )}" style="width:100%;height:100%;object-fit:cover;display:block;" />`
                  : '<span style="font-size:6pt;color:#94a3b8;">No Photo</span>'
              }</div>`
            : '';

          const logoHTML = showFields.schoolLogo
            ? `<img src="${escapeHtml(
                logoSrc
              )}" style="width:7mm;height:7mm;object-fit:contain;flex-shrink:0;margin-right:2mm;" />`
            : '';

          const sigHTML = showFields.signature
            ? `<div style="margin-top:auto;display:flex;justify-content:flex-end;width:100%;padding-right:1mm;">
                 <div style="text-align:center;">
                   <div style="${getHtmlFontCss(
                     'front_signature',
                     'font-style:normal;color:#334155;line-height:1.2;'
                   )}">Kepala Sekolah,</div>
                   <div style="margin-top:3.5mm;border-bottom:0.6pt solid #94a3b8;padding:0 1mm;font-family:serif;color:#0f172a;${getHtmlFontCss(
                     'front_signature',
                     'line-height:1.2;'
                   )}">${escapeHtml(kepalaSekolah)}</div>
                 </div>
               </div>`
            : '';

          frontCardContent = `
            <div style="width:87.6mm;height:56mm;position:relative;overflow:hidden;border:0.6pt solid ${palette.softBorder};background:#ffffff;box-sizing:border-box;">
              ${bgDepanHTML}
              <div style="position:absolute;top:0;left:0;height:100%;width:1.5mm;background-color:${palette.primary};z-index:10;"></div>
              <div style="display:flex;flex-direction:column;height:100%;width:100%;padding:2.5mm 2.5mm 2mm 3.5mm;box-sizing:border-box;position:relative;z-index:2;">
                <div style="display:flex;align-items:center;width:100%;margin-bottom:1mm;border-bottom:1.5pt solid ${palette.primary};padding-bottom:1mm;">
                  ${logoHTML}
                  <div style="display:flex;flex-direction:column;text-align:left;width:100%;min-width:0;">
                    <span style="text-transform:uppercase;line-height:1.15;color:${palette.titleOnLight};${getHtmlFontCss(
            'front_school_name'
          )}">${escapeHtml(schoolName)}</span>
                    <span style="margin-top:1px;line-height:1.15;color:#475569;${getHtmlFontCss(
                      'front_school_address'
                    )}">${escapeHtml(schoolAddr)}</span>
                  </div>
                </div>
                <div style="display:flex;flex:1;gap:3mm;align-items:center;overflow:hidden;">
                  ${photoHTML}
                  <div style="flex:1;display:flex;flex-direction:column;height:100%;justify-content:flex-start;min-width:0;">
                    <div style="text-transform:uppercase;line-height:1.2;border-bottom:0.6pt solid ${palette.dividerBorder};padding-bottom:0.5mm;margin-bottom:1mm;color:#0f172a;${getHtmlFontCss(
            'front_student_name'
          )}">${escapeHtml(s.nama)}</div>
                    <table style="width:100%;line-height:1.3;color:#334155;border-collapse:collapse;">
                      <tr><td style="width:11.5mm;vertical-align:top;color:#475569;${getHtmlFontCss(
                        'front_bio_label'
                      )}">NIPD</td><td style="width:2mm;vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;color:#0f172a;${getHtmlFontCss(
            'front_bio_nipd'
          )}">${escapeHtml(s.nipd || '-')}</td></tr>
                      <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                        'front_bio_label'
                      )}">NISN</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_nisn'
          )}">${escapeHtml(s.nisn || '-')}</td></tr>
                      <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                        'front_bio_label'
                      )}">Kelas</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;color:${palette.titleOnLight};${getHtmlFontCss(
            'front_bio_kelas'
          )}">${escapeHtml(s.kelas || '-')}</td></tr>
                      <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                        'front_bio_label'
                      )}">TTL</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;text-transform:capitalize;${getHtmlFontCss(
            'front_bio_ttl'
          )}">${escapeHtml(ttl)}</td></tr>
                      <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                        'front_bio_label'
                      )}">Alamat</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;text-transform:capitalize;${getHtmlFontCss(
            'front_bio_alamat'
          )}">${escapeHtml(addr || '-')}</td></tr>
                    </table>
                    ${sigHTML}
                  </div>
                </div>
              </div>
            </div>`;

          const qrHTML =
            showFields.qrcode && qrSrc
              ? `<div style="display:flex;flex-direction:column;align-items:center;justify-content:center;flex-shrink:0;border-left:0.6pt solid ${palette.dividerBorder};padding-left:2.5mm;padding-right:1mm;">
                   <div style="background:#ffffff;padding:1.5mm;border-radius:8px;border:0.75pt solid ${palette.qrBorder};display:flex;align-items:center;justify-content:center;">
                     <img src="${qrSrc}" style="width:${qrLandscapeMm}mm;height:${qrLandscapeMm}mm;display:block;" />
                   </div>
                 </div>`
              : '';

          backCardContent = `
            <div style="width:87.6mm;height:56mm;position:relative;overflow:hidden;border:0.6pt solid ${palette.softBorder};background:#ffffff;box-sizing:border-box;">
              ${bgBelakangHTML}
              <div style="position:absolute;top:0;right:0;height:100%;width:1.5mm;background-color:${palette.primary};z-index:10;"></div>
              <div style="display:flex;align-items:center;height:100%;width:100%;padding:2.5mm 3.5mm 2.5mm 3mm;gap:2mm;box-sizing:border-box;position:relative;z-index:2;">
                <div style="flex:1;display:flex;flex-direction:column;justify-content:center;padding-left:1mm;">
                  <div style="text-transform:uppercase;margin-bottom:1.5mm;border-bottom:1pt solid ${palette.dividerBorder};padding-bottom:0.5mm;width:fit-content;color:${palette.titleOnLight};${getHtmlFontCss(
            'back_title'
          )}">Ketentuan Kartu</div>
                  <ol style="line-height:1.45;color:#334155;margin:0;padding-left:3.5mm;${getHtmlFontCss(
                    'back_rules'
                  )}">
                    <li>Kartu ini adalah identitas resmi peserta didik.</li>
                    <li>Wajib dibawa dan dipakai selama berada di sekolah.</li>
                    <li>Digunakan untuk presensi kehadiran &amp; administrasi.</li>
                    <li>Apabila hilang atau rusak, melapor kepada pihak sekolah.</li>
                  </ol>
                  <div style="margin-top:2mm;color:#475569;${getHtmlFontCss(
                    'back_footer'
                  )}">** Berlaku selama menjadi siswa **</div>
                </div>
                ${qrHTML}
              </div>
            </div>`;
        } else {
          // PORTRAIT (56mm x 87.6mm, diputar ±90deg)
          const photoHTML = showFields.photo
            ? `<div style="width:21.5mm;height:27mm;border-radius:6px;border:1.5pt solid #ffffff;box-shadow:0 0 0 0.75pt ${palette.softBorder};overflow:hidden;background:#f1f5f9;display:flex;align-items:center;justify-content:center;margin:0 auto 1.5mm auto;flex-shrink:0;">${
                s.foto_url
                  ? `<img src="${escapeHtml(
                      s.foto_url
                    )}" style="width:100%;height:100%;object-fit:cover;display:block;" />`
                  : '<span style="font-size:6pt;color:#94a3b8;">No Photo</span>'
              }</div>`
            : '';

          const logoHTML = showFields.schoolLogo
            ? `<img src="${escapeHtml(
                logoSrc
              )}" style="width:7mm;height:7mm;object-fit:contain;flex-shrink:0;margin-right:1.5mm;" />`
            : '';

          const sigHTML = showFields.signature
            ? `<div style="margin-top:auto;display:flex;justify-content:flex-end;width:100%;padding-right:1mm;box-sizing:border-box;">
                 <div style="text-align:center;">
                   <div style="${getHtmlFontCss(
                     'front_signature',
                     'font-style:normal;color:#334155;line-height:1.2;'
                   )}">Kepala Sekolah,</div>
                   <div style="margin-top:3.5mm;border-bottom:0.6pt solid #94a3b8;padding:0 1mm;font-family:serif;color:#0f172a;${getHtmlFontCss(
                     'front_signature',
                     'line-height:1.2;'
                   )}">${escapeHtml(kepalaSekolah)}</div>
                 </div>
               </div>`
            : '';

          frontCardContent = `
            <div class="print-rotate-90" style="width:56mm;height:87.6mm;position:relative;overflow:hidden;border:0.6pt solid ${palette.softBorder};background:#ffffff;box-sizing:border-box;transform-origin:center;flex-shrink:0;">
              ${bgDepanHTML}
              <div style="position:absolute;top:0;left:0;width:100%;height:1.5mm;background-color:${palette.primary};z-index:10;"></div>
              <div style="display:flex;flex-direction:column;height:100%;width:100%;padding:3.2mm 2.5mm 2.2mm 2.5mm;box-sizing:border-box;position:relative;z-index:2;">
                <div style="display:flex;align-items:center;width:100%;margin-bottom:1.5mm;">
                  ${logoHTML}
                  <div style="display:flex;flex-direction:column;text-align:left;border-bottom:1.4pt solid ${palette.primary};padding-bottom:0.5mm;width:100%;min-width:0;">
                    <span style="text-transform:uppercase;line-height:1.15;color:${palette.titleOnLight};${getHtmlFontCss(
            'front_school_name'
          )}">${escapeHtml(schoolName)}</span>
                    <span style="margin-top:1px;line-height:1.15;color:#475569;${getHtmlFontCss(
                      'front_school_address'
                    )}">${escapeHtml(schoolAddr)}</span>
                  </div>
                </div>
                <div style="display:flex;flex-direction:column;align-items:center;flex:1;width:100%;">
                  ${photoHTML}
                  <div style="text-align:center;text-transform:uppercase;line-height:1.2;width:100%;color:#0f172a;${getHtmlFontCss(
                    'front_student_name'
                  )}">${escapeHtml(s.nama)}</div>
                  <div style="letter-spacing:0.6px;border-bottom:0.6pt solid ${palette.dividerBorder};padding-bottom:0.5mm;margin:0.5mm auto 1mm auto;text-align:center;width:66%;color:${palette.titleOnLight};${getHtmlFontCss(
            'front_student_subtitle'
          )}">PESERTA DIDIK</div>
                  <table style="width:100%;line-height:1.28;color:#334155;border-collapse:collapse;">
                    <tr><td style="width:11mm;vertical-align:top;color:#475569;${getHtmlFontCss(
                      'front_bio_label'
                    )}">NIPD</td><td style="width:2mm;vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;color:#0f172a;${getHtmlFontCss(
            'front_bio_nipd'
          )}">${escapeHtml(s.nipd || '-')}</td></tr>
                    <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                      'front_bio_label'
                    )}">NISN</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_nisn'
          )}">${escapeHtml(s.nisn || '-')}</td></tr>
                    <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                      'front_bio_label'
                    )}">Kelas</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;color:${palette.titleOnLight};${getHtmlFontCss(
            'front_bio_kelas'
          )}">${escapeHtml(s.kelas || '-')}</td></tr>
                    <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                      'front_bio_label'
                    )}">TTL</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;text-transform:capitalize;${getHtmlFontCss(
            'front_bio_ttl'
          )}">${escapeHtml(ttl)}</td></tr>
                    <tr><td style="vertical-align:top;color:#475569;${getHtmlFontCss(
                      'front_bio_label'
                    )}">Alamat</td><td style="vertical-align:top;${getHtmlFontCss(
            'front_bio_label'
          )}">:</td><td style="vertical-align:top;text-transform:capitalize;${getHtmlFontCss(
            'front_bio_alamat'
          )}">${escapeHtml(addr || '-')}</td></tr>
                  </table>
                  ${sigHTML}
                </div>
              </div>
            </div>`;

          const qrHTML =
            showFields.qrcode && qrSrc
              ? `<div style="background:#ffffff;padding:1.5mm;border-radius:8px;border:0.75pt solid ${palette.qrBorder};display:flex;align-items:center;justify-content:center;">
                   <img src="${qrSrc}" style="width:${qrPortraitMm}mm;height:${qrPortraitMm}mm;display:block;" />
                 </div>`
              : '';

          backCardContent = `
            <div class="print-rotate-minus-90" style="width:56mm;height:87.6mm;position:relative;overflow:hidden;border:0.6pt solid ${palette.softBorder};background:#ffffff;box-sizing:border-box;transform-origin:center;flex-shrink:0;">
              ${bgBelakangHTML}
              <div style="position:absolute;top:0;left:0;width:100%;height:1.5mm;background-color:${palette.primary};z-index:10;"></div>
              <div style="position:relative;z-index:2;display:flex;flex-direction:column;height:100%;width:100%;padding:3.5mm 3mm 2.5mm 3mm;box-sizing:border-box;text-align:center;">
                <div>
                  <div style="text-transform:uppercase;margin-bottom:1.5mm;border-bottom:1pt solid ${palette.dividerBorder};padding-bottom:0.5mm;display:inline-block;color:${palette.titleOnLight};${getHtmlFontCss(
            'back_title'
          )}">Ketentuan Kartu</div>
                  <ol style="line-height:1.45;color:#334155;margin:0;padding-left:3.5mm;text-align:left;${getHtmlFontCss(
                    'back_rules'
                  )}">
                    <li>Kartu ini adalah identitas resmi peserta didik.</li>
                    <li>Wajib dibawa dan dipakai selama berada di sekolah.</li>
                    <li>Digunakan untuk presensi kehadiran &amp; administrasi.</li>
                    <li>Apabila hilang/rusak, segera melapor.</li>
                  </ol>
                  <div style="margin-top:1.5mm;color:#475569;${getHtmlFontCss(
                    'back_footer'
                  )}">** Berlaku selama menjadi siswa **</div>
                </div>
                <div style="margin-top:auto;display:flex;flex-direction:column;align-items:center;margin-bottom:1mm;">
                  ${qrHTML}
                </div>
              </div>
            </div>`;
        }

        const mirrorStyle = mirrorPVC ? 'transform:scaleX(-1);' : '';
        const mb = idx === pageStudents.length - 1 ? '0' : '2mm';
        rowsHTML += `<div class="card-row" style="margin-bottom:${mb};">
          <div class="card-wrapper" style="${mirrorStyle}">${frontCardContent}</div>
          <div class="card-wrapper" style="${mirrorStyle}">${backCardContent}</div>
        </div>\n`;
      });
      sheetsHTML += `<div class="a4-sheet">\n${rowsHTML}</div>\n`;
    });

    return `<!DOCTYPE html><html><head>
      <meta name="viewport" content="width=device-width,initial-scale=1" />
      <style>
        @page{size:A4 portrait;margin:0;}
        *{box-sizing:border-box;}
        body{margin:0;padding:0;background:white;-webkit-print-color-adjust:exact;print-color-adjust:exact;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;}
        .a4-sheet{width:210mm;height:297mm;min-height:297mm;max-height:297mm;overflow:hidden;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;padding-top:4.5mm;box-sizing:border-box;page-break-after:always;break-after:page;background:white;margin:0 auto;}
        .card-row{display:flex;justify-content:center;align-items:center;width:100%;gap:8mm;page-break-inside:avoid;break-inside:avoid;}
        .card-wrapper{width:87.6mm;height:56mm;display:flex;align-items:center;justify-content:center;flex-shrink:0;position:relative;box-sizing:border-box;}
        .print-rotate-90{transform:rotate(90deg);}
        .print-rotate-minus-90{transform:rotate(-90deg);}
      </style>
    </head><body>${sheetsHTML}</body></html>`;
  };

  const handlePrint = async () => {
    if (cards.length === 0) {
      Alert.alert('Info', 'Pilih kelas atau minimal satu siswa untuk dicetak.');
      return;
    }

    let Print;
    try {
      Print = require('expo-print');
    } catch {
      Alert.alert(
        'Update Diperlukan',
        'Fitur cetak membutuhkan modul expo-print. Silakan gunakan build APK terbaru.'
      );
      return;
    }

    try {
      const html = generateHTML();
      await Print.printAsync({ html });
    } catch (err) {
      console.error(err);
      Alert.alert('Gagal', 'Terjadi kesalahan saat mencetak kartu.');
    }
  };

  // Komponen Live Preview 1 Kartu (digunakan di halaman utama & di dalam modal desain)
  const renderCardPreview = (siswa: Siswa, side: 'depan' | 'belakang') => {
    const isLandscape = cardOptions.orientation === 'landscape';
    const palette = getCardPalette(
      cardDesign.classColors[siswa.kelas] || DEFAULT_PRIMARY_COLOR
    );
    const bgUrl = side === 'belakang' ? cardOptions.bgImageBack : cardOptions.bgImage;
    const addr = [siswa.alamat_detail, siswa.desa, siswa.kecamatan, siswa.kabupaten]
      .filter(Boolean)
      .join(' - ');
    const ttl = `${siswa.tempat_lahir || '-'}, ${formatTanggalLahirId(siswa.tanggal_lahir)}`;
    const qrRaw = siswa.encryptedNipd || siswa.nipd || 'SMPITHM';
    const qrUrl = `https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(
      qrRaw
    )}`;
    const previewQrSize = Math.round(
      clampQrSize(cardDesign.qrSize ?? QR_SIZE_DEFAULT) * (isLandscape ? 0.65 : 0.72)
    );

    if (isLandscape) {
      return (
        <View style={[styles.cardBoxLandscape, { borderColor: palette.softBorder }]}>
          {bgUrl ? (
            <Image source={{ uri: bgUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.softBg }]} />
          )}
          <View
            style={{
              position: 'absolute',
              top: 0,
              [side === 'belakang' ? 'right' : 'left']: 0,
              width: 5,
              height: '100%',
              backgroundColor: palette.primary,
              zIndex: 10,
            }}
          />

          {side === 'depan' ? (
            <View style={{ flex: 1, padding: 8, paddingLeft: 12, zIndex: 2 }}>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  borderBottomWidth: 1.5,
                  borderBottomColor: palette.primary,
                  paddingBottom: 3,
                  marginBottom: 5,
                }}
              >
                {cardOptions.showFields.schoolLogo && (
                  <Image
                    source={{ uri: logoSrc }}
                    style={{ width: 22, height: 22, marginRight: 6 }}
                    resizeMode="contain"
                  />
                )}
                <View style={{ flex: 1 }}>
                  <Text
                    style={getRnTextStyle('front_school_name', 1.05, {
                      color: palette.titleOnLight,
                      textTransform: 'uppercase',
                    })}
                    numberOfLines={1}
                  >
                    {schoolName}
                  </Text>
                  <Text
                    style={getRnTextStyle('front_school_address', 1.05, { color: '#475569' })}
                    numberOfLines={1}
                  >
                    {schoolAddr}
                  </Text>
                </View>
              </View>

              <View style={{ flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center' }}>
                {cardOptions.showFields.photo && (
                  <View style={[styles.photoBox, { borderColor: palette.softBorder }]}>
                    {siswa.foto_url ? (
                      <Image
                        source={{ uri: siswa.foto_url }}
                        style={{ width: '100%', height: '100%' }}
                        resizeMode="cover"
                      />
                    ) : (
                      <Text style={{ fontSize: 7, color: '#94a3b8' }}>No Photo</Text>
                    )}
                  </View>
                )}
                <View style={{ flex: 1, height: '100%' }}>
                  <Text
                    style={getRnTextStyle('front_student_name', 1.0, {
                      color: '#0f172a',
                      textTransform: 'uppercase',
                      borderBottomWidth: 0.5,
                      borderBottomColor: palette.dividerBorder,
                      paddingBottom: 2,
                      marginBottom: 3,
                    })}
                    numberOfLines={1}
                  >
                    {siswa.nama}
                  </Text>
                  <Text style={getRnTextStyle('front_bio_nipd', 1.05, { color: '#0f172a' })}>
                    NIPD: {siswa.nipd || '-'}
                  </Text>
                  <Text style={getRnTextStyle('front_bio_nisn', 1.05, { color: '#334155' })}>
                    NISN: {siswa.nisn || '-'}
                  </Text>
                  <Text
                    style={getRnTextStyle('front_bio_kelas', 1.05, {
                      color: palette.titleOnLight,
                    })}
                  >
                    Kelas: {siswa.kelas || '-'}
                  </Text>
                  <Text
                    style={getRnTextStyle('front_bio_ttl', 1.05, { color: '#334155' })}
                    numberOfLines={1}
                  >
                    TTL: {ttl}
                  </Text>
                  <Text
                    style={getRnTextStyle('front_bio_alamat', 1.05, { color: '#334155' })}
                    numberOfLines={1}
                  >
                    Alamat: {addr || '-'}
                  </Text>

                  {cardOptions.showFields.signature && (
                    <View style={{ marginTop: 'auto', alignSelf: 'flex-end', alignItems: 'center' }}>
                      <Text
                        style={getRnTextStyle('front_signature', 0.95, {
                          color: '#334155',
                          fontStyle: 'normal',
                        })}
                      >
                        Kepala Sekolah,
                      </Text>
                      <Text
                        style={getRnTextStyle('front_signature', 0.95, {
                          color: '#0f172a',
                          marginTop: 5,
                          borderBottomWidth: 0.5,
                          borderBottomColor: '#94a3b8',
                        })}
                      >
                        {kepalaSekolah}
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </View>
          ) : (
            <View
              style={{
                flex: 1,
                flexDirection: 'row',
                alignItems: 'center',
                padding: 8,
                paddingRight: 12,
                gap: 8,
                zIndex: 2,
              }}
            >
              <View style={{ flex: 1 }}>
                <Text
                  style={getRnTextStyle('back_title', 1.05, {
                    color: palette.titleOnLight,
                    textTransform: 'uppercase',
                    borderBottomWidth: 1,
                    borderBottomColor: palette.dividerBorder,
                    alignSelf: 'flex-start',
                    marginBottom: 4,
                  })}
                >
                  Ketentuan Kartu
                </Text>
                <Text style={getRnTextStyle('back_rules', 1.05, { color: '#334155' })}>
                  1. Kartu ini identitas resmi peserta didik.{'\n'}
                  2. Wajib dibawa saat berada di sekolah.{'\n'}
                  3. Digunakan untuk presensi &amp; administrasi.{'\n'}
                  4. Bila hilang/rusak, segera melapor.
                </Text>
                <Text
                  style={getRnTextStyle('back_footer', 1.05, {
                    color: '#475569',
                    marginTop: 4,
                  })}
                >
                  ** Berlaku selama menjadi siswa **
                </Text>
              </View>
              {cardOptions.showFields.qrcode && (
                <View
                  style={{
                    borderLeftWidth: 1,
                    borderLeftColor: palette.dividerBorder,
                    paddingLeft: 8,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <View
                    style={{
                      backgroundColor: '#fff',
                      padding: 4,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: palette.qrBorder,
                    }}
                  >
                    <Image
                      source={{ uri: qrUrl }}
                      style={{
                        width: Math.min(previewQrSize, 84),
                        height: Math.min(previewQrSize, 84),
                      }}
                    />
                  </View>
                </View>
              )}
            </View>
          )}
        </View>
      );
    }

    // PORTRAIT PREVIEW
    return (
      <View style={[styles.cardBoxPortrait, { borderColor: palette.softBorder }]}>
        {bgUrl ? (
          <Image source={{ uri: bgUrl }} style={StyleSheet.absoluteFill} resizeMode="cover" />
        ) : (
          <View style={[StyleSheet.absoluteFill, { backgroundColor: palette.softBg }]} />
        )}
        <View
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            height: 4,
            backgroundColor: palette.primary,
            zIndex: 10,
          }}
        />

        {side === 'depan' ? (
          <View style={{ flex: 1, padding: 8, paddingTop: 10, zIndex: 2 }}>
            <View
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                borderBottomWidth: 1.5,
                borderBottomColor: palette.primary,
                paddingBottom: 3,
                marginBottom: 6,
              }}
            >
              {cardOptions.showFields.schoolLogo && (
                <Image
                  source={{ uri: logoSrc }}
                  style={{ width: 20, height: 20, marginRight: 5 }}
                  resizeMode="contain"
                />
              )}
              <View style={{ flex: 1 }}>
                <Text
                  style={getRnTextStyle('front_school_name', 1.0, {
                    color: palette.titleOnLight,
                    textTransform: 'uppercase',
                  })}
                  numberOfLines={1}
                >
                  {schoolName}
                </Text>
                <Text
                  style={getRnTextStyle('front_school_address', 1.0, { color: '#475569' })}
                  numberOfLines={1}
                >
                  {schoolAddr}
                </Text>
              </View>
            </View>

            <View style={{ alignItems: 'center', flex: 1 }}>
              {cardOptions.showFields.photo && (
                <View style={[styles.photoBoxPortrait, { borderColor: palette.softBorder }]}>
                  {siswa.foto_url ? (
                    <Image
                      source={{ uri: siswa.foto_url }}
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="cover"
                    />
                  ) : (
                    <Text style={{ fontSize: 6, color: '#94a3b8' }}>No Photo</Text>
                  )}
                </View>
              )}

              <Text
                style={getRnTextStyle('front_student_name', 0.95, {
                  color: '#0f172a',
                  textAlign: 'center',
                  textTransform: 'uppercase',
                })}
                numberOfLines={2}
              >
                {siswa.nama}
              </Text>
              <Text
                style={getRnTextStyle('front_student_subtitle', 0.95, {
                  color: palette.titleOnLight,
                  borderBottomWidth: 0.6,
                  borderBottomColor: palette.dividerBorder,
                  paddingBottom: 2,
                  marginBottom: 4,
                  width: '70%',
                  textAlign: 'center',
                })}
              >
                PESERTA DIDIK
              </Text>

              <View style={{ width: '100%', paddingHorizontal: 2 }}>
                <Text style={getRnTextStyle('front_bio_nipd', 0.98, { color: '#0f172a' })}>
                  NIPD: {siswa.nipd || '-'}
                </Text>
                <Text style={getRnTextStyle('front_bio_nisn', 0.98, { color: '#334155' })}>
                  NISN: {siswa.nisn || '-'}
                </Text>
                <Text
                  style={getRnTextStyle('front_bio_kelas', 0.98, {
                    color: palette.titleOnLight,
                  })}
                >
                  Kelas: {siswa.kelas || '-'}
                </Text>
                <Text
                  style={getRnTextStyle('front_bio_ttl', 0.98, { color: '#334155' })}
                  numberOfLines={1}
                >
                  TTL: {ttl}
                </Text>
                <Text
                  style={getRnTextStyle('front_bio_alamat', 0.98, { color: '#334155' })}
                  numberOfLines={2}
                >
                  Alamat: {addr || '-'}
                </Text>
              </View>

              {cardOptions.showFields.signature && (
                <View style={{ marginTop: 'auto', alignSelf: 'flex-end', alignItems: 'center' }}>
                  <Text
                    style={getRnTextStyle('front_signature', 0.9, {
                      color: '#334155',
                      fontStyle: 'normal',
                    })}
                  >
                    Kepala Sekolah,
                  </Text>
                  <Text
                    style={getRnTextStyle('front_signature', 0.9, {
                      color: '#0f172a',
                      marginTop: 5,
                      borderBottomWidth: 0.5,
                      borderBottomColor: '#94a3b8',
                    })}
                  >
                    {kepalaSekolah}
                  </Text>
                </View>
              )}
            </View>
          </View>
        ) : (
          <View
            style={{
              flex: 1,
              padding: 10,
              paddingTop: 12,
              alignItems: 'center',
              zIndex: 2,
            }}
          >
            <Text
              style={getRnTextStyle('back_title', 1.0, {
                color: palette.titleOnLight,
                textTransform: 'uppercase',
                borderBottomWidth: 1,
                borderBottomColor: palette.dividerBorder,
                marginBottom: 5,
              })}
            >
              Ketentuan Kartu
            </Text>
            <Text
              style={getRnTextStyle('back_rules', 0.98, {
                color: '#334155',
                width: '100%',
              })}
            >
              1. Identitas resmi peserta didik.{'\n'}
              2. Wajib dibawa saat di sekolah.{'\n'}
              3. Untuk presensi &amp; administrasi.{'\n'}
              4. Bila hilang/rusak, segera melapor.
            </Text>
            <Text
              style={getRnTextStyle('back_footer', 0.95, {
                color: '#475569',
                marginTop: 4,
              })}
            >
              ** Berlaku selama menjadi siswa **
            </Text>

            {cardOptions.showFields.qrcode && (
              <View
                style={{
                  marginTop: 'auto',
                  backgroundColor: '#fff',
                  padding: 5,
                  borderRadius: 10,
                  borderWidth: 1,
                  borderColor: palette.qrBorder,
                }}
              >
                <Image
                  source={{ uri: qrUrl }}
                  style={{
                    width: Math.min(previewQrSize, 112),
                    height: Math.min(previewQrSize, 112),
                  }}
                />
              </View>
            )}
          </View>
        )}
      </View>
    );
  };

  const renderElementControlsList = (
    elements: typeof CARD_ELEMENTS,
    side: 'depan' | 'belakang'
  ) => (
    <View style={{ gap: 10 }}>
      <View
        style={{
          flexDirection: 'row',
          justifyContent: 'space-between',
          alignItems: 'center',
        }}
      >
        <Text style={{ fontSize: 12, color: '#64748b', flex: 1, paddingRight: 8 }}>
          Atur ukuran (pt), Bold (B), dan Italic (I) tiap elemen {side}.
        </Text>
        <TouchableOpacity
          onPress={() => resetSideElements(side)}
          style={styles.smallOutlineBtn}
        >
          <RotateCcw size={12} color="#475569" />
          <Text style={styles.smallOutlineBtnText}>
            {side === 'depan' ? 'Reset Depan' : 'Reset Belakang'}
          </Text>
        </TouchableOpacity>
      </View>

      {elements.map((meta) => {
        const cfg = cardDesign.elements[meta.key] || {
          size: meta.defaultSize,
          bold: meta.defaultBold,
          italic: meta.defaultItalic,
        };
        const isModified =
          cfg.size !== meta.defaultSize ||
          cfg.bold !== meta.defaultBold ||
          cfg.italic !== meta.defaultItalic;

        return (
          <View
            key={meta.key}
            style={[
              styles.elemRow,
              isModified && { borderColor: '#1E257F60', backgroundColor: '#ECEEFF55' },
            ]}
          >
            <View style={{ flex: 1, paddingRight: 8 }}>
              <Text style={styles.elemLabel}>{meta.label}</Text>
              <Text style={styles.elemSub}>
                Default: {meta.defaultSize}pt
                {meta.defaultBold ? ' • Bold' : ''}
                {meta.defaultItalic ? ' • Italic' : ''}
              </Text>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <View style={styles.stepperBox}>
                <TouchableOpacity
                  onPress={() => stepElementSize(meta.key, -FONT_SIZE_STEP)}
                  disabled={cfg.size <= FONT_SIZE_MIN}
                  style={styles.stepperBtn}
                >
                  <Minus size={12} color={cfg.size <= FONT_SIZE_MIN ? '#cbd5e1' : '#334155'} />
                </TouchableOpacity>
                <TextInput
                  value={
                    fontSizeDrafts[meta.key] !== undefined
                      ? fontSizeDrafts[meta.key]
                      : String(cfg.size)
                  }
                  onFocus={() =>
                    setFontSizeDrafts((prev) => ({ ...prev, [meta.key]: String(cfg.size) }))
                  }
                  onChangeText={(txt) => {
                    if (!/^[0-9.,]*$/.test(txt)) return;
                    setFontSizeDrafts((prev) => ({ ...prev, [meta.key]: txt }));
                    const norm = txt.replace(',', '.');
                    if (norm !== '' && !norm.endsWith('.')) {
                      const n = parseFloat(norm);
                      if (Number.isFinite(n) && n >= FONT_SIZE_MIN && n <= FONT_SIZE_MAX) {
                        updateElementStyle(meta.key, { size: n });
                      }
                    }
                  }}
                  onBlur={() => commitFontDraft(meta.key, meta.label)}
                  keyboardType="decimal-pad"
                  style={styles.stepperInput}
                />
                <TouchableOpacity
                  onPress={() => stepElementSize(meta.key, FONT_SIZE_STEP)}
                  disabled={cfg.size >= FONT_SIZE_MAX}
                  style={styles.stepperBtn}
                >
                  <Plus size={12} color={cfg.size >= FONT_SIZE_MAX ? '#cbd5e1' : '#334155'} />
                </TouchableOpacity>
              </View>

              <TouchableOpacity
                onPress={() => updateElementStyle(meta.key, { bold: !cfg.bold })}
                style={[styles.styleToggleBtn, cfg.bold && styles.styleToggleBtnActive]}
              >
                <Text style={[styles.styleToggleText, cfg.bold && styles.styleToggleTextActive]}>
                  B
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => updateElementStyle(meta.key, { italic: !cfg.italic })}
                style={[styles.styleToggleBtn, cfg.italic && styles.styleToggleBtnActive]}
              >
                <Text
                  style={[
                    styles.styleToggleText,
                    { fontStyle: 'italic' },
                    cfg.italic && styles.styleToggleTextActive,
                  ]}
                >
                  I
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        );
      })}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={[styles.header, { paddingTop: Math.max(insets.top + 10, 44) }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', flex: 1 }}>
          <TouchableOpacity style={styles.headerBack} onPress={() => router.back()}>
            <ArrowLeft color="#fff" size={22} />
          </TouchableOpacity>
          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle}>Cetak Kartu Siswa</Text>
            <Text style={styles.headerSub}>PVC 56×87.6mm • 5 siswa/lembar A4</Text>
          </View>
        </View>

        <TouchableOpacity
          style={[styles.printBtnTop, cards.length === 0 && { opacity: 0.55 }]}
          onPress={handlePrint}
          disabled={cards.length === 0}
        >
          <Printer size={16} color={cards.length > 0 ? '#1E257F' : '#94a3b8'} />
          <Text
            style={[
              styles.printBtnTextTop,
              { color: cards.length > 0 ? '#1E257F' : '#94a3b8' },
            ]}
          >
            Cetak ({cards.length})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        refreshControl={
          <RefreshControl
            refreshing={pullRefreshing}
            onRefresh={onPullRefresh}
            colors={['#1E257F']}
            tintColor="#1E257F"
          />
        }
        contentContainerStyle={{ padding: 14, paddingBottom: Math.max(insets.bottom + 32, 48) }}
      >
        {/* Bar Kontrol Atas (Pola SDN Sukaseneng) */}
        <View style={styles.controlCard}>
          <Text style={styles.controlLabel}>PILIH KELAS</Text>
          <View style={styles.pickerWrap}>
            <Picker
              selectedValue={selectedKelas}
              onValueChange={(val) => {
                setSelectedKelas(val);
                setCustomSelectedIds(null);
                setActivePreviewStudentId(null);
              }}
              style={{ height: 46, color: '#0f172a' }}
              dropdownIconColor="#475569"
            >
              {kelasList.map((k) => (
                <Picker.Item key={k} label={k} value={k} />
              ))}
              <Picker.Item label={`Semua Kelas (${allSiswa.length} Siswa)`} value="SEMUA" />
            </Picker>
          </View>

          <View style={styles.actionBtnRow}>
            <TouchableOpacity
              onPress={openPicker}
              disabled={allSiswa.length === 0}
              style={[
                styles.actionChipBtn,
                customSelectedIds !== null && styles.actionChipBtnActive,
              ]}
            >
              <Users
                size={15}
                color={customSelectedIds !== null ? '#1E257F' : '#334155'}
              />
              <Text
                style={[
                  styles.actionChipText,
                  customSelectedIds !== null && { color: '#1E257F' },
                ]}
              >
                {customSelectedIds !== null
                  ? `Pilih Siswa (${cards.length})`
                  : 'Pilih Siswa'}
              </Text>
            </TouchableOpacity>

            {customSelectedIds !== null && (
              <TouchableOpacity
                onPress={() => setCustomSelectedIds(null)}
                style={styles.resetChipBtn}
              >
                <RotateCcw size={14} color="#475569" />
                <Text style={styles.resetChipText}>Reset</Text>
              </TouchableOpacity>
            )}

            <TouchableOpacity
              onPress={() => setDesignOpen(true)}
              style={styles.actionChipBtn}
            >
              <Palette size={15} color="#1E257F" />
              <Text style={[styles.actionChipText, { color: '#1E257F' }]}>
                Atur Warna &amp; Font
              </Text>
              {hasUnsavedChanges && <View style={styles.unsavedDot} />}
            </TouchableOpacity>
          </View>

          <View style={styles.metaInfoRow}>
            <Text style={styles.metaInfoText}>
              Total <Text style={{ fontWeight: '700', color: '#0f172a' }}>{totalPages} lembar A4</Text> ({cards.length} siswa)
            </Text>
            <View style={{ flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <View style={styles.modeBadge}>
                <Text style={styles.modeBadgeText}>
                  {cardOptions.orientation === 'portrait' ? 'PORTRAIT' : 'LANDSCAPE'}
                </Text>
              </View>
              {cardOptions.mirrorPVC && (
                <View style={styles.mirrorSmallBadge}>
                  <FlipHorizontal size={11} color="#c2410c" />
                  <Text style={styles.mirrorSmallText}>Mirror PVC</Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Pratinjau Kartu Aktif */}
        <View style={styles.previewSection}>
          <View style={styles.previewHeaderRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.sectionTitle}>Pratinjau Kartu</Text>
              <Text style={styles.sectionSub} numberOfLines={1}>
                {activeMainPreviewStudent.nama} ({activeMainPreviewStudent.kelas})
              </Text>
            </View>
            <View style={styles.sideSwitchBox}>
              <TouchableOpacity
                onPress={() => setPreviewSide('depan')}
                style={[styles.sideSwitchBtn, previewSide === 'depan' && styles.sideSwitchBtnActive]}
              >
                <Text
                  style={[
                    styles.sideSwitchText,
                    previewSide === 'depan' && styles.sideSwitchTextActive,
                  ]}
                >
                  Depan
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setPreviewSide('belakang')}
                style={[
                  styles.sideSwitchBtn,
                  previewSide === 'belakang' && styles.sideSwitchBtnActive,
                ]}
              >
                <Text
                  style={[
                    styles.sideSwitchText,
                    previewSide === 'belakang' && styles.sideSwitchTextActive,
                  ]}
                >
                  Belakang
                </Text>
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.previewCanvas}>
            {renderCardPreview(activeMainPreviewStudent, previewSide)}
            {cardOptions.mirrorPVC && (
              <Text style={styles.mirrorNote}>
                Mode Mirror PVC aktif — hasil cetak PDF akan dibalik otomatis.
              </Text>
            )}
          </View>
        </View>

        {/* Daftar Siswa yang Akan Dicetak */}
        <View style={styles.listSection}>
          <View style={styles.listSectionHeader}>
            <Text style={styles.sectionTitle}>Daftar Antrean Cetak ({cards.length} Siswa)</Text>
            <Text style={styles.sectionSub}>Ketuk nama siswa untuk mempratinjau kartunya</Text>
          </View>

          {isLoading ? (
            <View style={{ paddingVertical: 32, alignItems: 'center' }}>
              <ActivityIndicator size="large" color="#1E257F" />
            </View>
          ) : cards.length === 0 ? (
            <View style={{ paddingVertical: 28, alignItems: 'center' }}>
              <Text style={{ fontSize: 13, color: '#64748b' }}>
                Belum ada siswa terpilih. Pilih kelas atau tekan Pilih Siswa.
              </Text>
            </View>
          ) : (
            cards.map((s, idx) => {
              const isPreviewed = activeMainPreviewStudent.id === s.id;
              const rombelColor =
                cardDesign.classColors[s.kelas] || DEFAULT_PRIMARY_COLOR;
              return (
                <TouchableOpacity
                  key={s.id}
                  onPress={() => setActivePreviewStudentId(s.id)}
                  style={[styles.studentItem, isPreviewed && styles.studentItemActive]}
                >
                  <View style={[styles.colorDot, { backgroundColor: rombelColor }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.studentItemName} numberOfLines={1}>
                      {idx + 1}. {s.nama}
                    </Text>
                    <Text style={styles.studentItemSub}>
                      {s.kelas} • NIPD: {s.nipd || '-'} • NISN: {s.nisn || '-'}
                    </Text>
                  </View>
                  <View style={styles.pageTag}>
                    <Text style={styles.pageTagText}>Hal {Math.floor(idx / 5) + 1}</Text>
                  </View>
                </TouchableOpacity>
              );
            })
          )}
        </View>
      </ScrollView>

      {/* MODAL 1: PILIH SISWA LINTAS KELAS */}
      <Modal
        visible={pickerOpen}
        animationType="slide"
        onRequestClose={() => setPickerOpen(false)}
      >
        <View style={[styles.modalFull, { paddingTop: Math.max(insets.top, 16) }]}>
          <View style={styles.modalTopBar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Pilih Siswa untuk Dicetak</Text>
              <Text style={styles.modalSubtitle}>Mendukung pilihan lintas kelas</Text>
            </View>
            <TouchableOpacity onPress={() => setPickerOpen(false)} style={styles.modalCloseBtn}>
              <X size={20} color="#334155" />
            </TouchableOpacity>
          </View>

          <View style={{ padding: 14, gap: 10, borderBottomWidth: 1, borderBottomColor: '#e2e8f0' }}>
            <View style={styles.searchInputWrap}>
              <Search size={16} color="#94a3b8" />
              <TextInput
                value={pickerSearch}
                onChangeText={setPickerSearch}
                placeholder="Cari nama, NIPD, NISN, atau kelas..."
                placeholderTextColor="#94a3b8"
                style={{ flex: 1, fontSize: 13, color: '#0f172a', paddingVertical: 8 }}
              />
              {pickerSearch.length > 0 && (
                <TouchableOpacity onPress={() => setPickerSearch('')}>
                  <X size={16} color="#94a3b8" />
                </TouchableOpacity>
              )}
            </View>

            <View style={styles.pickerWrap}>
              <Picker
                selectedValue={pickerKelas}
                onValueChange={(v) => setPickerKelas(v)}
                style={{ height: 44, color: '#0f172a' }}
              >
                <Picker.Item label={`Semua Kelas (${allSiswa.length})`} value="SEMUA" />
                {kelasList.map((k) => (
                  <Picker.Item key={k} label={k} value={k} />
                ))}
              </Picker>
            </View>

            <View style={styles.quickActionRow}>
              <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>
                Terpilih: <Text style={{ color: '#1E257F' }}>{draftIds.size}</Text>
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                <TouchableOpacity onPress={selectAllVisibleInPicker} style={styles.quickBtnPrimary}>
                  <Text style={styles.quickBtnPrimaryText}>
                    Ceklis Semua ({pickerFilteredList.length})
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={deselectVisibleInPicker} style={styles.quickBtnNeutral}>
                  <Text style={styles.quickBtnNeutralText}>Hapus Tampil</Text>
                </TouchableOpacity>
                {draftIds.size > 0 && (
                  <TouchableOpacity
                    onPress={() => setDraftIds(new Set())}
                    style={styles.quickBtnDanger}
                  >
                    <Text style={styles.quickBtnDangerText}>Kosongkan</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          </View>

          <FlatList
            data={pickerFilteredList}
            keyExtractor={(item) => String(item.id)}
            contentContainerStyle={{ padding: 14, paddingBottom: 24, gap: 8 }}
            renderItem={({ item }) => {
              const checked = draftIds.has(item.id);
              return (
                <TouchableOpacity
                  onPress={() => toggleDraftStudent(item.id)}
                  style={[styles.checkRow, checked && styles.checkRowSelected]}
                >
                  {checked ? (
                    <CheckSquare size={20} color="#1E257F" />
                  ) : (
                    <Square size={20} color="#94a3b8" />
                  )}
                  <View style={{ flex: 1, marginLeft: 10 }}>
                    <Text style={styles.checkRowName}>{item.nama}</Text>
                    <Text style={styles.checkRowSub}>
                      {item.kelas} • NIPD: {item.nipd || '-'} • NISN: {item.nisn || '-'}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            }}
            ListEmptyComponent={
              <Text style={{ textAlign: 'center', color: '#94a3b8', marginTop: 32 }}>
                Tidak ada siswa yang sesuai pencarian.
              </Text>
            }
          />

          <View
            style={[
              styles.modalFooter,
              { paddingBottom: Math.max(insets.bottom + 12, 16) },
            ]}
          >
            <TouchableOpacity
              onPress={() => setPickerOpen(false)}
              style={styles.footerSecondaryBtn}
            >
              <Text style={styles.footerSecondaryText}>Batal</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={applyPickerSelection}
              disabled={draftIds.size === 0}
              style={[styles.footerPrimaryBtn, draftIds.size === 0 && { opacity: 0.5 }]}
            >
              <CheckSquare size={15} color="#fff" />
              <Text style={styles.footerPrimaryText}>Terapkan ({draftIds.size} Siswa)</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* MODAL 2: PENGATURAN DESAIN KARTU (3 TAB + LIVE PREVIEW DUMMY) */}
      <Modal
        visible={designOpen}
        animationType="slide"
        onRequestClose={() => setDesignOpen(false)}
      >
        <View style={[styles.modalFull, { paddingTop: Math.max(insets.top, 16) }]}>
          <View style={styles.modalTopBar}>
            <View style={{ flex: 1 }}>
              <Text style={styles.modalTitle}>Pengaturan Desain Kartu</Text>
              <Text style={styles.modalSubtitle}>
                {hasUnsavedChanges
                  ? 'Ada perubahan belum disimpan ke database'
                  : dbHasDesainKartu
                    ? 'Tersimpan di database Supabase'
                    : 'Klik Simpan untuk sinkron ke database'}
              </Text>
            </View>
            <TouchableOpacity onPress={() => setDesignOpen(false)} style={styles.modalCloseBtn}>
              <X size={20} color="#334155" />
            </TouchableOpacity>
          </View>

          {/* 3 Tab Switcher */}
          <View style={styles.designTabBar}>
            <TouchableOpacity
              onPress={() => setDesignTab('warna')}
              style={[styles.designTabBtn, designTab === 'warna' && styles.designTabBtnActive]}
            >
              <Palette size={14} color={designTab === 'warna' ? '#1E257F' : '#64748b'} />
              <Text
                style={[styles.designTabText, designTab === 'warna' && styles.designTabTextActive]}
              >
                Warna &amp; Tampilan
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setDesignTab('depan');
                setPreviewSide('depan');
              }}
              style={[styles.designTabBtn, designTab === 'depan' && styles.designTabBtnActive]}
            >
              <Type size={14} color={designTab === 'depan' ? '#1E257F' : '#64748b'} />
              <Text
                style={[styles.designTabText, designTab === 'depan' && styles.designTabTextActive]}
              >
                Font Depan
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => {
                setDesignTab('belakang');
                setPreviewSide('belakang');
              }}
              style={[styles.designTabBtn, designTab === 'belakang' && styles.designTabBtnActive]}
            >
              <QrCode size={14} color={designTab === 'belakang' ? '#1E257F' : '#64748b'} />
              <Text
                style={[
                  styles.designTabText,
                  designTab === 'belakang' && styles.designTabTextActive,
                ]}
              >
                Belakang &amp; QR
              </Text>
            </TouchableOpacity>
          </View>

          <ScrollView contentContainerStyle={{ padding: 14, gap: 14, paddingBottom: 24 }}>
            {/* Live Preview Mini Dummy Card */}
            <View style={styles.livePreviewBox}>
              <View style={styles.previewHeaderRow}>
                <Text style={{ fontSize: 12, fontWeight: '700', color: '#334155' }}>
                  Pratinjau Dummy ({dummyStudent.kelas})
                </Text>
                <View style={styles.sideSwitchBox}>
                  <TouchableOpacity
                    onPress={() => setPreviewSide('depan')}
                    style={[
                      styles.sideSwitchBtn,
                      previewSide === 'depan' && styles.sideSwitchBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.sideSwitchText,
                        previewSide === 'depan' && styles.sideSwitchTextActive,
                      ]}
                    >
                      Depan
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setPreviewSide('belakang')}
                    style={[
                      styles.sideSwitchBtn,
                      previewSide === 'belakang' && styles.sideSwitchBtnActive,
                    ]}
                  >
                    <Text
                      style={[
                        styles.sideSwitchText,
                        previewSide === 'belakang' && styles.sideSwitchTextActive,
                      ]}
                    >
                      Belakang
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>
              <View style={{ alignItems: 'center', paddingVertical: 6 }}>
                {renderCardPreview(dummyStudent, previewSide)}
              </View>
            </View>

            {/* TAB 1: WARNA PER ROMBEL + GLOBAL OPTIONS */}
            {designTab === 'warna' && (
              <View style={{ gap: 14 }}>
                <View style={styles.subCard}>
                  <Text style={styles.subCardTitle}>1. Pilih Rombel yang Diatur Warnanya</Text>
                  <View style={styles.kelasGrid}>
                    {kelasList.map((k) => {
                      const col = cardDesign.classColors[k] || DEFAULT_PRIMARY_COLOR;
                      const active = k === activeColorTarget;
                      return (
                        <TouchableOpacity
                          key={k}
                          onPress={() => setColorTargetKelas(k)}
                          style={[styles.kelasColorBtn, active && styles.kelasColorBtnActive]}
                        >
                          <View style={[styles.swatchSmall, { backgroundColor: col }]} />
                          <View style={{ flex: 1 }}>
                            <Text
                              style={[
                                styles.kelasColorName,
                                active && { color: '#fff' },
                              ]}
                            >
                              {k}
                            </Text>
                            <Text
                              style={[
                                styles.kelasColorHex,
                                active && { color: '#cbd5e1' },
                              ]}
                            >
                              {col}
                            </Text>
                          </View>
                          {active && <Check size={14} color="#fff" />}
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <View style={styles.colorEditorBox}>
                    <View
                      style={{
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 6,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: '700', color: '#1e293b' }}>
                        Warna {activeColorTarget}
                      </Text>
                      <View style={{ flexDirection: 'row', gap: 6 }}>
                        <TouchableOpacity
                          onPress={() => applyColorToAllClasses(activeClassColor)}
                          style={styles.smallOutlineBtn}
                        >
                          <Text style={styles.smallOutlineBtnText}>Terapkan Semua</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => resetClassColor(activeColorTarget)}
                          style={styles.smallOutlineBtn}
                        >
                          <RotateCcw size={11} color="#475569" />
                          <Text style={styles.smallOutlineBtnText}>Reset</Text>
                        </TouchableOpacity>
                      </View>
                    </View>

                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                      <View
                        style={{
                          width: 34,
                          height: 34,
                          borderRadius: 10,
                          backgroundColor: activeClassColor,
                          borderWidth: 1,
                          borderColor: '#cbd5e1',
                        }}
                      />
                      <TextInput
                        value={hexInput}
                        onChangeText={handleHexChange}
                        onBlur={handleHexBlur}
                        maxLength={7}
                        autoCapitalize="characters"
                        placeholder="#1E257F"
                        style={styles.hexInputBox}
                      />
                    </View>

                    <View style={styles.presetRow}>
                      {COLOR_PRESETS.map((preset) => {
                        const isActive =
                          normalizeHex(activeClassColor) === normalizeHex(preset.hex);
                        const checkCol =
                          getContrastRatio('#FFFFFF', preset.hex) >=
                          getContrastRatio('#0F172A', preset.hex)
                            ? '#FFFFFF'
                            : '#0F172A';
                        return (
                          <TouchableOpacity
                            key={preset.hex}
                            onPress={() => setClassColor(activeColorTarget, preset.hex)}
                            style={[
                              styles.presetCircle,
                              { backgroundColor: preset.hex },
                              isActive && styles.presetCircleActive,
                            ]}
                          >
                            {isActive && <Check size={14} color={checkCol} />}
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  </View>
                </View>

                {/* Pengaturan Global */}
                <View style={styles.subCard}>
                  <Text style={styles.subCardTitle}>
                    2. Pengaturan Cetak, Elemen &amp; Background (Global)
                  </Text>

                  <Text style={styles.fieldGroupLabel}>Orientasi Kartu</Text>
                  <View style={styles.segmentBox}>
                    <TouchableOpacity
                      onPress={() =>
                        mutateCardOptions((prev) => ({ ...prev, orientation: 'portrait' }))
                      }
                      style={[
                        styles.segmentBtn,
                        cardOptions.orientation === 'portrait' && styles.segmentBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          cardOptions.orientation === 'portrait' && styles.segmentTextActive,
                        ]}
                      >
                        Portrait (56×87.6mm)
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() =>
                        mutateCardOptions((prev) => ({ ...prev, orientation: 'landscape' }))
                      }
                      style={[
                        styles.segmentBtn,
                        cardOptions.orientation === 'landscape' && styles.segmentBtnActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.segmentText,
                          cardOptions.orientation === 'landscape' && styles.segmentTextActive,
                        ]}
                      >
                        Landscape (87.6×56mm)
                      </Text>
                    </TouchableOpacity>
                  </View>

                  <TouchableOpacity
                    onPress={() =>
                      mutateCardOptions((prev) => ({ ...prev, mirrorPVC: !prev.mirrorPVC }))
                    }
                    style={[
                      styles.mirrorToggleRow,
                      cardOptions.mirrorPVC && styles.mirrorToggleRowActive,
                    ]}
                  >
                    {cardOptions.mirrorPVC ? (
                      <CheckSquare size={18} color="#c2410c" />
                    ) : (
                      <Square size={18} color="#9a3412" />
                    )}
                    <Text style={styles.mirrorToggleText}>
                      Mirror PVC (Balik Horizontal Saat Cetak)
                    </Text>
                  </TouchableOpacity>

                  <Text style={styles.fieldGroupLabel}>Tampilan Elemen</Text>
                  <View style={styles.elementsToggleGrid}>
                    {(
                      [
                        { key: 'photo', label: 'Foto Siswa' },
                        { key: 'qrcode', label: 'QR Code' },
                        { key: 'schoolLogo', label: 'Logo Sekolah' },
                        { key: 'signature', label: 'TTD Kepsek' },
                      ] as const
                    ).map(({ key, label }) => {
                      const active = cardOptions.showFields[key];
                      return (
                        <TouchableOpacity
                          key={key}
                          onPress={() =>
                            mutateCardOptions((prev) => ({
                              ...prev,
                              showFields: { ...prev.showFields, [key]: !active },
                            }))
                          }
                          style={[
                            styles.elemToggleChip,
                            active && styles.elemToggleChipActive,
                          ]}
                        >
                          {active ? (
                            <CheckSquare size={15} color="#1E257F" />
                          ) : (
                            <Square size={15} color="#94a3b8" />
                          )}
                          <Text
                            style={[
                              styles.elemToggleChipText,
                              active && { color: '#1E257F', fontWeight: '700' },
                            ]}
                          >
                            {label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>

                  <Text style={styles.fieldGroupLabel}>Background Kustom (Opsional)</Text>
                  <View style={{ flexDirection: 'row', gap: 10 }}>
                    <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        disabled={isUploadingBg}
                        onPress={() => handleBgUpload('front')}
                        style={styles.uploadBtn}
                      >
                        <ImageIcon size={14} color="#1E257F" />
                        <Text style={styles.uploadBtnText}>
                          {cardOptions.bgImage ? 'Ganti BG Depan' : 'BG Depan'}
                        </Text>
                      </TouchableOpacity>
                      {cardOptions.bgImage && (
                        <TouchableOpacity
                          onPress={() =>
                            mutateCardOptions((prev) => ({ ...prev, bgImage: null }))
                          }
                          style={styles.deleteBgBtn}
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </TouchableOpacity>
                      )}
                    </View>

                    <View style={{ flex: 1, flexDirection: 'row', gap: 6 }}>
                      <TouchableOpacity
                        disabled={isUploadingBg}
                        onPress={() => handleBgUpload('back')}
                        style={styles.uploadBtn}
                      >
                        <ImageIcon size={14} color="#1E257F" />
                        <Text style={styles.uploadBtnText}>
                          {cardOptions.bgImageBack ? 'Ganti BG Blk' : 'BG Belakang'}
                        </Text>
                      </TouchableOpacity>
                      {cardOptions.bgImageBack && (
                        <TouchableOpacity
                          onPress={() =>
                            mutateCardOptions((prev) => ({ ...prev, bgImageBack: null }))
                          }
                          style={styles.deleteBgBtn}
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </TouchableOpacity>
                      )}
                    </View>
                  </View>
                </View>
              </View>
            )}

            {/* TAB 2: FONT SISI DEPAN */}
            {designTab === 'depan' && (
              <View style={styles.subCard}>
                {renderElementControlsList(frontElements, 'depan')}
              </View>
            )}

            {/* TAB 3: SISI BELAKANG (QR & FONT) */}
            {designTab === 'belakang' && (
              <View style={{ gap: 14 }}>
                <View style={styles.subCard}>
                  <View
                    style={{
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <View>
                      <Text style={styles.subCardTitle}>Ukuran QR Code</Text>
                      <Text style={{ fontSize: 11, color: '#64748b' }}>
                        Default {QR_SIZE_DEFAULT}px ({QR_SIZE_MIN}px – {QR_SIZE_MAX}px)
                      </Text>
                    </View>

                    <View style={styles.stepperBox}>
                      <TouchableOpacity
                        onPress={() =>
                          updateQrSize((cardDesign.qrSize ?? QR_SIZE_DEFAULT) - QR_SIZE_STEP)
                        }
                        disabled={(cardDesign.qrSize ?? QR_SIZE_DEFAULT) <= QR_SIZE_MIN}
                        style={styles.stepperBtn}
                      >
                        <Minus size={13} color="#334155" />
                      </TouchableOpacity>
                      <TextInput
                        value={
                          qrSizeDraft !== null
                            ? qrSizeDraft
                            : String(cardDesign.qrSize ?? QR_SIZE_DEFAULT)
                        }
                        onFocus={() =>
                          setQrSizeDraft(String(cardDesign.qrSize ?? QR_SIZE_DEFAULT))
                        }
                        onChangeText={(txt) => {
                          if (!/^[0-9]*$/.test(txt)) return;
                          setQrSizeDraft(txt);
                          const n = parseInt(txt, 10);
                          if (Number.isFinite(n) && n >= QR_SIZE_MIN && n <= QR_SIZE_MAX) {
                            mutateCardDesign((prev) => ({ ...prev, qrSize: n }));
                          }
                        }}
                        onBlur={commitQrDraft}
                        keyboardType="number-pad"
                        style={styles.stepperInput}
                      />
                      <TouchableOpacity
                        onPress={() =>
                          updateQrSize((cardDesign.qrSize ?? QR_SIZE_DEFAULT) + QR_SIZE_STEP)
                        }
                        disabled={(cardDesign.qrSize ?? QR_SIZE_DEFAULT) >= QR_SIZE_MAX}
                        style={styles.stepperBtn}
                      >
                        <Plus size={13} color="#334155" />
                      </TouchableOpacity>
                    </View>
                  </View>

                  {/* Quick Size Presets */}
                  <View style={{ flexDirection: 'row', gap: 6, marginTop: 10, flexWrap: 'wrap' }}>
                    {[85, 105, 125, 145, 165].map((sz) => {
                      const active = (cardDesign.qrSize ?? QR_SIZE_DEFAULT) === sz;
                      return (
                        <TouchableOpacity
                          key={sz}
                          onPress={() => updateQrSize(sz)}
                          style={[
                            styles.smallOutlineBtn,
                            active && { backgroundColor: '#1E257F', borderColor: '#1E257F' },
                          ]}
                        >
                          <Text
                            style={[
                              styles.smallOutlineBtnText,
                              active && { color: '#fff' },
                            ]}
                          >
                            {sz}px
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.subCard}>
                  {renderElementControlsList(backElements, 'belakang')}
                </View>
              </View>
            )}
          </ScrollView>

          <View
            style={[
              styles.modalFooter,
              { paddingBottom: Math.max(insets.bottom + 12, 16) },
            ]}
          >
            <TouchableOpacity onPress={resetAllDesign} style={styles.footerSecondaryBtn}>
              <RotateCcw size={14} color="#475569" />
              <Text style={styles.footerSecondaryText}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={saveSettingsToDb}
              disabled={isSavingSettings}
              style={[styles.footerPrimaryBtn, isSavingSettings && { opacity: 0.6 }]}
            >
              {isSavingSettings ? (
                <ActivityIndicator size="small" color="#fff" />
              ) : (
                <Save size={15} color="#fff" />
              )}
              <Text style={styles.footerPrimaryText}>
                {isSavingSettings ? 'Menyimpan...' : 'Simpan'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#f1f5f9' },
  header: {
    backgroundColor: '#1E257F',
    paddingHorizontal: 16,
    paddingBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 10,
  },
  headerBack: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: 'rgba(255,255,255,0.14)',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  headerTitle: { color: '#fff', fontSize: 17, fontWeight: '800' },
  headerSub: { color: 'rgba(255,255,255,0.78)', fontSize: 11, marginTop: 1 },
  printBtnTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#daffcc',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 12,
  },
  printBtnTextTop: { fontSize: 12, fontWeight: '800' },

  controlCard: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
    gap: 10,
  },
  controlLabel: { fontSize: 10, fontWeight: '800', color: '#64748b', letterSpacing: 0.6 },
  pickerWrap: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    overflow: 'hidden',
  },
  actionBtnRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  actionChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  actionChipBtnActive: {
    borderColor: '#1E257F',
    backgroundColor: '#ECEEFF',
  },
  actionChipText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  resetChipBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 9,
    borderRadius: 12,
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  resetChipText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  unsavedDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: '#f59e0b',
  },
  metaInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 6,
    borderTopWidth: 1,
    borderTopColor: '#f1f5f9',
  },
  metaInfoText: { fontSize: 12, color: '#64748b' },
  modeBadge: {
    backgroundColor: '#f1f5f9',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  modeBadgeText: { fontSize: 10, fontWeight: '800', color: '#334155' },
  mirrorSmallBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
  },
  mirrorSmallText: { fontSize: 10, fontWeight: '700', color: '#c2410c' },

  previewSection: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    marginBottom: 12,
  },
  previewHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 10,
  },
  sectionTitle: { fontSize: 14, fontWeight: '800', color: '#0f172a' },
  sectionSub: { fontSize: 11, color: '#64748b', marginTop: 1 },
  sideSwitchBox: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    borderRadius: 10,
    padding: 2,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  sideSwitchBtn: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 8 },
  sideSwitchBtnActive: { backgroundColor: '#0f172a' },
  sideSwitchText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  sideSwitchTextActive: { color: '#fff' },
  previewCanvas: {
    backgroundColor: '#f8fafc',
    borderRadius: 14,
    padding: 14,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  mirrorNote: {
    marginTop: 8,
    fontSize: 11,
    fontWeight: '600',
    color: '#c2410c',
    textAlign: 'center',
  },

  cardBoxLandscape: {
    width: 288,
    height: 184,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#fff',
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  cardBoxPortrait: {
    width: 196,
    height: 306,
    borderRadius: 10,
    borderWidth: 1,
    backgroundColor: '#fff',
    overflow: 'hidden',
    elevation: 3,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
  },
  photoBox: {
    width: 68,
    height: 88,
    borderRadius: 8,
    borderWidth: 1.5,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoBoxPortrait: {
    width: 72,
    height: 90,
    borderRadius: 8,
    borderWidth: 1.5,
    backgroundColor: '#f1f5f9',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 6,
  },

  listSection: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  listSectionHeader: { marginBottom: 10 },
  studentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 11,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#fff',
    marginBottom: 8,
    gap: 10,
  },
  studentItemActive: {
    borderColor: '#1E257F',
    backgroundColor: '#ECEEFF',
  },
  colorDot: { width: 10, height: 10, borderRadius: 5 },
  studentItemName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  studentItemSub: { fontSize: 11, color: '#64748b', marginTop: 2 },
  pageTag: {
    backgroundColor: '#f1f5f9',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  pageTagText: { fontSize: 10, fontWeight: '700', color: '#475569' },

  modalFull: { flex: 1, backgroundColor: '#f8fafc' },
  modalTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  modalTitle: { fontSize: 16, fontWeight: '800', color: '#0f172a' },
  modalSubtitle: { fontSize: 11, color: '#64748b', marginTop: 2 },
  modalCloseBtn: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#f1f5f9',
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalFooter: {
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 16,
    paddingTop: 12,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#e2e8f0',
  },
  footerSecondaryBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
  },
  footerSecondaryText: { fontSize: 13, fontWeight: '700', color: '#475569' },
  footerPrimaryBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: '#1E257F',
  },
  footerPrimaryText: { fontSize: 13, fontWeight: '800', color: '#fff' },

  searchInputWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 12,
    paddingHorizontal: 12,
  },
  quickActionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
  },
  quickBtnPrimary: {
    backgroundColor: '#ECEEFF',
    borderWidth: 1,
    borderColor: '#1E257F40',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  quickBtnPrimaryText: { fontSize: 11, fontWeight: '700', color: '#1E257F' },
  quickBtnNeutral: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  quickBtnNeutralText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  quickBtnDanger: {
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#fecaca',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  quickBtnDangerText: { fontSize: 11, fontWeight: '700', color: '#dc2626' },
  checkRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  checkRowSelected: { borderColor: '#1E257F60', backgroundColor: '#ECEEFF66' },
  checkRowName: { fontSize: 13, fontWeight: '700', color: '#0f172a' },
  checkRowSub: { fontSize: 11, color: '#64748b', marginTop: 2 },

  designTabBar: {
    flexDirection: 'row',
    backgroundColor: '#fff',
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#e2e8f0',
  },
  designTabBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingVertical: 11,
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  designTabBtnActive: { borderBottomColor: '#1E257F' },
  designTabText: { fontSize: 11, fontWeight: '700', color: '#64748b' },
  designTabTextActive: { color: '#1E257F' },

  livePreviewBox: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  subCard: {
    backgroundColor: '#fff',
    borderRadius: 14,
    padding: 14,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  subCardTitle: { fontSize: 13, fontWeight: '800', color: '#0f172a' },
  kelasGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kelasColorBtn: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  kelasColorBtnActive: { backgroundColor: '#0f172a', borderColor: '#0f172a' },
  swatchSmall: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fff',
  },
  kelasColorName: { fontSize: 12, fontWeight: '700', color: '#1e293b' },
  kelasColorHex: { fontSize: 10, color: '#64748b' },

  colorEditorBox: {
    backgroundColor: '#f8fafc',
    borderRadius: 12,
    padding: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    gap: 10,
  },
  hexInputBox: {
    flex: 1,
    height: 36,
    backgroundColor: '#fff',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 10,
    fontSize: 13,
    fontWeight: '700',
    color: '#0f172a',
  },
  presetRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  presetCircle: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  presetCircleActive: { borderColor: '#0f172a' },
  smallOutlineBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  smallOutlineBtnText: { fontSize: 11, fontWeight: '700', color: '#475569' },

  fieldGroupLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#64748b',
    textTransform: 'uppercase',
    marginTop: 4,
  },
  segmentBox: {
    flexDirection: 'row',
    backgroundColor: '#f1f5f9',
    padding: 3,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
  },
  segmentBtn: { flex: 1, paddingVertical: 8, alignItems: 'center', borderRadius: 9 },
  segmentBtnActive: { backgroundColor: '#1E257F' },
  segmentText: { fontSize: 11, fontWeight: '700', color: '#475569' },
  segmentTextActive: { color: '#fff' },

  mirrorToggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff7ed',
    borderWidth: 1,
    borderColor: '#fed7aa',
    padding: 11,
    borderRadius: 12,
  },
  mirrorToggleRowActive: { backgroundColor: '#ffedd5', borderColor: '#fb923c' },
  mirrorToggleText: { fontSize: 12, fontWeight: '700', color: '#9a3412', flex: 1 },

  elementsToggleGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  elemToggleChip: {
    width: '48%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  elemToggleChipActive: { borderColor: '#1E257F40', backgroundColor: '#ECEEFF55' },
  elemToggleChipText: { fontSize: 12, color: '#475569' },

  uploadBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#f8fafc',
  },
  uploadBtnText: { fontSize: 12, fontWeight: '700', color: '#334155' },
  deleteBgBtn: {
    width: 38,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#fecaca',
    backgroundColor: '#fef2f2',
  },

  elemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e2e8f0',
    backgroundColor: '#f8fafc',
  },
  elemLabel: { fontSize: 12, fontWeight: '700', color: '#0f172a' },
  elemSub: { fontSize: 10, color: '#64748b', marginTop: 1 },
  stepperBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#fff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
  },
  stepperBtn: { width: 26, height: 30, alignItems: 'center', justifyContent: 'center' },
  stepperInput: {
    width: 38,
    height: 30,
    textAlign: 'center',
    fontSize: 11,
    fontWeight: '700',
    color: '#0f172a',
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: '#e2e8f0',
    padding: 0,
  },
  styleToggleBtn: {
    width: 28,
    height: 30,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  styleToggleBtnActive: { backgroundColor: '#1E257F', borderColor: '#1E257F' },
  styleToggleText: { fontSize: 12, fontWeight: '800', color: '#475569' },
  styleToggleTextActive: { color: '#fff' },
});
