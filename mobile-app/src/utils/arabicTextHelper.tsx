import { Platform, TextStyle } from 'react-native';

export const ARABIC_FONT_SCALE = 1.5;
export const ARABIC_FONT_REGULAR = 'Amiri-Regular';
export const ARABIC_FONT_BOLD = 'Amiri-Bold';
export const DEFAULT_LATIN_FONT_SIZE = 14;

/**
 * Rentang Unicode Aksara Arab:
 * - Arabic (U+0600-06FF)
 * - Arabic Supplement (U+0750-077F)
 * - Arabic Extended-B & A (U+0870-08FF)
 * - Arabic Presentation Forms-A (U+FB50-FDFF)
 * - Arabic Presentation Forms-B (U+FE70-FEFF)
 */
export const ARABIC_CHAR_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;

const ARABIC_CHAR_GLOBAL_REGEX =
  /[\u0600-\u06FF\u0750-\u077F\u0870-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;

const LATIN_CHAR_GLOBAL_REGEX = /[A-Za-z]/g;

const ARABIC_SEGMENT_SOURCE =
  '([\\u0600-\\u06FF\\u0750-\\u077F\\u0870-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF]+(?:[\\s\\u200C\\u200D.,;:!?()\\[\\]{}"\'«»\\-–—/0-9]*[\\u0600-\\u06FF\\u0750-\\u077F\\u0870-\\u08FF\\uFB50-\\uFDFF\\uFE70-\\uFEFF]+)*)';

export interface ArabicTextSegment {
  text: string;
  isArabic: boolean;
}

export function hasArabicText(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0 && ARABIC_CHAR_REGEX.test(value);
}

/**
 * True jika string didominasi Aksara Arab (untuk TextInput yang hanya memiliki 1 ukuran font).
 */
export function isPredominantlyArabicText(value: unknown): boolean {
  if (typeof value !== 'string' || !hasArabicText(value)) return false;
  const arabicMatches = value.match(ARABIC_CHAR_GLOBAL_REGEX);
  const latinMatches = value.match(LATIN_CHAR_GLOBAL_REGEX);
  const arabicCount = arabicMatches ? arabicMatches.length : 0;
  const latinCount = latinMatches ? latinMatches.length : 0;
  return arabicCount > 0 && arabicCount >= latinCount;
}

/**
 * Memecah string campuran Latin + Arab menjadi segmen terpisah sambil menjaga
 * urutan kata dan harakat pada rentang Aksara Arab tetap utuh.
 */
export function splitArabicSegments(text: string): ArabicTextSegment[] {
  if (!text) return [];
  if (!hasArabicText(text)) {
    return [{ text, isArabic: false }];
  }

  const regex = new RegExp(ARABIC_SEGMENT_SOURCE, 'g');
  const segments: ArabicTextSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: text.slice(lastIndex, match.index),
        isArabic: false,
      });
    }
    segments.push({
      text: match[0],
      isArabic: true,
    });
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < text.length) {
    segments.push({
      text: text.slice(lastIndex),
      isArabic: false,
    });
  }

  return segments.length > 0 ? segments : [{ text, isArabic: false }];
}

export function isBoldWeight(weight?: TextStyle['fontWeight']): boolean {
  if (typeof weight === 'number') return weight >= 600;
  if (!weight) return false;
  const normalized = String(weight).toLowerCase();
  return (
    normalized === 'bold' ||
    normalized === '600' ||
    normalized === '700' ||
    normalized === '800' ||
    normalized === '900' ||
    normalized === 'semibold' ||
    normalized === 'heavy' ||
    normalized === 'black'
  );
}

export function computeArabicScaledFontSize(baseFontSize: number): number {
  const safeBase =
    typeof baseFontSize === 'number' && Number.isFinite(baseFontSize) && baseFontSize > 0
      ? baseFontSize
      : DEFAULT_LATIN_FONT_SIZE;
  return Math.round(safeBase * ARABIC_FONT_SCALE * 10) / 10;
}

export function computeArabicLineHeight(
  scaledFontSize: number,
  existingLineHeight?: number
): number {
  const minLineHeight = Math.ceil(scaledFontSize * 1.6);
  if (typeof existingLineHeight === 'number' && Number.isFinite(existingLineHeight)) {
    return Math.max(existingLineHeight, minLineHeight);
  }
  return minLineHeight;
}

export function buildArabicRunStyle(
  baseFontSize: number,
  bold: boolean,
  existingLineHeight?: number
): TextStyle {
  const scaledSize = computeArabicScaledFontSize(baseFontSize);
  return {
    fontFamily: bold ? ARABIC_FONT_BOLD : ARABIC_FONT_REGULAR,
    fontSize: scaledSize,
    lineHeight: computeArabicLineHeight(scaledSize, existingLineHeight),
    // Pada Android, menggabungkan fontFamily TTF kustom (Amiri-Bold) dengan fontWeight '700'/'bold'
    // bisa memicu fallback ke font sistem; set 'normal' agar glyph Amiri-Bold asli selalu dipakai.
    ...(Platform.OS === 'android' ? { fontWeight: 'normal' } : {}),
  };
}
