/**
 * Helper terpusat untuk pengaturan desain & tipografi Cetak Kartu Pelajar SMP IT HM
 * (sinkron antara Web-App dan Mobile-App).
 */

export const CARD_DESIGN_STORAGE_KEY = 'smpithm_card_design_v1';
export const DEFAULT_PRIMARY_COLOR = '#1E257F';
export const FONT_SIZE_MIN = 4;
export const FONT_SIZE_MAX = 18;
export const FONT_SIZE_STEP = 0.5;
export const QR_SIZE_MIN = 70;
export const QR_SIZE_MAX = 165;
export const QR_SIZE_DEFAULT = 125;
export const QR_SIZE_STEP = 5;

export interface ColorPreset {
  name: string;
  hex: string;
}

export interface CardElementMeta {
  key: string;
  side: 'depan' | 'belakang';
  label: string;
  defaultSize: number;
  defaultBold: boolean;
  defaultItalic: boolean;
  boldWeight: number;
}

export interface CardElementStyleConfig {
  size: number;
  bold: boolean;
  italic: boolean;
}

export interface CardDesignConfig {
  classColors: Record<string, string>;
  elements: Record<string, CardElementStyleConfig>;
  qrSize: number;
}

export const COLOR_PRESETS: ColorPreset[] = [
  { name: 'Biru Navy SMP IT HM (Default)', hex: '#1E257F' },
  { name: 'Hijau Aksen SMP IT HM', hex: '#65A30D' },
  { name: 'Hijau Zamrud', hex: '#047857' },
  { name: 'Merah Marun', hex: '#B91C1C' },
  { name: 'Biru Royal', hex: '#1D4ED8' },
  { name: 'Ungu Royal', hex: '#6D28D9' },
  { name: 'Oranye Bata', hex: '#C2410C' },
  { name: 'Teal Tosca', hex: '#0F766E' },
  { name: 'Biru Laut', hex: '#0369A1' },
  { name: 'Abu Slate', hex: '#334155' },
];

export const CARD_ELEMENTS: CardElementMeta[] = [
  // Sisi Depan (11 elemen)
  {
    key: 'front_school_name',
    side: 'depan',
    label: 'Nama Sekolah',
    defaultSize: 7.5,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 800,
  },
  {
    key: 'front_school_address',
    side: 'depan',
    label: 'Alamat Sekolah',
    defaultSize: 5,
    defaultBold: false,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_student_name',
    side: 'depan',
    label: 'Nama Siswa',
    defaultSize: 9.5,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 800,
  },
  {
    key: 'front_student_subtitle',
    side: 'depan',
    label: 'Subjudul "PESERTA DIDIK" (Portrait)',
    defaultSize: 6,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_label',
    side: 'depan',
    label: 'Label Biodata (NIPD/NISN/Kelas/TTL/Alamat)',
    defaultSize: 6,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_nipd',
    side: 'depan',
    label: 'Isi NIPD',
    defaultSize: 6,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_nisn',
    side: 'depan',
    label: 'Isi NISN',
    defaultSize: 6,
    defaultBold: false,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_kelas',
    side: 'depan',
    label: 'Isi Kelas',
    defaultSize: 6,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_ttl',
    side: 'depan',
    label: 'Isi Tempat & Tgl Lahir',
    defaultSize: 6,
    defaultBold: false,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_bio_alamat',
    side: 'depan',
    label: 'Isi Alamat',
    defaultSize: 5.5,
    defaultBold: false,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'front_signature',
    side: 'depan',
    label: 'Tanda Tangan Kepala Sekolah',
    defaultSize: 5.5,
    defaultBold: false,
    defaultItalic: true,
    boldWeight: 700,
  },
  // Sisi Belakang (3 elemen teks + kontrol ukuran QR Code)
  {
    key: 'back_title',
    side: 'belakang',
    label: 'Judul "Ketentuan Kartu"',
    defaultSize: 8,
    defaultBold: true,
    defaultItalic: false,
    boldWeight: 800,
  },
  {
    key: 'back_rules',
    side: 'belakang',
    label: 'Daftar Ketentuan Kartu',
    defaultSize: 6,
    defaultBold: false,
    defaultItalic: false,
    boldWeight: 700,
  },
  {
    key: 'back_footer',
    side: 'belakang',
    label: 'Catatan Masa Berlaku',
    defaultSize: 5.5,
    defaultBold: false,
    defaultItalic: true,
    boldWeight: 700,
  },
];

export const CARD_ELEMENT_META: Record<string, CardElementMeta> = Object.fromEntries(
  CARD_ELEMENTS.map((el) => [el.key, el])
);

export const createDefaultElements = (): Record<string, CardElementStyleConfig> =>
  Object.fromEntries(
    CARD_ELEMENTS.map((el) => [
      el.key,
      { size: el.defaultSize, bold: el.defaultBold, italic: el.defaultItalic },
    ])
  );

export const clampFontSize = (value: any): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return 6;
  const rounded = Math.round(num * 10) / 10;
  return Math.min(FONT_SIZE_MAX, Math.max(FONT_SIZE_MIN, rounded));
};

export const clampQrSize = (value: any): number => {
  const num = Number(value);
  if (!Number.isFinite(num)) return QR_SIZE_DEFAULT;
  return Math.min(QR_SIZE_MAX, Math.max(QR_SIZE_MIN, Math.round(num)));
};

export const isValidHex = (value: any): boolean =>
  typeof value === 'string' && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());

export const normalizeHex = (value: any): string => {
  if (!isValidHex(value)) return DEFAULT_PRIMARY_COLOR;
  const trimmed = String(value).trim().toUpperCase();
  if (trimmed.length === 4) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`;
  }
  return trimmed;
};

export const hexToRgb = (hex: string): { r: number; g: number; b: number } => {
  const norm = normalizeHex(hex);
  return {
    r: parseInt(norm.slice(1, 3), 16),
    g: parseInt(norm.slice(3, 5), 16),
    b: parseInt(norm.slice(5, 7), 16),
  };
};

export const rgbToHex = ({ r, g, b }: { r: number; g: number; b: number }): string =>
  `#${[r, g, b]
    .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase()}`;

export const mixHex = (hexA: string, hexB: string, weightA = 0.5): string => {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  const w = Math.max(0, Math.min(1, weightA));
  return rgbToHex({
    r: a.r * w + b.r * (1 - w),
    g: a.g * w + b.g * (1 - w),
    b: a.b * w + b.b * (1 - w),
  });
};

export const getRelativeLuminance = (hex: string): number => {
  const { r, g, b } = hexToRgb(hex);
  const toLinear = (channel: number) => {
    const s = channel / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
};

export const getContrastRatio = (hexA: string, hexB: string): number => {
  const l1 = getRelativeLuminance(hexA);
  const l2 = getRelativeLuminance(hexB);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
};

export const ensureContrastOnLight = (hex: string, bgHex = '#FFFFFF', minRatio = 4.5): string => {
  const base = normalizeHex(hex);
  if (getContrastRatio(base, bgHex) >= minRatio) return base;
  const rgb = hexToRgb(base);
  const target = hexToRgb('#0F172A');
  for (let step = 1; step <= 20; step += 1) {
    const t = step / 20;
    const candidate = rgbToHex({
      r: rgb.r + (target.r - rgb.r) * t,
      g: rgb.g + (target.g - rgb.g) * t,
      b: rgb.b + (target.b - rgb.b) * t,
    });
    if (getContrastRatio(candidate, bgHex) >= minRatio) return candidate;
  }
  return '#0F172A';
};

export const getCardPalette = (rawHex: any) => {
  const primary = normalizeHex(rawHex);
  const useLightText = getContrastRatio('#FFFFFF', primary) >= getContrastRatio('#0F172A', primary);
  return {
    primary,
    useLightText,
    headerText: useLightText ? '#FFFFFF' : '#0F172A',
    accentBar: primary,
    softBg: mixHex(primary, '#FFFFFF', 0.08),
    softBorder: mixHex(primary, '#FFFFFF', 0.3),
    dividerBorder: mixHex(primary, '#FFFFFF', 0.45),
    qrBorder: mixHex(primary, '#FFFFFF', 0.35),
    titleOnLight: ensureContrastOnLight(primary, '#FFFFFF', 4.5),
  };
};

export const createDefaultCardDesign = (): CardDesignConfig => ({
  classColors: {},
  elements: createDefaultElements(),
  qrSize: QR_SIZE_DEFAULT,
});

export const hasSavedDesignData = (raw: any): boolean =>
  Boolean(
    raw &&
      typeof raw === 'object' &&
      (Object.keys(raw.classColors || {}).length > 0 ||
        Object.keys(raw.elements || {}).length > 0 ||
        raw.qrSize !== undefined)
  );

export const parseCardDesign = (parsed: any): CardDesignConfig => {
  const defaults = createDefaultCardDesign();
  if (!parsed || typeof parsed !== 'object') return defaults;

  const classColors: Record<string, string> = {};
  if (parsed.classColors && typeof parsed.classColors === 'object') {
    Object.entries(parsed.classColors).forEach(([kelas, hex]) => {
      if (kelas && isValidHex(hex)) {
        classColors[kelas] = normalizeHex(hex);
      }
    });
  }

  const elements = createDefaultElements();
  if (parsed.elements && typeof parsed.elements === 'object') {
    CARD_ELEMENTS.forEach((meta) => {
      const saved = parsed.elements[meta.key];
      if (saved && typeof saved === 'object') {
        elements[meta.key] = {
          size: clampFontSize(saved.size ?? meta.defaultSize),
          bold: typeof saved.bold === 'boolean' ? saved.bold : meta.defaultBold,
          italic: typeof saved.italic === 'boolean' ? saved.italic : meta.defaultItalic,
        };
      }
    });
  }

  return {
    classColors,
    elements,
    qrSize: clampQrSize(parsed.qrSize ?? QR_SIZE_DEFAULT),
  };
};

export const getKelasSortRank = (namaKelas = ''): number => {
  const upper = String(namaKelas || '').trim().toUpperCase();
  if (/^(VIII|8)\b/.test(upper)) return 8;
  if (/^(VII|7)\b/.test(upper)) return 7;
  if (/^(IX|9)\b/.test(upper)) return 9;
  return 99;
};

export const sortKelasList = (kelasArray: any[] = []): string[] => {
  const unique = [
    ...new Set((kelasArray || []).map((k) => String(k || '').trim()).filter(Boolean)),
  ];
  return unique.sort((a, b) => {
    const rankDiff = getKelasSortRank(a) - getKelasSortRank(b);
    if (rankDiff !== 0) return rankDiff;
    return a.localeCompare(b, 'id', { numeric: true });
  });
};

export const formatTanggalLahirId = (dateStr: any): string => {
  if (!dateStr) return '-';
  const clean = String(dateStr).slice(0, 10);
  const months = [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ];
  const d = /^\d{4}-\d{2}-\d{2}$/.test(clean) ? new Date(`${clean}T00:00:00`) : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return String(dateStr);
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}`;
};
