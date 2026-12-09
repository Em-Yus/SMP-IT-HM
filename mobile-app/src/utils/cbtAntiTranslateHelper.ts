/**
 * Helper terpusat Anti-Terjemahan & Keyboard Aman CBT (Mobile-App & Web-App 100% sinkron).
 * - Mendeteksi suntikan teks mendadak (fitur Translate keyboard / tempel clipboard / AI rewrite).
 * - Mengelola pengetikan berbasis posisi kursor untuk Keyboard Aman bawaan aplikasi.
 */

export interface TextBurstEvaluation {
  blocked: boolean;
  reason: string;
  insertedLen: number;
  replacedLen: number;
}

export interface TextSelectionRange {
  start: number;
  end: number;
}

export type SecureKeyAction =
  | { type: 'char'; value: string }
  | { type: 'space' }
  | { type: 'enter' }
  | { type: 'backspace' };

export function evaluateTextInputBurst(
  prevText: string = '',
  nextText: string = ''
): TextBurstEvaluation {
  const prev = String(prevText ?? '');
  const next = String(nextText ?? '');

  if (next === prev || next.length === 0) {
    return { blocked: false, reason: '', insertedLen: 0, replacedLen: 0 };
  }

  let prefixLen = 0;
  const minLen = Math.min(prev.length, next.length);
  while (prefixLen < minLen && prev[prefixLen] === next[prefixLen]) {
    prefixLen++;
  }

  let suffixLen = 0;
  while (
    suffixLen < minLen - prefixLen &&
    prev[prev.length - 1 - suffixLen] === next[next.length - 1 - suffixLen]
  ) {
    suffixLen++;
  }

  const replacedSlice = prev.slice(prefixLen, prev.length - suffixLen);
  const insertedSlice = next.slice(prefixLen, next.length - suffixLen);

  const replacedLen = replacedSlice.length;
  const insertedLen = insertedSlice.length;

  // Penghapusan karakter selalu diizinkan
  if (insertedLen === 0) {
    return { blocked: false, reason: '', insertedLen: 0, replacedLen };
  }

  // Perubahan kapitalisasi semata diizinkan
  if (replacedLen > 0 && replacedSlice.toLowerCase() === insertedSlice.toLowerCase()) {
    return { blocked: false, reason: '', insertedLen, replacedLen };
  }

  // Kasus 1: Suntikan banyak karakter sekaligus (Gboard/Samsung Translate atau tempel clipboard)
  if (insertedLen >= 5) {
    return {
      blocked: true,
      reason: `Terdeteksi sisipan teks mendadak (${insertedLen} karakter sekaligus) dari fitur terjemahan keyboard atau clipboard.`,
      insertedLen,
      replacedLen,
    };
  }

  // Kasus 2: Penggantian kata/kalimat otomatis (hasil terjemahan atau asisten tulis keyboard)
  if (replacedLen >= 4 && insertedLen >= 4) {
    return {
      blocked: true,
      reason: `Terdeteksi penggantian teks otomatis (${replacedLen} → ${insertedLen} karakter) dari fitur terjemahan atau auto-koreksi keyboard.`,
      insertedLen,
      replacedLen,
    };
  }

  // Kasus 3: Sisipan multi-kata (mengandung spasi) dalam satu ketukan input
  if (insertedLen >= 4 && /\s/.test(insertedSlice)) {
    return {
      blocked: true,
      reason: 'Terdeteksi sisipan multi-kata sekaligus dari fitur terjemahan atau clipboard keyboard.',
      insertedLen,
      replacedLen,
    };
  }

  return { blocked: false, reason: '', insertedLen, replacedLen };
}

/**
 * Menerapkan tombol Keyboard Aman aplikasi ke teks berdasarkan rentang seleksi/kursor aktif.
 */
export function applySecureKeyAction(
  currentText: string = '',
  selection: TextSelectionRange | null = null,
  action: SecureKeyAction = { type: 'char', value: '' },
  multiline: boolean = false
): { nextText: string; nextSelection: TextSelectionRange } {
  const val = String(currentText ?? '');
  const start =
    selection && typeof selection.start === 'number'
      ? Math.max(0, Math.min(val.length, selection.start))
      : val.length;
  const end =
    selection && typeof selection.end === 'number'
      ? Math.max(start, Math.min(val.length, selection.end))
      : start;

  if (action.type === 'char') {
    const ch = String(action.value ?? '');
    if (!ch) return { nextText: val, nextSelection: { start, end } };
    const nextText = val.slice(0, start) + ch + val.slice(end);
    const nextPos = start + ch.length;
    return { nextText, nextSelection: { start: nextPos, end: nextPos } };
  }

  if (action.type === 'space') {
    const nextText = val.slice(0, start) + ' ' + val.slice(end);
    const nextPos = start + 1;
    return { nextText, nextSelection: { start: nextPos, end: nextPos } };
  }

  if (action.type === 'enter') {
    if (!multiline) {
      return { nextText: val, nextSelection: { start, end } };
    }
    const nextText = val.slice(0, start) + '\n' + val.slice(end);
    const nextPos = start + 1;
    return { nextText, nextSelection: { start: nextPos, end: nextPos } };
  }

  if (action.type === 'backspace') {
    if (end > start) {
      const nextText = val.slice(0, start) + val.slice(end);
      return { nextText, nextSelection: { start, end: start } };
    }
    if (start === 0) {
      return { nextText: val, nextSelection: { start: 0, end: 0 } };
    }
    const nextText = val.slice(0, start - 1) + val.slice(start);
    const nextPos = start - 1;
    return { nextText, nextSelection: { start: nextPos, end: nextPos } };
  }

  return { nextText: val, nextSelection: { start, end } };
}
