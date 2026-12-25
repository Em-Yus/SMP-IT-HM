import { useState, useEffect, useMemo, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import CryptoJS from 'crypto-js';
import Swal from 'sweetalert2';
import {
  Printer,
  Users,
  Search,
  CheckSquare,
  RotateCcw,
  Palette,
  Type,
  Check,
  Minus,
  Plus,
  QrCode,
  Save,
  AlertTriangle,
  Image as ImageIcon,
  Trash2,
  LayoutTemplate,
  FlipHorizontal,
} from 'lucide-react';
import { supabase } from '../services/supabaseClient';
import { useStickyPageHeader } from '../hooks/useStickyPageHeader';
import ModalDialog from '../components/ModalDialog';
import {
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
  clampFontSize,
  clampQrSize,
  isValidHex,
  normalizeHex,
  getContrastRatio,
  getCardPalette,
  createDefaultCardDesign,
  hasSavedDesignData,
  parseCardDesign,
  loadLocalCardDesign,
  saveLocalCardDesign,
  sortKelasList,
  formatTanggalLahirId,
} from '../utils/kartuSiswaHelper';

const DEFAULT_CARD_OPTIONS = {
  orientation: 'portrait',
  mirrorPVC: false,
  showFields: {
    photo: true,
    qrcode: true,
    schoolLogo: true,
    signature: true,
  },
  bgImage: null,
  bgImageBack: null,
  bgDepanPath: null,
  bgBelakangPath: null,
  savedDesignId: null,
};

const DESIGN_TABS = [
  { id: 'warna', label: 'Warna & Tampilan', icon: Palette },
  { id: 'depan', label: 'Font Sisi Depan', icon: Type },
  { id: 'belakang', label: 'Sisi Belakang (QR & Font)', icon: QrCode },
];

export default function KartuSiswa() {
  const stickyHeaderRef = useStickyPageHeader();
  const location = useLocation();
  const preselectId = location.state?.preselectId;
  const SECRET_KEY = import.meta.env.VITE_KARTU_SISWA_SECRET || 'KARTU_SISWA_SECRET';

  const [allSiswa, setAllSiswa] = useState([]);
  const [dataLembaga, setDataLembaga] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [selectedKelas, setSelectedKelas] = useState('');

  // State popup pilih siswa (ceklis lintas kelas)
  const [customSelectedIds, setCustomSelectedIds] = useState(null); // null = semua di selectedKelas
  const [pickerOpen, setPickerOpen] = useState(false);
  const [draftIds, setDraftIds] = useState(new Set());
  const [pickerKelas, setPickerKelas] = useState('SEMUA');
  const [pickerSearch, setPickerSearch] = useState('');

  // State pengaturan global kartu (orientasi, mirror PVC, BG depan/belakang, elemen tampil)
  const [cardOptions, setCardOptions] = useState(DEFAULT_CARD_OPTIONS);

  // State desain kartu (warna utama per rombel + ukuran QR + font/Bold/Italic per elemen)
  const [cardDesign, setCardDesign] = useState(loadLocalCardDesign);
  const [dbHasDesainKartu, setDbHasDesainKartu] = useState(false);

  // State modal Pengaturan Desain + Live Preview
  const [designOpen, setDesignOpen] = useState(false);
  const [designTab, setDesignTab] = useState('warna'); // 'warna' | 'depan' | 'belakang'
  const [previewSide, setPreviewSide] = useState('depan'); // 'depan' | 'belakang'
  const [colorTargetKelas, setColorTargetKelas] = useState('');
  const [hexInput, setHexInput] = useState(DEFAULT_PRIMARY_COLOR);
  const [savingDesign, setSavingDesign] = useState(false);
  const [hasUnsavedDbChanges, setHasUnsavedDbChanges] = useState(false);
  const dirtyDbRef = useRef(false);
  const tabRefs = useRef({});

  // Draft input angka agar bisa dihapus total & diketik bebas seperti Canva
  const [fontSizeDrafts, setFontSizeDrafts] = useState({});
  const [qrSizeDraft, setQrSizeDraft] = useState(null);
  const [rangeAlert, setRangeAlert] = useState(null);
  const cancelBlurRef = useRef(false);

  useEffect(() => {
    fetchInitialData();
  }, []);

  const fetchInitialData = async () => {
    setIsLoading(true);
    try {
      const [siswaRes, lembagaRes, settingsRes] = await Promise.all([
        supabase
          .from('data_siswa')
          .select(
            'id, nama, nisn, nipd, foto_url, kelas, tempat_lahir, tanggal_lahir, alamat_detail, desa, kecamatan, kabupaten'
          )
          .neq('kelas', 'Calon Siswa')
          .eq('status_keaktifan', 'Aktif')
          .order('nama', { ascending: true }),
        supabase.from('data_lembaga').select('*').limit(1).maybeSingle(),
        supabase
          .from('id_card_settings')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);

      if (siswaRes.error) throw siswaRes.error;

      const processedSiswa = (siswaRes.data || []).map((s) => ({
        ...s,
        encryptedNipd: CryptoJS.AES.encrypt(s.nipd || 'NO-DATA', SECRET_KEY).toString(),
      }));
      setAllSiswa(processedSiswa);

      const kList = sortKelasList(processedSiswa.map((s) => s.kelas));
      if (kList.length > 0) {
        setSelectedKelas((prev) => prev || kList[0]);
      }

      if (lembagaRes.data) {
        setDataLembaga(lembagaRes.data);
      }

      if (settingsRes.data) {
        const d = settingsRes.data;
        setCardOptions({
          savedDesignId: d.id,
          orientation: d.orientasi === 'landscape' ? 'landscape' : 'portrait',
          mirrorPVC: d.mirror_pvc ?? false,
          showFields: {
            photo: d.tampil_foto ?? true,
            qrcode: d.tampil_qr ?? true,
            schoolLogo: d.tampil_logo ?? true,
            signature: d.tampil_ttd ?? true,
          },
          bgImage: d.bg_depan || null,
          bgImageBack: d.bg_belakang || null,
          bgDepanPath: d.bg_depan_path || null,
          bgBelakangPath: d.bg_belakang_path || null,
        });

        if (!dirtyDbRef.current && hasSavedDesignData(d.desain_kartu)) {
          const parsed = parseCardDesign(d.desain_kartu);
          setCardDesign(parsed);
          saveLocalCardDesign(parsed);
          setDbHasDesainKartu(true);
        }
      }
    } catch (err) {
      console.error('Error loading KartuSiswa data:', err);
      Swal.fire('Gagal', 'Gagal memuat data kartu siswa.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  // Jika navigasi datang dari tombol cetak 1 siswa di halaman DataSiswa
  useEffect(() => {
    if (preselectId && allSiswa.length > 0) {
      const target = allSiswa.find((s) => String(s.id) === String(preselectId));
      if (target) {
        setCustomSelectedIds(new Set([target.id]));
      }
    }
  }, [preselectId, allSiswa]);

  // Persistensi otomatis desain kartu ke localStorage
  useEffect(() => {
    saveLocalCardDesign(cardDesign);
  }, [cardDesign]);

  const kelasList = useMemo(() => sortKelasList(allSiswa.map((s) => s.kelas)), [allSiswa]);

  useEffect(() => {
    if (kelasList.length > 0 && (!colorTargetKelas || !kelasList.includes(colorTargetKelas))) {
      setColorTargetKelas(kelasList[0]);
    }
  }, [kelasList, colorTargetKelas]);

  const activeColorTarget = colorTargetKelas || kelasList[0] || 'VII-A';
  const activeClassColor = activeColorTarget
    ? cardDesign.classColors[activeColorTarget] || DEFAULT_PRIMARY_COLOR
    : DEFAULT_PRIMARY_COLOR;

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

  const pickerFilteredList = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return sortedAll.filter((s) => {
      if (pickerKelas !== 'SEMUA' && s.kelas !== pickerKelas) return false;
      if (q) {
        return (
          (s.nama && s.nama.toLowerCase().includes(q)) ||
          (s.nipd && s.nipd.toLowerCase().includes(q)) ||
          (s.nisn && s.nisn.toLowerCase().includes(q)) ||
          (s.kelas && s.kelas.toLowerCase().includes(q))
        );
      }
      return true;
    });
  }, [sortedAll, pickerKelas, pickerSearch]);

  const previewStudent = useMemo(
    () => ({
      id: 'dummy-preview',
      nama: 'MUHAMMAD FAIZ ABDULLAH',
      kelas: activeColorTarget || 'VII-A',
      nipd: '252607001',
      nisn: '0124829105',
      tempat_lahir: 'Subang',
      tanggal_lahir: '2012-08-17',
      alamat_detail: 'Dsn. Sukaseneng RT 02/01',
      desa: 'Compreng',
      kecamatan: 'Compreng',
      kabupaten: 'Subang',
      foto_url: '',
      encryptedNipd: 'PREVIEW-SMPITHM-252607001',
    }),
    [activeColorTarget]
  );

  // 5 siswa per lembar A4 (depan & belakang = 10 sisi kartu PVC)
  const pages = useMemo(() => {
    const result = [];
    for (let i = 0; i < cards.length; i += 5) {
      result.push(cards.slice(i, i + 5));
    }
    return result;
  }, [cards]);

  const frontElements = useMemo(() => CARD_ELEMENTS.filter((el) => el.side === 'depan'), []);
  const backElements = useMemo(() => CARD_ELEMENTS.filter((el) => el.side === 'belakang'), []);

  // Handlers Popup Pilih Siswa
  const openPicker = () => {
    setDraftIds(new Set(cards.map((s) => s.id)));
    setPickerKelas(customSelectedIds !== null ? 'SEMUA' : selectedKelas || 'SEMUA');
    setPickerSearch('');
    setPickerOpen(true);
  };

  const toggleDraftStudent = (id) => {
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
    setCustomSelectedIds(new Set(draftIds));
    setPickerOpen(false);
  };

  // Helper mutasi state desain & opsi global
  const mutateCardDesign = (updater) => {
    dirtyDbRef.current = true;
    setHasUnsavedDbChanges(true);
    setCardDesign(updater);
  };

  const mutateCardOptions = (updater) => {
    dirtyDbRef.current = true;
    setHasUnsavedDbChanges(true);
    setCardOptions(updater);
  };

  // Handlers Warna Utama per Rombel
  const setClassColor = (kelasName, hex) => {
    if (!kelasName || !isValidHex(hex)) return;
    const normalized = normalizeHex(hex);
    mutateCardDesign((prev) => ({
      ...prev,
      classColors: {
        ...prev.classColors,
        [kelasName]: normalized,
      },
    }));
  };

  const applyColorToAllClasses = (hex) => {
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

  const resetClassColor = (kelasName) => {
    if (!kelasName) return;
    mutateCardDesign((prev) => {
      const nextColors = { ...prev.classColors };
      delete nextColors[kelasName];
      return { ...prev, classColors: nextColors };
    });
  };

  const handleHexInputChange = (rawValue) => {
    let val = rawValue.toUpperCase();
    if (val && !val.startsWith('#')) val = `#${val}`;
    setHexInput(val);
    if (/^#[0-9A-F]{6}$/.test(val) && activeColorTarget) {
      setClassColor(activeColorTarget, val);
    }
  };

  const handleHexInputBlur = () => {
    if (isValidHex(hexInput) && activeColorTarget) {
      const normalized = normalizeHex(hexInput);
      setClassColor(activeColorTarget, normalized);
      setHexInput(normalized);
    } else {
      setHexInput(activeClassColor);
    }
  };

  // Handlers Upload / Hapus Background Kustom
  const handleBgUpload = (e, side) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (side === 'front') {
          mutateCardOptions((prev) => ({ ...prev, bgImage: event.target.result }));
        } else {
          mutateCardOptions((prev) => ({ ...prev, bgImageBack: event.target.result }));
        }
      };
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const removeBgImage = (side) => {
    if (side === 'front') {
      mutateCardOptions((prev) => ({ ...prev, bgImage: null }));
    } else {
      mutateCardOptions((prev) => ({ ...prev, bgImageBack: null }));
    }
  };

  const dataURLtoFile = (dataurl, filename) => {
    const arr = dataurl.split(',');
    const mime = arr[0].match(/:(.*?);/)[1];
    const bstr = atob(arr[1]);
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
      u8arr[n] = bstr.charCodeAt(n);
    }
    return new File([u8arr], filename, { type: mime });
  };

  // Handlers Ukuran QR Code (px)
  const updateQrSize = (nextSize) => {
    setQrSizeDraft(null);
    mutateCardDesign((prev) => ({
      ...prev,
      qrSize: clampQrSize(nextSize),
    }));
  };

  const handleQrSizeInputChange = (raw) => {
    if (!/^[0-9]*$/.test(raw)) return;
    setQrSizeDraft(raw);
    if (raw !== '') {
      const num = parseInt(raw, 10);
      if (Number.isFinite(num) && num >= QR_SIZE_MIN && num <= QR_SIZE_MAX) {
        mutateCardDesign((prev) => ({ ...prev, qrSize: num }));
      }
    }
  };

  const commitQrSizeDraft = () => {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      setQrSizeDraft(null);
      return;
    }
    if (qrSizeDraft === null) return;
    const trimmed = qrSizeDraft.trim();
    setQrSizeDraft(null);
    if (!trimmed) return;

    const num = parseInt(trimmed, 10);
    if (!Number.isFinite(num)) return;

    if (num < QR_SIZE_MIN || num > QR_SIZE_MAX) {
      setRangeAlert({
        title: 'Ukuran QR Code Di Luar Batas',
        label: 'QR Code',
        entered: num,
        min: QR_SIZE_MIN,
        max: QR_SIZE_MAX,
        unit: 'px',
      });
      return;
    }
    mutateCardDesign((prev) => ({ ...prev, qrSize: num }));
  };

  // Handlers Tipografi per Elemen
  const clearFontSizeDraft = (key) => {
    setFontSizeDrafts((prev) => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const updateElementStyle = (key, patch) => {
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

  const handleFontSizeInputChange = (key, raw) => {
    if (!/^[0-9.,]*$/.test(raw)) return;
    setFontSizeDrafts((prev) => ({ ...prev, [key]: raw }));
    const normalized = raw.replace(',', '.');
    if (normalized !== '' && !normalized.endsWith('.')) {
      const num = parseFloat(normalized);
      if (Number.isFinite(num) && num >= FONT_SIZE_MIN && num <= FONT_SIZE_MAX) {
        updateElementStyle(key, { size: num });
      }
    }
  };

  const commitFontSizeDraft = (meta) => {
    if (cancelBlurRef.current) {
      cancelBlurRef.current = false;
      clearFontSizeDraft(meta.key);
      return;
    }
    const raw = fontSizeDrafts[meta.key];
    if (raw === undefined) return;
    clearFontSizeDraft(meta.key);

    const trimmed = raw.trim().replace(',', '.');
    if (!trimmed) return;

    const num = parseFloat(trimmed);
    if (!Number.isFinite(num)) return;

    if (num < FONT_SIZE_MIN || num > FONT_SIZE_MAX) {
      setRangeAlert({
        title: 'Ukuran Font Di Luar Batas',
        label: meta.label,
        entered: num,
        min: FONT_SIZE_MIN,
        max: FONT_SIZE_MAX,
        unit: 'pt',
      });
      return;
    }
    updateElementStyle(meta.key, { size: num });
  };

  const stepElementSize = (key, delta) => {
    clearFontSizeDraft(key);
    const meta = CARD_ELEMENT_META[key];
    const current = cardDesign.elements[key]?.size ?? meta.defaultSize;
    updateElementStyle(key, { size: clampFontSize(current + delta) });
  };

  const resetSideElements = (side) => {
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
    setFontSizeDrafts({});
    setQrSizeDraft(null);
    mutateCardDesign(createDefaultCardDesign());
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
  };

  const handleSaveDesignToDb = async () => {
    saveLocalCardDesign(cardDesign);

    if (!navigator.onLine) {
      setDesignOpen(false);
      Swal.fire({
        icon: 'info',
        title: 'Tersimpan di Browser Lokal',
        text: 'Perangkat sedang offline. Pengaturan tersimpan di browser ini dan dapat disimpan ke database saat online.',
        timer: 2600,
        showConfirmButton: false,
      });
      return;
    }

    setSavingDesign(true);
    try {
      const timestamp = Date.now();
      let bgDepanUrl = cardOptions.bgImage;
      let bgDepanPath = cardOptions.bgDepanPath;
      let bgBelakangUrl = cardOptions.bgImageBack;
      let bgBelakangPath = cardOptions.bgBelakangPath;

      if (cardOptions.bgImage && cardOptions.bgImage.startsWith('data:')) {
        const file = dataURLtoFile(cardOptions.bgImage, `bg_depan_${timestamp}.jpg`);
        if (cardOptions.bgDepanPath) {
          await supabase.storage.from('id-card-backgrounds').remove([cardOptions.bgDepanPath]);
        }
        const { error } = await supabase.storage
          .from('id-card-backgrounds')
          .upload(file.name, file, { upsert: true });
        if (error) throw error;
        const { data: urlData } = supabase.storage
          .from('id-card-backgrounds')
          .getPublicUrl(file.name);
        bgDepanUrl = urlData.publicUrl;
        bgDepanPath = file.name;
      }

      if (cardOptions.bgImageBack && cardOptions.bgImageBack.startsWith('data:')) {
        const file = dataURLtoFile(cardOptions.bgImageBack, `bg_belakang_${timestamp}.jpg`);
        if (cardOptions.bgBelakangPath) {
          await supabase.storage.from('id-card-backgrounds').remove([cardOptions.bgBelakangPath]);
        }
        const { error } = await supabase.storage
          .from('id-card-backgrounds')
          .upload(file.name, file, { upsert: true });
        if (error) throw error;
        const { data: urlData } = supabase.storage
          .from('id-card-backgrounds')
          .getPublicUrl(file.name);
        bgBelakangUrl = urlData.publicUrl;
        bgBelakangPath = file.name;
      }

      const fallbackThemeColor =
        cardDesign.classColors[kelasList[0]] || activeClassColor || DEFAULT_PRIMARY_COLOR;

      const basePayload = {
        orientasi: cardOptions.orientation,
        warna_tema: fallbackThemeColor,
        warna_judul: fallbackThemeColor,
        warna_nama: '#0F172A',
        warna_identitas: '#334155',
        warna_ttd: '#0F172A',
        bg_depan: bgDepanUrl,
        bg_depan_path: bgDepanPath,
        bg_belakang: bgBelakangUrl,
        bg_belakang_path: bgBelakangPath,
        mirror_pvc: cardOptions.mirrorPVC,
        tema_kartu: 'light',
        tampil_foto: cardOptions.showFields.photo,
        tampil_qr: cardOptions.showFields.qrcode,
        tampil_logo: cardOptions.showFields.schoolLogo,
        tampil_ttd: cardOptions.showFields.signature,
        zoom_scale: 1,
      };

      const fullPayload = { ...basePayload, desain_kartu: cardDesign };

      const saveRow = async (payloadObj) => {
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
        const isMissingCol =
          /desain_kartu/i.test(result.error.message || '') ||
          result.error.code === 'PGRST204' ||
          result.error.code === '42703';

        if (isMissingCol) {
          missingDesainCol = true;
          result = await saveRow(basePayload);
        }
      }

      if (result.error) throw result.error;

      setCardOptions((prev) => ({
        ...prev,
        bgImage: bgDepanUrl,
        bgDepanPath,
        bgImageBack: bgBelakangUrl,
        bgBelakangPath,
        savedDesignId: result.id || prev.savedDesignId,
      }));

      dirtyDbRef.current = false;
      setHasUnsavedDbChanges(false);
      if (!missingDesainCol) setDbHasDesainKartu(true);
      setDesignOpen(false);

      if (missingDesainCol) {
        Swal.fire({
          icon: 'warning',
          title: 'Tersimpan Sebagian — Jalankan SQL Migrasi',
          text: 'Pengaturan dasar & BG sudah tersimpan ke database, sedangkan warna per kelas, ukuran QR, dan font tersimpan di browser ini. Jalankan file Backend/setup_desain_kartu.sql di Supabase SQL Editor agar sinkron penuh lintas perangkat (Web & Mobile).',
        });
      } else {
        Swal.fire({
          icon: 'success',
          title: 'Pengaturan Kartu Tersimpan',
          text: 'Warna per kelas, orientasi, BG, ukuran QR code, dan tipografi telah disimpan ke database.',
          timer: 2000,
          showConfirmButton: false,
        });
      }
    } catch (error) {
      console.error('Error saving card settings:', error);
      Swal.fire('Gagal', error?.message || 'Gagal menyimpan pengaturan kartu.', 'error');
    } finally {
      setSavingDesign(false);
    }
  };

  const getElementStyle = (key, extra = {}) => {
    const meta = CARD_ELEMENT_META[key];
    const cfg = cardDesign.elements[key] || {
      size: meta.defaultSize,
      bold: meta.defaultBold,
      italic: meta.defaultItalic,
    };
    return {
      fontSize: `${cfg.size}pt`,
      fontWeight: cfg.bold ? meta.boldWeight : 400,
      fontStyle: cfg.italic ? 'italic' : 'normal',
      ...extra,
    };
  };

  const handleTabKeyDown = (e, currentIdx) => {
    let nextIdx = null;
    if (e.key === 'ArrowRight') nextIdx = (currentIdx + 1) % DESIGN_TABS.length;
    else if (e.key === 'ArrowLeft') nextIdx = (currentIdx - 1 + DESIGN_TABS.length) % DESIGN_TABS.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = DESIGN_TABS.length - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      const targetTab = DESIGN_TABS[nextIdx];
      setDesignTab(targetTab.id);
      if (targetTab.id === 'depan') setPreviewSide('depan');
      else if (targetTab.id === 'belakang') setPreviewSide('belakang');
      tabRefs.current[targetTab.id]?.focus();
    }
  };

  const schoolName = dataLembaga?.nama_lembaga || 'SMP IT HIDAYATUL MUBTADI-IEN';
  const schoolAddress = dataLembaga?.alamat || 'Sukaseneng - Compreng - Subang';
  const logoSrc = dataLembaga?.logo_url || 'https://www.e-ujian.com/smpithm/logo';
  const kepalaSekolah = dataLembaga?.kepala_sekolah || 'Kepala Sekolah';

  const renderElementControls = (elements, side) => (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[11px] text-slate-500">
          Atur <strong>ukuran font (pt)</strong>, <strong>Bold (B)</strong>, dan{' '}
          <strong>Italic (I)</strong> secara terpisah untuk tiap elemen{' '}
          {side === 'depan' ? 'sisi depan' : 'sisi belakang'} kartu.
        </p>
        <button
          type="button"
          onClick={() => resetSideElements(side)}
          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
        >
          <RotateCcw className="h-3 w-3" />
          <span>{side === 'depan' ? 'Reset Font Depan' : 'Reset Belakang & QR'}</span>
        </button>
      </div>

      <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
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
            <div
              key={meta.key}
              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 transition ${
                isModified
                  ? 'border-primary/40 bg-primaryContainer/50'
                  : 'border-slate-200 bg-slate-50/70'
              }`}
            >
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-bold text-slate-800">{meta.label}</p>
                <p className="text-[10px] text-slate-500">
                  Default: {meta.defaultSize}pt
                  {meta.defaultBold ? ' • Bold' : ''}
                  {meta.defaultItalic ? ' • Italic' : ''}
                </p>
              </div>

              <div className="flex shrink-0 items-center gap-1.5">
                <div className="flex items-center rounded-lg border border-slate-200 bg-white">
                  <button
                    type="button"
                    onClick={() => stepElementSize(meta.key, -FONT_SIZE_STEP)}
                    disabled={cfg.size <= FONT_SIZE_MIN}
                    aria-label={`Perkecil ukuran font ${meta.label}`}
                    className="flex h-7 w-6 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Minus className="h-3 w-3" />
                  </button>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={
                      fontSizeDrafts[meta.key] !== undefined
                        ? fontSizeDrafts[meta.key]
                        : String(cfg.size)
                    }
                    onFocus={(e) => {
                      setFontSizeDrafts((prev) => ({ ...prev, [meta.key]: String(cfg.size) }));
                      e.target.select();
                    }}
                    onChange={(e) => handleFontSizeInputChange(meta.key, e.target.value)}
                    onBlur={() => commitFontSizeDraft(meta)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        e.currentTarget.blur();
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        e.stopPropagation();
                        cancelBlurRef.current = true;
                        clearFontSizeDraft(meta.key);
                        e.currentTarget.blur();
                      }
                    }}
                    aria-label={`Ukuran font ${meta.label} dalam pt`}
                    className="h-7 w-11 border-x border-slate-200 bg-transparent text-center text-[11px] font-bold text-slate-800 outline-none focus:bg-primaryContainer/60"
                  />
                  <button
                    type="button"
                    onClick={() => stepElementSize(meta.key, FONT_SIZE_STEP)}
                    disabled={cfg.size >= FONT_SIZE_MAX}
                    aria-label={`Perbesar ukuran font ${meta.label}`}
                    className="flex h-7 w-6 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
                <span className="w-4 text-[10px] font-bold text-slate-400">pt</span>

                <button
                  type="button"
                  onClick={() => updateElementStyle(meta.key, { bold: !cfg.bold })}
                  aria-pressed={cfg.bold}
                  aria-label={`Bold untuk ${meta.label}`}
                  title="Tebal (Bold)"
                  className={`flex h-7 w-7 items-center justify-center rounded-lg border text-xs font-extrabold transition ${
                    cfg.bold
                      ? 'border-primary bg-primary text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  B
                </button>

                <button
                  type="button"
                  onClick={() => updateElementStyle(meta.key, { italic: !cfg.italic })}
                  aria-pressed={cfg.italic}
                  aria-label={`Italic untuk ${meta.label}`}
                  title="Miring (Italic)"
                  className={`flex h-7 w-7 items-center justify-center rounded-lg border font-serif text-xs font-bold italic transition ${
                    cfg.italic
                      ? 'border-primary bg-primary text-white shadow-sm'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-100'
                  }`}
                >
                  I
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderCard = (siswa, isBack = false, { rotated = true, applyMirror = true } = {}) => {
    const isPortrait = cardOptions.orientation === 'portrait';
    const palette = getCardPalette(cardDesign.classColors[siswa.kelas] || DEFAULT_PRIMARY_COLOR);
    const bgUrl = isBack ? cardOptions.bgImageBack : cardOptions.bgImage;
    const encryptedNIPD = siswa.encryptedNipd || siswa.nipd || 'NO-DATA';
    const addressDetails = [siswa.alamat_detail, siswa.desa, siswa.kecamatan, siswa.kabupaten]
      .filter(Boolean)
      .join(' - ')
      .toLowerCase();
    const ttlText = `${(siswa.tempat_lahir || '-').toLowerCase()}, ${formatTanggalLahirId(
      siswa.tanggal_lahir
    )}`;
    const qrSize = clampQrSize(cardDesign.qrSize ?? QR_SIZE_DEFAULT);

    // Layer BG menggunakan <img> agar selalu ikut tercetak tanpa perlu centang "Background graphics"
    const backgroundLayer = (
      <>
        <div
          className="pointer-events-none absolute inset-0 z-0"
          style={{
            backgroundColor: bgUrl ? '#FFFFFF' : palette.softBg,
            WebkitPrintColorAdjust: 'exact',
            printColorAdjust: 'exact',
          }}
        />
        {bgUrl && (
          <img
            src={bgUrl}
            alt=""
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
          />
        )}
      </>
    );

    const cardContent = isPortrait ? (
      <div
        className={`relative flex shrink-0 flex-col overflow-hidden border bg-white ${
          rotated
            ? isBack
              ? 'print-rotate-minus-90'
              : 'print-rotate-90'
            : 'rounded-[2.5mm] shadow-md'
        }`}
        style={{
          width: '56mm',
          height: '87.6mm',
          borderColor: palette.softBorder,
          ...(rotated
            ? {
                transform: isBack ? 'rotate(-90deg)' : 'rotate(90deg)',
                transformOrigin: 'center',
              }
            : {}),
          boxSizing: 'border-box',
        }}
      >
        {backgroundLayer}
        <div
          className="absolute left-0 top-0 z-10 h-1.5 w-full"
          style={{ backgroundColor: palette.primary }}
        />

        {!isBack ? (
          <div className="relative z-10 flex h-full w-full flex-col p-2.5 pt-3.5">
            {/* Header Sekolah */}
            <div className="mb-1.5 flex w-full shrink-0 items-center justify-start gap-1.5">
              {cardOptions.showFields.schoolLogo && (
                <img
                  src={logoSrc}
                  alt="Logo Sekolah"
                  className="h-7 w-7 shrink-0 object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
              <div
                className="flex w-full min-w-0 flex-col border-b-[1.5px] pb-0.5 text-left"
                style={{ borderColor: palette.primary }}
              >
                <span
                  className="uppercase leading-tight"
                  style={getElementStyle('front_school_name', { color: palette.titleOnLight })}
                >
                  {schoolName}
                </span>
                <span
                  className="mt-[1px] line-clamp-2 leading-tight text-slate-600"
                  style={getElementStyle('front_school_address')}
                >
                  {schoolAddress}
                </span>
              </div>
            </div>

            {/* Foto + Nama + Biodata + TTD */}
            <div className="flex w-full flex-1 flex-col items-center">
              {cardOptions.showFields.photo && (
                <div
                  className="mx-auto mb-1.5 flex h-[27mm] w-[21.5mm] shrink-0 items-center justify-center overflow-hidden rounded-lg border-2 border-white bg-slate-100 shadow-sm"
                  style={{ boxShadow: `0 0 0 1px ${palette.softBorder}` }}
                >
                  {siswa.foto_url ? (
                    <img
                      src={siswa.foto_url}
                      alt={siswa.nama}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="text-[7px] font-medium text-slate-400">No Photo</span>
                  )}
                </div>
              )}

              <h3
                className="line-clamp-2 w-full px-1 text-center uppercase leading-snug text-slate-900"
                style={getElementStyle('front_student_name')}
              >
                {siswa.nama}
              </h3>

              <p
                className="mx-auto mb-1 mt-0.5 w-2/3 border-b pb-0.5 text-center tracking-wider"
                style={getElementStyle('front_student_subtitle', {
                  color: palette.titleOnLight,
                  borderBottomColor: palette.dividerBorder,
                })}
              >
                PESERTA DIDIK
              </p>

              <table className="mt-0.5 w-full leading-tight text-slate-700">
                <tbody>
                  <tr>
                    <td
                      className="w-[11.5mm] align-top text-slate-600"
                      style={getElementStyle('front_bio_label')}
                    >
                      NIPD
                    </td>
                    <td
                      className="w-[2mm] align-top text-slate-500"
                      style={getElementStyle('front_bio_label')}
                    >
                      :
                    </td>
                    <td
                      className="align-top text-slate-900"
                      style={getElementStyle('front_bio_nipd')}
                    >
                      {siswa.nipd || '-'}
                    </td>
                  </tr>
                  <tr>
                    <td
                      className="align-top text-slate-600"
                      style={getElementStyle('front_bio_label')}
                    >
                      NISN
                    </td>
                    <td
                      className="align-top text-slate-500"
                      style={getElementStyle('front_bio_label')}
                    >
                      :
                    </td>
                    <td
                      className="align-top text-slate-800"
                      style={getElementStyle('front_bio_nisn')}
                    >
                      {siswa.nisn || '-'}
                    </td>
                  </tr>
                  <tr>
                    <td
                      className="align-top text-slate-600"
                      style={getElementStyle('front_bio_label')}
                    >
                      Kelas
                    </td>
                    <td
                      className="align-top text-slate-500"
                      style={getElementStyle('front_bio_label')}
                    >
                      :
                    </td>
                    <td
                      className="align-top"
                      style={getElementStyle('front_bio_kelas', { color: palette.titleOnLight })}
                    >
                      {siswa.kelas || '-'}
                    </td>
                  </tr>
                  <tr>
                    <td
                      className="align-top text-slate-600"
                      style={getElementStyle('front_bio_label')}
                    >
                      TTL
                    </td>
                    <td
                      className="align-top text-slate-500"
                      style={getElementStyle('front_bio_label')}
                    >
                      :
                    </td>
                    <td
                      className="align-top capitalize text-slate-800"
                      style={getElementStyle('front_bio_ttl')}
                    >
                      {ttlText}
                    </td>
                  </tr>
                  <tr>
                    <td
                      className="align-top text-slate-600"
                      style={getElementStyle('front_bio_label')}
                    >
                      Alamat
                    </td>
                    <td
                      className="align-top text-slate-500"
                      style={getElementStyle('front_bio_label')}
                    >
                      :
                    </td>
                    <td
                      className="line-clamp-2 align-top capitalize text-slate-800"
                      style={getElementStyle('front_bio_alamat')}
                    >
                      {addressDetails || '-'}
                    </td>
                  </tr>
                </tbody>
              </table>

              {cardOptions.showFields.signature && (
                <div className="mb-0.5 mt-auto flex w-full shrink-0 items-end justify-end px-1">
                  <div className="flex flex-col items-center text-center">
                    <p
                      className="leading-tight text-slate-700"
                      style={getElementStyle('front_signature', { fontStyle: 'normal' })}
                    >
                      Kepala Sekolah,
                    </p>
                    <div className="mt-2.5 border-b border-slate-400 px-1 font-serif leading-tight text-slate-900">
                      <span style={getElementStyle('front_signature')}>{kepalaSekolah}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          /* SISI BELAKANG PORTRAIT */
          <div className="relative z-10 flex h-full w-full flex-col p-3.5 pt-4 text-center">
            <div className="mb-2 shrink-0">
              <h3
                className="mb-1.5 inline-block border-b pb-0.5 uppercase leading-tight"
                style={getElementStyle('back_title', {
                  color: palette.titleOnLight,
                  borderBottomColor: palette.dividerBorder,
                })}
              >
                Ketentuan Kartu
              </h3>
              <ol
                className="w-full list-decimal space-y-1 pl-3.5 pr-0.5 text-left leading-snug text-slate-700"
                style={getElementStyle('back_rules')}
              >
                <li>Kartu ini adalah identitas resmi peserta didik.</li>
                <li>Wajib dibawa dan dipakai selama berada di sekolah.</li>
                <li>Digunakan untuk presensi kehadiran &amp; administrasi.</li>
                <li>Apabila hilang/rusak, segera melapor.</li>
              </ol>
              <p
                className="mt-1.5 leading-tight text-slate-600"
                style={getElementStyle('back_footer')}
              >
                ** Berlaku selama menjadi siswa **
              </p>
            </div>

            <div className="mb-1 mt-auto flex shrink-0 flex-col items-center">
              {cardOptions.showFields.qrcode && (
                <div
                  className="flex items-center justify-center rounded-xl border bg-white p-1.5 shadow-sm"
                  style={{ borderColor: palette.qrBorder }}
                >
                  <QRCodeSVG value={encryptedNIPD} size={qrSize} level="M" />
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    ) : (
      /* LANDSCAPE LAYOUT (87.6mm x 56mm) */
      <div
        className={`relative flex shrink-0 overflow-hidden border bg-white ${
          isBack ? 'flex-row-reverse' : 'flex-col'
        } ${!rotated ? 'rounded-[2.5mm] shadow-md' : ''}`}
        style={{
          width: '87.6mm',
          height: '56mm',
          borderColor: palette.softBorder,
          boxSizing: 'border-box',
        }}
      >
        {backgroundLayer}
        <div
          className={`absolute top-0 z-10 h-full w-1.5 ${isBack ? 'right-0' : 'left-0'}`}
          style={{ backgroundColor: palette.primary }}
        />

        {!isBack ? (
          <div className="relative z-10 flex h-full w-full flex-col p-2.5 pl-3.5">
            {/* Header Sekolah Landscape */}
            <div
              className="mb-1 flex w-full shrink-0 items-center justify-start gap-2 border-b-[2px] pb-1"
              style={{ borderBottomColor: palette.primary }}
            >
              {cardOptions.showFields.schoolLogo && (
                <img
                  src={logoSrc}
                  alt="Logo Sekolah"
                  className="h-7 w-7 shrink-0 object-contain"
                  onError={(e) => {
                    e.currentTarget.style.display = 'none';
                  }}
                />
              )}
              <div className="flex w-full min-w-0 flex-col text-left">
                <span
                  className="uppercase leading-tight"
                  style={getElementStyle('front_school_name', { color: palette.titleOnLight })}
                >
                  {schoolName}
                </span>
                <span
                  className="mt-[1px] line-clamp-1 leading-tight text-slate-600"
                  style={getElementStyle('front_school_address')}
                >
                  {schoolAddress}
                </span>
              </div>
            </div>

            <div className="mt-0.5 flex flex-1 items-center gap-3 overflow-hidden">
              {cardOptions.showFields.photo && (
                <div className="flex shrink-0 flex-col items-center">
                  <div
                    className="flex h-[27mm] w-[21mm] items-center justify-center overflow-hidden rounded-xl border-2 border-white bg-slate-100 shadow-sm"
                    style={{ boxShadow: `0 0 0 1px ${palette.softBorder}` }}
                  >
                    {siswa.foto_url ? (
                      <img
                        src={siswa.foto_url}
                        alt={siswa.nama}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="text-[7px] font-medium text-slate-400">No Photo</span>
                    )}
                  </div>
                </div>
              )}

              <div className="flex h-full min-w-0 flex-1 flex-col justify-start py-0.5">
                <h3
                  className="mb-1 line-clamp-1 border-b pb-0.5 uppercase leading-snug text-slate-900"
                  style={getElementStyle('front_student_name', {
                    borderBottomColor: palette.dividerBorder,
                  })}
                >
                  {siswa.nama}
                </h3>

                <table className="w-full leading-tight text-slate-700">
                  <tbody>
                    <tr>
                      <td
                        className="w-[11.5mm] align-top text-slate-600"
                        style={getElementStyle('front_bio_label')}
                      >
                        NIPD
                      </td>
                      <td
                        className="w-[2mm] align-top text-slate-500"
                        style={getElementStyle('front_bio_label')}
                      >
                        :
                      </td>
                      <td
                        className="align-top text-slate-900"
                        style={getElementStyle('front_bio_nipd')}
                      >
                        {siswa.nipd || '-'}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className="align-top text-slate-600"
                        style={getElementStyle('front_bio_label')}
                      >
                        NISN
                      </td>
                      <td
                        className="align-top text-slate-500"
                        style={getElementStyle('front_bio_label')}
                      >
                        :
                      </td>
                      <td
                        className="align-top text-slate-800"
                        style={getElementStyle('front_bio_nisn')}
                      >
                        {siswa.nisn || '-'}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className="align-top text-slate-600"
                        style={getElementStyle('front_bio_label')}
                      >
                        Kelas
                      </td>
                      <td
                        className="align-top text-slate-500"
                        style={getElementStyle('front_bio_label')}
                      >
                        :
                      </td>
                      <td
                        className="align-top"
                        style={getElementStyle('front_bio_kelas', { color: palette.titleOnLight })}
                      >
                        {siswa.kelas || '-'}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className="align-top text-slate-600"
                        style={getElementStyle('front_bio_label')}
                      >
                        TTL
                      </td>
                      <td
                        className="align-top text-slate-500"
                        style={getElementStyle('front_bio_label')}
                      >
                        :
                      </td>
                      <td
                        className="align-top capitalize text-slate-800"
                        style={getElementStyle('front_bio_ttl')}
                      >
                        {ttlText}
                      </td>
                    </tr>
                    <tr>
                      <td
                        className="align-top text-slate-600"
                        style={getElementStyle('front_bio_label')}
                      >
                        Alamat
                      </td>
                      <td
                        className="align-top text-slate-500"
                        style={getElementStyle('front_bio_label')}
                      >
                        :
                      </td>
                      <td
                        className="line-clamp-2 align-top capitalize text-slate-800"
                        style={getElementStyle('front_bio_alamat')}
                      >
                        {addressDetails || '-'}
                      </td>
                    </tr>
                  </tbody>
                </table>

                {cardOptions.showFields.signature && (
                  <div className="mt-auto flex w-full shrink-0 justify-end pr-1">
                    <div className="flex flex-col items-center text-center">
                      <p
                        className="leading-tight text-slate-700"
                        style={getElementStyle('front_signature', { fontStyle: 'normal' })}
                      >
                        Kepala Sekolah,
                      </p>
                      <div className="mt-2 border-b border-slate-400 px-1 font-serif leading-tight text-slate-900">
                        <span style={getElementStyle('front_signature')}>{kepalaSekolah}</span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* SISI BELAKANG LANDSCAPE */
          <div className="relative z-10 flex h-full w-full items-center gap-2 p-2.5 pr-3.5">
            <div className="flex min-w-0 flex-1 flex-col justify-center pl-1.5">
              <h3
                className="mb-1.5 w-max border-b pb-0.5 uppercase leading-tight"
                style={getElementStyle('back_title', {
                  color: palette.titleOnLight,
                  borderBottomColor: palette.dividerBorder,
                })}
              >
                Ketentuan Kartu
              </h3>
              <ol
                className="list-decimal space-y-1 pl-3.5 pr-1 leading-snug text-slate-700"
                style={getElementStyle('back_rules')}
              >
                <li>Kartu ini adalah identitas resmi peserta didik.</li>
                <li>Wajib dibawa dan dipakai selama berada di sekolah.</li>
                <li>Digunakan untuk presensi kehadiran &amp; administrasi.</li>
                <li>Apabila hilang atau rusak, melapor kepada pihak sekolah.</li>
              </ol>
              <p
                className="mt-2 leading-tight text-slate-600"
                style={getElementStyle('back_footer')}
              >
                ** Berlaku selama menjadi siswa **
              </p>
            </div>
            {cardOptions.showFields.qrcode && (
              <div
                className="flex shrink-0 flex-col items-center justify-center border-l pl-2.5 pr-1"
                style={{ borderLeftColor: palette.dividerBorder }}
              >
                <div
                  className="flex items-center justify-center rounded-xl border bg-white p-1.5 shadow-sm"
                  style={{ borderColor: palette.qrBorder }}
                >
                  <QRCodeSVG
                    value={encryptedNIPD}
                    size={Math.min(qrSize, 130)}
                    level="M"
                  />
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );

    if (!rotated) return cardContent;

    return (
      <div
        className="relative flex shrink-0 items-center justify-center"
        style={{
          width: '87.6mm',
          height: '56mm',
          ...(applyMirror && cardOptions.mirrorPVC ? { transform: 'scaleX(-1)' } : {}),
        }}
      >
        {cardContent}
      </div>
    );
  };

  return (
    <div className="min-h-screen pb-16 space-y-[26px] font-sans">
      {/* Sticky Page Header (Standar SMP IT HM 4B + Golden Ratio) */}
      <header
        ref={stickyHeaderRef}
        className="sticky -top-4 md:-top-8 -mx-4 md:-mx-8 -mt-4 md:-mt-8 px-4 md:px-8 py-4 z-30 bg-white/95 backdrop-blur-sm border-b border-gray-200 print:hidden"
      >
        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-[42px] h-[42px] rounded-[10px] bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Users size={20} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[20px] sm:text-[26px] leading-[26px] sm:leading-[34px] font-bold text-primary tracking-[-0.015em] truncate">
                Cetak Kartu Siswa
              </h1>
              <p className="mt-0.5 text-[13px] leading-[21px] text-gray-600 truncate">
                Ukuran PVC 56mm &times; 87.6mm &bull; 5 siswa bolak-balik per lembar A4 &bull; QR Code Presensi, Login &amp; CBT
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => window.print()}
            disabled={cards.length === 0}
            className="inline-flex w-full items-center justify-center gap-2 rounded-[10px] bg-primary px-4 py-2.5 text-[13px] leading-none font-bold text-white shadow-xs transition hover:bg-indigo-900 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto cursor-pointer shrink-0"
          >
            <Printer className="h-4 w-4" />
            <span>Cetak / Simpan PDF ({cards.length} Siswa)</span>
          </button>
        </div>
      </header>

      {/* Bar Kontrol Atas Ringkas (Pola SDN Sukaseneng) */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="selectKelasCetak" className="text-xs font-bold text-slate-600">
            Pilih Kelas:
          </label>
          <select
            id="selectKelasCetak"
            value={selectedKelas}
            onChange={(e) => {
              setSelectedKelas(e.target.value);
              setCustomSelectedIds(null);
            }}
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 outline-none focus:border-primary focus:bg-white"
          >
            {kelasList.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
            <option value="SEMUA">Semua Kelas ({allSiswa.length} Siswa)</option>
          </select>

          <button
            type="button"
            onClick={openPicker}
            disabled={allSiswa.length === 0}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-bold transition disabled:opacity-50 ${
              customSelectedIds !== null
                ? 'border-primary bg-primaryContainer text-primary'
                : 'border-slate-200 bg-white text-slate-700 hover:border-primary/40 hover:bg-primaryContainer/50 hover:text-primary'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            <span>
              {customSelectedIds !== null
                ? `Pilih Siswa (${cards.length} dipilih)`
                : 'Pilih Siswa'}
            </span>
          </button>

          {customSelectedIds !== null && (
            <button
              type="button"
              onClick={() => setCustomSelectedIds(null)}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-2 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
              title="Kembali cetak semua siswa sesuai filter kelas"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setDesignOpen(true)}
            className="relative inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 transition hover:border-primary/40 hover:bg-primaryContainer/50 hover:text-primary"
          >
            <Palette className="h-3.5 w-3.5" />
            <span>Atur Warna &amp; Font</span>
            {hasUnsavedDbChanges && (
              <span
                title="Ada perubahan desain yang belum disimpan ke database"
                className="h-2 w-2 rounded-full bg-amber-500"
              />
            )}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <span>
            Total <strong className="text-slate-800">{pages.length} lembar A4</strong> (
            {cards.length} siswa &bull; 5 kartu depan &amp; belakang/halaman). Skala cetak{' '}
            <strong className="text-slate-700">100%</strong>, margin{' '}
            <strong className="text-slate-700">None</strong>.
          </span>
          <span className="rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-[10px] font-bold uppercase text-slate-700">
            {cardOptions.orientation === 'portrait' ? 'Portrait' : 'Landscape'}
          </span>
          {cardOptions.mirrorPVC && (
            <span className="inline-flex items-center gap-1 rounded-md border border-orange-200 bg-orange-50 px-2 py-0.5 text-[10px] font-bold text-orange-700">
              <FlipHorizontal className="h-3 w-3" />
              Mirror PVC
            </span>
          )}
        </div>
      </div>

      {/* Area Preview Lembar A4 Lebar Penuh */}
      {isLoading ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white py-20 text-slate-400 print:hidden">
          <div className="mb-3 h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
          <p className="text-xs font-medium">Memuat data siswa dan pengaturan kartu...</p>
        </div>
      ) : cards.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-300 bg-slate-100/70 py-20 text-center print:hidden">
          <div className="mb-4 flex h-20 w-20 items-center justify-center rounded-full bg-slate-200 text-slate-500">
            <LayoutTemplate className="h-9 w-9" />
          </div>
          <h3 className="text-base font-bold text-slate-700">Belum Ada Kartu Terpilih</h3>
          <p className="mt-1 max-w-sm text-xs text-slate-500">
            Pilih kelas pada dropdown di atas atau klik tombol <strong>Pilih Siswa</strong> untuk
            memilih siswa lintas kelas.
          </p>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-6 overflow-x-auto pb-10 print:block print:overflow-visible print:p-0">
          <div id="printSheets" className="flex flex-col items-center gap-6 print:block">
            {pages.map((pageStudents, pageIndex) => (
              <div
                key={pageIndex}
                className="a4-sheet relative bg-white shadow-lg"
                style={{
                  width: '210mm',
                  height: '297mm',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'flex-start',
                  paddingTop: '4.5mm',
                  boxSizing: 'border-box',
                }}
              >
                {pageStudents.map((siswa, i) => (
                  <div
                    key={siswa.id}
                    className="flex w-full justify-center"
                    style={{
                      gap: '8mm',
                      breakInside: 'avoid',
                      pageBreakInside: 'avoid',
                      marginBottom: i === pageStudents.length - 1 ? '0' : '2mm',
                    }}
                  >
                    {renderCard(siswa, false)}
                    {renderCard(siswa, true)}
                  </div>
                ))}

                <div className="no-print absolute right-2 top-2 rounded bg-slate-800/80 px-2 py-0.5 text-[10px] font-bold text-white">
                  Hal {pageIndex + 1} / {pages.length}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Popup 1: Pengaturan Desain Kartu (3 Tab + Live Preview 1 Kartu Dummy) */}
      <ModalDialog
        open={designOpen}
        onClose={() => setDesignOpen(false)}
        title="Pengaturan Desain Kartu Siswa"
        subtitle="Warna utama tersimpan terpisah per rombel; orientasi, BG, elemen, ukuran QR code, dan tipografi berlaku seragam."
        maxWidth="max-w-6xl"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span
              className={`text-[11px] font-semibold ${
                hasUnsavedDbChanges
                  ? 'text-amber-700'
                  : dbHasDesainKartu
                    ? 'text-emerald-700'
                    : 'text-slate-500'
              }`}
            >
              {hasUnsavedDbChanges
                ? 'Ada perubahan belum disimpan ke database'
                : dbHasDesainKartu
                  ? 'Tersimpan di database Supabase'
                  : 'Tersimpan lokal • klik Simpan untuk sinkron ke database'}
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={resetAllDesign}
                disabled={savingDesign}
                className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                <span>Reset Semua</span>
              </button>
              <button
                type="button"
                onClick={() => setDesignOpen(false)}
                disabled={savingDesign}
                className="rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="button"
                onClick={handleSaveDesignToDb}
                disabled={savingDesign}
                className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-900 disabled:opacity-50"
              >
                <Save className="h-3.5 w-3.5" />
                <span>{savingDesign ? 'Menyimpan...' : 'Simpan'}</span>
              </button>
            </div>
          </div>
        }
      >
        <div
          className={`grid grid-cols-1 gap-5 ${
            cardOptions.orientation === 'landscape'
              ? 'lg:grid-cols-[minmax(0,1fr)_356px]'
              : 'lg:grid-cols-[minmax(0,1fr)_252px]'
          }`}
        >
          {/* Kolom Kiri: Tab & Kontrol Pengaturan */}
          <div className="min-w-0 space-y-4">
            {/* Single-row scrollable tablist mengikuti modern-web-guidance tabs */}
            <div
              role="tablist"
              aria-label="Kategori Pengaturan Kartu"
              className="flex flex-nowrap items-center gap-1.5 overflow-x-auto border-b border-slate-200 pb-2"
            >
              {DESIGN_TABS.map((tab, idx) => {
                const Icon = tab.icon;
                const isSelected = designTab === tab.id;
                const labelText =
                  tab.id === 'depan' ? `${tab.label} (${frontElements.length})` : tab.label;
                return (
                  <button
                    key={tab.id}
                    ref={(el) => {
                      tabRefs.current[tab.id] = el;
                    }}
                    id={`design-tab-${tab.id}`}
                    type="button"
                    role="tab"
                    tabIndex={isSelected ? 0 : -1}
                    aria-selected={isSelected}
                    onKeyDown={(e) => handleTabKeyDown(e, idx)}
                    onClick={() => {
                      setDesignTab(tab.id);
                      if (tab.id === 'depan') setPreviewSide('depan');
                      else if (tab.id === 'belakang') setPreviewSide('belakang');
                    }}
                    className={`design-tab-btn inline-flex flex-none items-center gap-1.5 rounded-t-xl px-3.5 py-2 text-xs font-bold transition ${
                      isSelected
                        ? 'bg-primaryContainer text-primary'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    <span>{labelText}</span>
                  </button>
                );
              })}
            </div>

            {/* Tab 1: Warna Utama Per Rombel + Pengaturan Global Kartu */}
            {designTab === 'warna' && (
              <div
                role="tabpanel"
                aria-labelledby="design-tab-warna"
                className="space-y-4"
              >
                {kelasList.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">
                    Belum ada data kelas siswa.
                  </p>
                ) : (
                  <>
                    <div>
                      <p className="mb-2 text-xs font-bold text-slate-700">
                        1. Pilih Rombel yang Akan Diatur Warna Utamanya:
                      </p>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                        {kelasList.map((kelas) => {
                          const savedColor =
                            cardDesign.classColors[kelas] || DEFAULT_PRIMARY_COLOR;
                          const isSelected = kelas === activeColorTarget;
                          return (
                            <button
                              key={kelas}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setColorTargetKelas(kelas)}
                              className={`flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-left transition ${
                                isSelected
                                  ? 'border-slate-900 bg-slate-900 text-white shadow-sm'
                                  : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-slate-100'
                              }`}
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  aria-hidden="true"
                                  className="h-4 w-4 shrink-0 rounded-full border border-white/80 shadow-sm"
                                  style={{
                                    backgroundColor: savedColor,
                                    forcedColorAdjust: 'none',
                                  }}
                                />
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-bold leading-tight">
                                    {kelas}
                                  </p>
                                  <p
                                    className={`font-mono text-[10px] leading-tight ${
                                      isSelected ? 'text-slate-300' : 'text-slate-400'
                                    }`}
                                  >
                                    {savedColor}
                                  </p>
                                </div>
                              </div>
                              {isSelected && <Check className="h-4 w-4 shrink-0" />}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Editor Warna untuk Rombel Terpilih */}
                    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-xs font-bold text-slate-800">
                          2. Atur Warna Utama untuk{' '}
                          <span className="text-primary">{activeColorTarget}</span>
                        </p>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => applyColorToAllClasses(activeClassColor)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
                          >
                            Terapkan ke Semua Kelas
                          </button>
                          <button
                            type="button"
                            onClick={() => resetClassColor(activeColorTarget)}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
                          >
                            <RotateCcw className="h-3 w-3" />
                            <span>Reset Kelas Ini</span>
                          </button>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-3">
                        <div className="flex items-center gap-2">
                          <label
                            htmlFor="cardPrimaryColorPicker"
                            className="text-xs font-semibold text-slate-600"
                          >
                            Pilih Warna:
                          </label>
                          <input
                            id="cardPrimaryColorPicker"
                            type="color"
                            value={activeClassColor}
                            onChange={(e) => setClassColor(activeColorTarget, e.target.value)}
                            className="h-8 w-10 cursor-pointer rounded-lg border border-slate-300 bg-white p-0.5"
                          />
                          <input
                            type="text"
                            value={hexInput}
                            onChange={(e) => handleHexInputChange(e.target.value)}
                            onBlur={handleHexInputBlur}
                            maxLength={7}
                            aria-label={`Kode warna hex untuk ${activeColorTarget}`}
                            className="h-8 w-24 rounded-lg border border-slate-200 bg-white px-2 font-mono text-xs font-bold uppercase text-slate-800 outline-none focus:border-primary"
                          />
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5">
                          {COLOR_PRESETS.map((preset) => {
                            const isActive =
                              normalizeHex(activeClassColor) === normalizeHex(preset.hex);
                            const checkColor =
                              getContrastRatio('#FFFFFF', preset.hex) >=
                              getContrastRatio('#0F172A', preset.hex)
                                ? '#FFFFFF'
                                : '#0F172A';
                            return (
                              <button
                                key={preset.hex}
                                type="button"
                                onClick={() => setClassColor(activeColorTarget, preset.hex)}
                                aria-label={`Pilih warna ${preset.name} untuk ${activeColorTarget}`}
                                aria-pressed={isActive}
                                title={preset.name}
                                className={`flex h-7 w-7 items-center justify-center rounded-full border-2 transition ${
                                  isActive
                                    ? 'scale-110 border-slate-900 shadow-sm'
                                    : 'border-white hover:scale-105'
                                }`}
                                style={{
                                  backgroundColor: preset.hex,
                                  forcedColorAdjust: 'none',
                                }}
                              >
                                {isActive && (
                                  <Check
                                    className="h-3.5 w-3.5 stroke-[3]"
                                    style={{ color: checkColor }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </>
                )}

                {/* Pengaturan Global Kartu: Orientasi, Mirror PVC, Elemen & Background */}
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                  <p className="text-xs font-bold text-slate-800">
                    3. Pengaturan Cetak, Elemen &amp; Background (Berlaku untuk Semua Kelas)
                  </p>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {/* Orientasi */}
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Orientasi Kartu
                      </span>
                      <div className="flex h-9 items-center rounded-xl border border-slate-200 bg-white p-1">
                        <button
                          type="button"
                          aria-pressed={cardOptions.orientation === 'portrait'}
                          onClick={() =>
                            mutateCardOptions((prev) => ({ ...prev, orientation: 'portrait' }))
                          }
                          className={`h-full flex-1 rounded-lg text-xs font-bold transition ${
                            cardOptions.orientation === 'portrait'
                              ? 'bg-primary text-white shadow-sm'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Portrait
                        </button>
                        <button
                          type="button"
                          aria-pressed={cardOptions.orientation === 'landscape'}
                          onClick={() =>
                            mutateCardOptions((prev) => ({ ...prev, orientation: 'landscape' }))
                          }
                          className={`h-full flex-1 rounded-lg text-xs font-bold transition ${
                            cardOptions.orientation === 'landscape'
                              ? 'bg-primary text-white shadow-sm'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          Landscape
                        </button>
                      </div>
                    </div>

                    {/* Mirror PVC */}
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Material Cetak PVC
                      </span>
                      <label className="flex h-9 cursor-pointer items-center justify-center gap-2 rounded-xl border border-orange-200 bg-orange-50 px-3 transition hover:bg-orange-100">
                        <input
                          type="checkbox"
                          checked={cardOptions.mirrorPVC}
                          onChange={(e) =>
                            mutateCardOptions((prev) => ({
                              ...prev,
                              mirrorPVC: e.target.checked,
                            }))
                          }
                          className="h-3.5 w-3.5 accent-orange-500"
                        />
                        <span className="text-xs font-bold text-orange-800">
                          Mirror PVC (Cetak Terbalik)
                        </span>
                      </label>
                    </div>
                  </div>

                  {/* Tampilan Elemen */}
                  <div className="flex flex-col gap-1">
                    <span className="text-[10px] font-bold uppercase text-slate-500">
                      Tampilan Elemen Kartu
                    </span>
                    <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-white px-3 py-2">
                      {[
                        { key: 'photo', label: 'Foto Siswa' },
                        { key: 'qrcode', label: 'QR Code' },
                        { key: 'schoolLogo', label: 'Logo Sekolah' },
                        { key: 'signature', label: 'TTD Kepsek' },
                      ].map(({ key, label }) => (
                        <label
                          key={key}
                          className="flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-700"
                        >
                          <input
                            type="checkbox"
                            checked={cardOptions.showFields[key]}
                            onChange={(e) =>
                              mutateCardOptions((prev) => ({
                                ...prev,
                                showFields: { ...prev.showFields, [key]: e.target.checked },
                              }))
                            }
                            className="h-3.5 w-3.5 accent-primary"
                          />
                          <span>{label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {/* Upload Background Depan & Belakang */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Background Depan (Opsional)
                      </span>
                      <div className="flex h-9 items-center gap-1.5">
                        <label className="flex h-full flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100">
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleBgUpload(e, 'front')}
                          />
                          <ImageIcon className="h-3.5 w-3.5 text-primary" />
                          <span>{cardOptions.bgImage ? 'Ganti BG Depan' : 'Unggah BG Depan'}</span>
                        </label>
                        {cardOptions.bgImage && (
                          <button
                            type="button"
                            onClick={() => removeBgImage('front')}
                            aria-label="Hapus Background Depan"
                            title="Hapus Background Depan"
                            className="flex h-full w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1">
                      <span className="text-[10px] font-bold uppercase text-slate-500">
                        Background Belakang (Opsional)
                      </span>
                      <div className="flex h-9 items-center gap-1.5">
                        <label className="flex h-full flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-700 transition hover:bg-slate-100">
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => handleBgUpload(e, 'back')}
                          />
                          <ImageIcon className="h-3.5 w-3.5 text-primary" />
                          <span>
                            {cardOptions.bgImageBack ? 'Ganti BG Belakang' : 'Unggah BG Belakang'}
                          </span>
                        </label>
                        {cardOptions.bgImageBack && (
                          <button
                            type="button"
                            onClick={() => removeBgImage('back')}
                            aria-label="Hapus Background Belakang"
                            title="Hapus Background Belakang"
                            className="flex h-full w-9 items-center justify-center rounded-xl border border-red-200 bg-red-50 text-red-600 hover:bg-red-100"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* Tab 2: Font Sisi Depan */}
            {designTab === 'depan' && (
              <div role="tabpanel" aria-labelledby="design-tab-depan">
                {renderElementControls(frontElements, 'depan')}
              </div>
            )}

            {/* Tab 3: Sisi Belakang (QR & Font) */}
            {designTab === 'belakang' && (
              <div role="tabpanel" aria-labelledby="design-tab-belakang" className="space-y-4">
                <div
                  className={`rounded-xl border p-3.5 transition ${
                    (cardDesign.qrSize ?? QR_SIZE_DEFAULT) !== QR_SIZE_DEFAULT
                      ? 'border-primary/40 bg-primaryContainer/50'
                      : 'border-slate-200 bg-slate-50/70'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-white text-primary shadow-sm ring-1 ring-slate-200">
                        <QrCode className="h-4 w-4" />
                      </div>
                      <div>
                        <label
                          htmlFor="qrSizeRange"
                          className="block text-xs font-bold text-slate-800"
                        >
                          Ukuran QR Code
                        </label>
                        <p className="text-[10px] text-slate-500">
                          Default: {QR_SIZE_DEFAULT}px (rentang {QR_SIZE_MIN}px &ndash;{' '}
                          {QR_SIZE_MAX}px)
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <div className="flex items-center rounded-lg border border-slate-200 bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            updateQrSize((cardDesign.qrSize ?? QR_SIZE_DEFAULT) - QR_SIZE_STEP)
                          }
                          disabled={(cardDesign.qrSize ?? QR_SIZE_DEFAULT) <= QR_SIZE_MIN}
                          aria-label="Perkecil ukuran QR Code"
                          className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                        >
                          <Minus className="h-3 w-3" />
                        </button>
                        <input
                          type="text"
                          inputMode="numeric"
                          value={
                            qrSizeDraft !== null
                              ? qrSizeDraft
                              : String(cardDesign.qrSize ?? QR_SIZE_DEFAULT)
                          }
                          onFocus={(e) => {
                            setQrSizeDraft(String(cardDesign.qrSize ?? QR_SIZE_DEFAULT));
                            e.target.select();
                          }}
                          onChange={(e) => handleQrSizeInputChange(e.target.value)}
                          onBlur={commitQrSizeDraft}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              e.currentTarget.blur();
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              e.stopPropagation();
                              cancelBlurRef.current = true;
                              setQrSizeDraft(null);
                              e.currentTarget.blur();
                            }
                          }}
                          aria-label="Ukuran QR Code dalam piksel"
                          className="h-7 w-12 border-x border-slate-200 bg-transparent text-center text-xs font-bold text-slate-800 outline-none focus:bg-primaryContainer/60"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            updateQrSize((cardDesign.qrSize ?? QR_SIZE_DEFAULT) + QR_SIZE_STEP)
                          }
                          disabled={(cardDesign.qrSize ?? QR_SIZE_DEFAULT) >= QR_SIZE_MAX}
                          aria-label="Perbesar ukuran QR Code"
                          className="flex h-7 w-7 items-center justify-center text-slate-600 hover:bg-slate-100 disabled:opacity-35"
                        >
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="text-[11px] font-bold text-slate-400">px</span>
                    </div>
                  </div>

                  <div className="mt-2.5 flex items-center gap-2.5">
                    <span className="text-[10px] font-bold text-slate-400">{QR_SIZE_MIN}px</span>
                    <input
                      id="qrSizeRange"
                      type="range"
                      min={QR_SIZE_MIN}
                      max={QR_SIZE_MAX}
                      step={1}
                      value={cardDesign.qrSize ?? QR_SIZE_DEFAULT}
                      onChange={(e) => updateQrSize(parseInt(e.target.value, 10))}
                      className="h-2 flex-1 cursor-pointer accent-primary"
                    />
                    <span className="text-[10px] font-bold text-slate-400">{QR_SIZE_MAX}px</span>
                  </div>
                </div>

                {renderElementControls(backElements, 'belakang')}
              </div>
            )}
          </div>

          {/* Kolom Kanan: Live Preview 1 Kartu 1:1 (Data Dummy) */}
          <aside
            aria-label="Pratinjau 1 kartu dengan data dummy"
            className="flex flex-col items-center self-start rounded-2xl border border-slate-200 bg-slate-50/80 p-3 lg:sticky lg:top-0"
          >
            <div className="mb-2.5 flex w-full items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-slate-700">Pratinjau Kartu</span>
              <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button
                  type="button"
                  aria-pressed={previewSide === 'depan'}
                  onClick={() => setPreviewSide('depan')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                    previewSide === 'depan'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Depan
                </button>
                <button
                  type="button"
                  aria-pressed={previewSide === 'belakang'}
                  onClick={() => setPreviewSide('belakang')}
                  className={`rounded-md px-2 py-0.5 text-[10px] font-bold transition ${
                    previewSide === 'belakang'
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Belakang
                </button>
              </div>
            </div>

            <div className="flex w-full items-center justify-center overflow-x-auto py-1">
              {renderCard(previewStudent, previewSide === 'belakang', {
                rotated: false,
                applyMirror: false,
              })}
            </div>

            <p className="mt-2.5 text-center text-[10px] text-slate-500">
              Data dummy ({previewStudent.kelas}) &bull;{' '}
              {cardOptions.orientation === 'portrait' ? '56mm × 87.6mm' : '87.6mm × 56mm'}
            </p>
            {cardOptions.mirrorPVC && (
              <p className="mt-1 rounded-md bg-orange-50 px-2 py-0.5 text-center text-[10px] font-semibold text-orange-700">
                Mirror PVC aktif pada lembar cetak
              </p>
            )}
          </aside>
        </div>
      </ModalDialog>

      {/* Popup 2: Validasi Batas Ukuran Font / QR */}
      <ModalDialog
        open={Boolean(rangeAlert)}
        onClose={() => setRangeAlert(null)}
        title={rangeAlert?.title || 'Ukuran Di Luar Batas'}
        maxWidth="max-w-sm"
        footer={
          <div className="flex w-full justify-center">
            <button
              type="button"
              autoFocus
              onClick={() => setRangeAlert(null)}
              className="min-w-28 rounded-xl bg-primary px-6 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-900"
            >
              OK
            </button>
          </div>
        }
      >
        {rangeAlert && (
          <div className="flex flex-col items-center space-y-3 py-1 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-600">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <p className="text-xs leading-relaxed text-slate-600">
              Ukuran untuk <strong className="text-slate-900">{rangeAlert.label}</strong> yang Anda
              masukkan (
              <strong className="text-red-600">
                {rangeAlert.entered}
                {rangeAlert.unit}
              </strong>
              ) berada di luar batas yang diizinkan agar layout kartu tetap proporsional.
            </p>
            <div className="grid w-full grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Ukuran Minimal
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-slate-900">
                  {rangeAlert.min}
                  {rangeAlert.unit}
                </p>
              </div>
              <div className="border-l border-slate-200">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                  Ukuran Maksimal
                </p>
                <p className="mt-0.5 text-sm font-extrabold text-slate-900">
                  {rangeAlert.max}
                  {rangeAlert.unit}
                </p>
              </div>
            </div>
            <p className="text-[11px] text-slate-500">
              Silakan masukkan angka antara{' '}
              <strong>
                {rangeAlert.min}
                {rangeAlert.unit}
              </strong>{' '}
              sampai{' '}
              <strong>
                {rangeAlert.max}
                {rangeAlert.unit}
              </strong>
              .
            </p>
          </div>
        )}
      </ModalDialog>

      {/* Popup 3: Pilih Siswa Lintas Kelas (Ceklis) */}
      <ModalDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        title="Pilih Siswa untuk Dicetak"
        subtitle="Centang siswa yang ingin dicetak kartunya (mendukung pilihan lintas kelas)."
        maxWidth="max-w-xl"
        footer={
          <>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={applyPickerSelection}
              disabled={draftIds.size === 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-blue-900 disabled:opacity-50"
            >
              <CheckSquare className="h-3.5 w-3.5" />
              <span>Terapkan ({draftIds.size} Siswa)</span>
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <select
              aria-label="Filter kelas pada popup pilih siswa"
              value={pickerKelas}
              onChange={(e) => setPickerKelas(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700 outline-none focus:border-primary focus:bg-white"
            >
              <option value="SEMUA">Semua Kelas ({allSiswa.length})</option>
              {kelasList.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={pickerSearch}
                onChange={(e) => setPickerSearch(e.target.value)}
                placeholder="Cari nama, NIPD, NISN, atau kelas..."
                className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs outline-none focus:border-primary focus:bg-white"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
            <span className="text-xs font-bold text-slate-700">
              Terpilih: <strong className="text-primary">{draftIds.size}</strong> siswa
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={selectAllVisibleInPicker}
                className="rounded-lg border border-primary/30 bg-primaryContainer px-2.5 py-1 text-[11px] font-bold text-primary hover:bg-indigo-100"
              >
                Ceklis Semua ({pickerFilteredList.length})
              </button>
              <button
                type="button"
                onClick={deselectVisibleInPicker}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
              >
                Hapus Tampil
              </button>
              {draftIds.size > 0 && (
                <button
                  type="button"
                  onClick={() => setDraftIds(new Set())}
                  className="rounded-lg border border-red-200 bg-white px-2.5 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50"
                >
                  Kosongkan Semua
                </button>
              )}
            </div>
          </div>

          <div className="max-h-[44vh] space-y-1.5 overflow-y-auto pr-1">
            {pickerFilteredList.map((s) => {
              const checked = draftIds.has(s.id);
              return (
                <label
                  key={s.id}
                  className={`flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-2.5 transition ${
                    checked
                      ? 'border-primary/40 bg-primaryContainer/60'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDraftStudent(s.id)}
                    className="h-4 w-4 shrink-0 rounded border-slate-300 accent-primary"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-bold text-slate-900">{s.nama}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {s.kelas} &bull; NIPD: {s.nipd || '-'} &bull; NISN: {s.nisn || '-'}
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-bold text-slate-600">
                    {s.kelas}
                  </span>
                </label>
              );
            })}
            {pickerFilteredList.length === 0 && (
              <p className="py-8 text-center text-xs text-slate-400">
                Tidak ada siswa yang cocok dengan filter pencarian.
              </p>
            )}
          </div>
        </div>
      </ModalDialog>

      <style>{`
        @media print {
          @page { size: A4 portrait; margin: 0; }
          body * { visibility: hidden; }
          body { background: white !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .no-print, .no-print * { display: none !important; }
          #printSheets, #printSheets * { visibility: visible; }
          #printSheets {
            position: absolute !important;
            left: 0 !important;
            top: 0 !important;
            right: 0 !important;
            display: block !important;
            margin: 0 auto !important;
            padding: 0 !important;
            width: 100% !important;
          }
          .print-rotate-90 {
            transform: rotate(90deg) !important;
          }
          .print-rotate-minus-90 {
            transform: rotate(-90deg) !important;
          }
          .a4-sheet {
            page-break-after: always !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            box-shadow: none !important;
            margin: 0 auto !important;
            padding-top: 4.5mm !important;
            border: none !important;
            background: white !important;
          }
        }
      `}</style>
    </div>
  );
}
