/**
 * Sanitasi kode SVG agar 100% aman dirender oleh react-native-svg di Android & iOS
 * tanpa memicu native crash (mis. MarkerView.java NumberFormatException / NullPointerException).
 */

const VALID_FONT_WEIGHTS = new Set([
  'normal',
  'bold',
  '100',
  '200',
  '300',
  '400',
  '500',
  '600',
  '700',
  '800',
  '900',
  'bolder',
  'lighter',
]);

const VALID_TEXT_ANCHORS = new Set(['start', 'middle', 'end']);
const VALID_LINECAPS = new Set(['butt', 'round', 'square']);
const VALID_LINEJOINS = new Set(['miter', 'round', 'bevel']);
const VALID_FILL_RULES = new Set(['evenodd', 'nonzero']);
const VALID_EDGE_MODES = new Set(['duplicate', 'wrap', 'none']);

export function sanitizeSvgXmlForMobile(rawXml: string): string {
  if (!rawXml) return '';
  let xml = String(rawXml).trim();

  // 1. Hapus tag berbahaya / tidak didukung react-native-svg
  xml = xml.replace(/<script[\s\S]*?<\/script>/gi, '');
  xml = xml.replace(/<foreignObject[\s\S]*?<\/foreignObject>/gi, '');

  // 2. KRITIS ANDROID (MarkerView.java:125):
  //    react-native-svg Android menjalankan:
  //      "auto".equals(mOrient) ? -1 : Double.parseDouble(mOrient)
  //    Sehingga orient="auto-start-reverse" melempar NumberFormatException (force close),
  //    dan <marker> tanpa atribut orient (null) melempar NullPointerException (force close).
  xml = xml.replace(/<marker\b([^>]*)>/gi, (fullMatch, attrs: string) => {
    let fixedAttrs = attrs || '';
    const orientRegex = /\borient\s*=\s*(['"])([^'"]*)\1/i;
    const m = fixedAttrs.match(orientRegex);
    if (m) {
      const val = m[2].trim();
      const isValidNumber = /^[+-]?\d+(?:\.\d+)?$/.test(val);
      if (val !== 'auto' && !isValidNumber) {
        fixedAttrs = fixedAttrs.replace(orientRegex, 'orient="auto"');
      }
    } else {
      fixedAttrs = `${fixedAttrs} orient="auto"`;
    }
    return `<marker${fixedAttrs}>`;
  });

  // 3. Normalisasi fill-rule / clip-rule agar tidak memicu JSApplicationIllegalArgumentException
  xml = xml.replace(/\b(fill-rule|clip-rule)\s*=\s*(['"])([^'"]*)\2/gi, (_, attr, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `${attr}="${VALID_FILL_RULES.has(clean) ? clean : 'nonzero'}"`;
  });

  // 4. Hapus textLength negatif (TSpanView.java melempar IllegalArgumentException)
  xml = xml.replace(/\btextLength\s*=\s*(['"])\s*-[^'"]*\1/gi, '');

  // 5. Normalisasi enum atribut tipografi & stroke yang ketat di Android
  xml = xml.replace(/\bfont-weight\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `font-weight="${VALID_FONT_WEIGHTS.has(clean) ? clean : 'normal'}"`;
  });

  xml = xml.replace(/\btext-anchor\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `text-anchor="${VALID_TEXT_ANCHORS.has(clean) ? clean : 'start'}"`;
  });

  xml = xml.replace(/\bstroke-linecap\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `stroke-linecap="${VALID_LINECAPS.has(clean) ? clean : 'butt'}"`;
  });

  xml = xml.replace(/\bstroke-linejoin\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `stroke-linejoin="${VALID_LINEJOINS.has(clean) ? clean : 'miter'}"`;
  });

  xml = xml.replace(/\bedgeMode\s*=\s*(['"])([^'"]*)\1/gi, (_, _q, val) => {
    const clean = String(val || '').trim().toLowerCase();
    return `edgeMode="${VALID_EDGE_MODES.has(clean) ? clean : 'duplicate'}"`;
  });

  // 6. Perbaiki typo umum AI pada <circle> / <ellipse>: y='...' padahal seharusnya cy='...'
  xml = xml.replace(/<(circle|ellipse)\b([^>]*)>/gi, (full, tag: string, attrs: string) => {
    if (!/\bcy\s*=/i.test(attrs) && /\by\s*=/i.test(attrs)) {
      const fixed = attrs.replace(/\by(\s*=)/i, 'cy$1');
      return `<${tag}${fixed}>`;
    }
    return full;
  });

  return xml;
}
