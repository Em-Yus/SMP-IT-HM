import React, { useState, useRef, useEffect } from 'react';
import { ShieldCheck, Delete, CornerDownLeft, ChevronDown, ChevronUp, Languages } from 'lucide-react';

const LETTER_ROWS = [
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm'],
];

const NUMBER_ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['-', '/', ':', ';', '(', ')', '&', '@', '"'],
  ['.', ',', '?', '!', "'", '+', '=', '%'],
];

const SYMBOL_ROWS = [
  ['[', ']', '{', '}', '#', '*', '_', '\\', '|', '~'],
  ['<', '>', '^', '$', '€', '£', '°', '×', '÷'],
  ['.', ',', '?', '!', "'", '-', '_', '/'],
];

// Tata letak Arab standar HP (seluruh 28 huruf Hijaiyah + ة ى ء langsung di layer utama)
const ARABIC_LETTER_ROWS = [
  ['ض', 'ص', 'ث', 'ق', 'ف', 'غ', 'ع', 'ه', 'خ', 'ح', 'ج'],
  ['ش', 'س', 'ي', 'ب', 'ل', 'ا', 'ت', 'ن', 'م', 'ك', 'ط'],
  ['د', 'ذ', 'ر', 'ز', 'و', 'ة', 'ى', 'ظ', 'ء'],
];

// Layer Shift Arab: Angka Arab-Hindi, varian Hamzah/Alif, Lam-Alif, & tanda baca Arab
const ARABIC_SHIFT_ROWS = [
  ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'],
  ['أ', 'إ', 'آ', 'ٱ', 'ؤ', 'ئ', 'لا', 'لأ', 'لإ', 'لآ'],
  ['ـ', '،', '؛', '؟', '«', '»', '(', ')'],
];

const ARABIC_NUMBER_ROWS = [
  ['١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩', '٠'],
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['،', '؛', '؟', '!', ':', '-', '(', ')'],
];

// Baris Harakat / Syakal cepat (1 ketuk langsung menempel ke huruf sebelumnya)
const ARABIC_HARAKAT = [
  { value: '\u064E', display: '\u0640\u064E', label: 'Fathah' },
  { value: '\u0650', display: '\u0640\u0650', label: 'Kasrah' },
  { value: '\u064F', display: '\u0640\u064F', label: 'Dammah' },
  { value: '\u0652', display: '\u0640\u0652', label: 'Sukun' },
  { value: '\u0651', display: '\u0640\u0651', label: 'Tasydid' },
  { value: '\u064B', display: '\u0640\u064B', label: 'Fathatain' },
  { value: '\u064D', display: '\u0640\u064D', label: 'Kasratain' },
  { value: '\u064C', display: '\u0640\u064C', label: 'Dammatain' },
  { value: '\u0670', display: '\u0640\u0670', label: 'Alif Kecil (Mad)' },
];

const GRID_COLS_CLASS = {
  7: 'grid-cols-7',
  8: 'grid-cols-8',
  9: 'grid-cols-9',
  10: 'grid-cols-10',
  11: 'grid-cols-11',
};

/**
 * Keyboard Aman Bawaan Aplikasi (Web-App)
 * - Mendukung mode Latin (QWERTY) & Bahasa Arab lengkap dengan Harakat/Syakal + varian Hamzah.
 * - Mencegah munculnya keyboard sistem HP (Gboard / Samsung Translate / SwiftKey) saat `inputMode="none"`.
 * - Setiap tombol memakai `type="button"` dan `onPointerDown` preventDefault agar kursor input tetap terjaga.
 */
export default function CbtSecureKeyboard({
  onKeyAction,
  multiline = false,
  expanded = true,
  onToggleExpand,
  docked = false,
  defaultLanguage = 'latin',
  onLanguageChange,
}) {
  const [language, setLanguage] = useState(defaultLanguage === 'arabic' ? 'arabic' : 'latin');
  const [mode, setMode] = useState('letters'); // 'letters' | 'numbers' | 'symbols'
  const [shiftState, setShiftState] = useState('off'); // 'off' | 'once' | 'caps'
  const lastShiftTapRef = useRef(0);
  const backspaceTimerRef = useRef(null);

  useEffect(() => {
    const targetLang = defaultLanguage === 'arabic' ? 'arabic' : 'latin';
    setLanguage(targetLang);
    setMode('letters');
    setShiftState('off');
  }, [defaultLanguage]);

  useEffect(() => {
    if (typeof onLanguageChange === 'function') {
      onLanguageChange(language);
    }
  }, [language, onLanguageChange]);

  useEffect(() => {
    return () => {
      if (backspaceTimerRef.current) {
        clearInterval(backspaceTimerRef.current);
        clearTimeout(backspaceTimerRef.current);
        backspaceTimerRef.current = null;
      }
    };
  }, []);

  const isArabic = language === 'arabic';
  const isUpper = shiftState === 'once' || shiftState === 'caps';

  const keepFocus = (e) => {
    e.preventDefault();
  };

  const toggleLanguage = () => {
    setLanguage((prev) => (prev === 'arabic' ? 'latin' : 'arabic'));
    setMode('letters');
    setShiftState('off');
  };

  const handleShiftClick = () => {
    const now = Date.now();
    if (shiftState === 'caps') {
      setShiftState('off');
    } else if (shiftState === 'once' && now - lastShiftTapRef.current < 360) {
      setShiftState('caps');
    } else if (shiftState === 'once') {
      setShiftState('off');
    } else {
      setShiftState('once');
    }
    lastShiftTapRef.current = now;
  };

  const emitChar = (rawChar, options = {}) => {
    const out = !isArabic && mode === 'letters' && isUpper ? rawChar.toUpperCase() : rawChar;
    onKeyAction({ type: 'char', value: out });
    if (!options.keepShift && mode === 'letters' && shiftState === 'once') {
      setShiftState('off');
    }
  };

  const stopBackspaceHold = () => {
    if (backspaceTimerRef.current) {
      clearInterval(backspaceTimerRef.current);
      clearTimeout(backspaceTimerRef.current);
      backspaceTimerRef.current = null;
    }
  };

  const startBackspaceHold = (e) => {
    e.preventDefault();
    onKeyAction({ type: 'backspace' });
    stopBackspaceHold();
    backspaceTimerRef.current = setTimeout(() => {
      backspaceTimerRef.current = setInterval(() => {
        onKeyAction({ type: 'backspace' });
      }, 85);
    }, 320);
  };

  const activeRows = isArabic
    ? mode === 'letters'
      ? isUpper
        ? ARABIC_SHIFT_ROWS
        : ARABIC_LETTER_ROWS
      : mode === 'numbers'
      ? ARABIC_NUMBER_ROWS
      : SYMBOL_ROWS
    : mode === 'letters'
    ? LETTER_ROWS
    : mode === 'numbers'
    ? NUMBER_ROWS
    : SYMBOL_ROWS;

  const row1ColsClass = GRID_COLS_CLASS[activeRows[0].length] || 'grid-cols-10';
  const row2ColsClass = GRID_COLS_CLASS[activeRows[1].length] || 'grid-cols-9';
  const row3ColsClass = GRID_COLS_CLASS[activeRows[2].length] || 'grid-cols-8';

  return (
    <div
      translate="no"
      className={`notranslate select-none w-full bg-slate-200/95 ${
        docked
          ? 'border-t border-indigo-200 shadow-[0_-4px_12px_rgba(15,23,42,0.08)]'
          : 'rounded-2xl border border-indigo-200 shadow-sm overflow-hidden mt-3'
      }`}
      role="region"
      aria-label="Keyboard Aman Aplikasi Anti-Terjemahan"
    >
      {/* Header Status Keyboard Aman + Switcher Bahasa Cepat */}
      <div className="bg-indigo-50 border-b border-indigo-200">
        <div
          className={`flex items-center justify-between gap-1.5 sm:gap-2 px-2.5 sm:px-3 py-1.5 sm:py-2 ${
            docked ? 'max-w-4xl mx-auto' : ''
          }`}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <ShieldCheck size={14} className="text-primary shrink-0" aria-hidden="true" />
            <span className="text-[11px] font-extrabold text-primary truncate">
              {isArabic ? 'Keyboard Aman • Arab + Harakat' : 'Keyboard Aman • Anti-Terjemahan'}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={toggleLanguage}
              aria-pressed={isArabic}
              aria-label={isArabic ? 'Ganti ke Keyboard Latin (ABC)' : 'Ganti ke Keyboard Bahasa Arab'}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10.5px] sm:text-[11px] font-extrabold transition cursor-pointer ${
                isArabic
                  ? 'bg-primary text-white border-primary hover:bg-blue-900'
                  : 'bg-white text-primary border-indigo-200 hover:bg-indigo-100/70'
              }`}
            >
              <Languages size={12} aria-hidden="true" />
              <span>{isArabic ? 'ABC' : 'عربي'}</span>
            </button>

            {typeof onToggleExpand === 'function' && (
              <button
                type="button"
                onPointerDown={keepFocus}
                onClick={onToggleExpand}
                aria-expanded={expanded}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-indigo-200 text-[10.5px] sm:text-[11px] font-bold text-primary hover:bg-indigo-100/60 transition cursor-pointer shrink-0"
              >
                {expanded ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronUp size={13} aria-hidden="true" />}
                <span>{expanded ? 'Sembunyikan' : 'Buka Keyboard'}</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {expanded && (
        <div className={`p-1.5 sm:p-2.5 space-y-1.5 ${docked ? 'max-w-4xl mx-auto' : ''}`}>
          {/* Baris Harakat / Syakal Cepat (Hanya tampil saat mode Bahasa Arab aktif) */}
          {isArabic && (
            <div
              className="grid grid-cols-9 gap-1 sm:gap-1.5"
              role="group"
              aria-label="Baris Harakat Arab"
            >
              {ARABIC_HARAKAT.map((h) => (
                <button
                  key={h.label}
                  type="button"
                  onPointerDown={keepFocus}
                  onClick={() => emitChar(h.value, { keepShift: true })}
                  title={h.label}
                  aria-label={`Harakat ${h.label}`}
                  className="min-w-0 min-h-[38px] sm:min-h-[44px] rounded-lg sm:rounded-xl bg-indigo-50 hover:bg-indigo-100 active:bg-indigo-200 border border-indigo-200 shadow-2xs text-base sm:text-lg font-bold text-primary flex items-center justify-center leading-normal transition cursor-pointer"
                >
                  {h.display}
                </button>
              ))}
            </div>
          )}

          {/* Baris 1 */}
          <div className={`grid ${row1ColsClass} gap-1 sm:gap-1.5`}>
            {activeRows[0].map((k) => {
              const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
              return (
                <button
                  key={k}
                  type="button"
                  onPointerDown={keepFocus}
                  onClick={() => emitChar(k)}
                  className={`min-w-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 shadow-2xs font-bold text-slate-900 flex items-center justify-center transition cursor-pointer ${
                    isArabic ? 'text-sm sm:text-base leading-normal' : 'text-sm sm:text-base'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Baris 2 */}
          <div
            className={`grid ${row2ColsClass} gap-1 sm:gap-1.5 ${
              activeRows[1].length <= 9 ? 'px-2 sm:px-5' : ''
            }`}
          >
            {activeRows[1].map((k) => {
              const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
              return (
                <button
                  key={k}
                  type="button"
                  onPointerDown={keepFocus}
                  onClick={() => emitChar(k)}
                  className={`min-w-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 shadow-2xs font-bold text-slate-900 flex items-center justify-center transition cursor-pointer ${
                    isArabic ? 'text-sm sm:text-base leading-normal' : 'text-sm sm:text-base'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>

          {/* Baris 3: Shift / Varian Arab / Simbol + Karakter + Backspace */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            {mode === 'letters' ? (
              <button
                type="button"
                onPointerDown={keepFocus}
                onClick={handleShiftClick}
                aria-pressed={isUpper}
                aria-label={isArabic ? 'Varian Hamzah, Lam-Alif, dan Angka Arab' : 'Shift atau Caps Lock'}
                title={
                  isArabic
                    ? 'Varian Hamzah (أ إ آ ؤ ئ لا) & Angka Arab (ketuk 2x untuk kunci)'
                    : 'Shift (ketuk 2x untuk Caps Lock)'
                }
                className={`w-10 sm:w-14 shrink-0 min-h-[44px] sm:min-h-[46px] px-1 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
                  shiftState === 'caps'
                    ? 'bg-primary text-white border-primary'
                    : shiftState === 'once'
                    ? 'bg-indigo-100 text-primary border-indigo-400'
                    : 'bg-slate-300 hover:bg-slate-300/80 text-slate-800 border-slate-400'
                }`}
              >
                {isArabic
                  ? shiftState === 'caps'
                    ? 'أإ●'
                    : 'أإ'
                  : shiftState === 'caps'
                  ? 'CAPS'
                  : '⇧'}
              </button>
            ) : (
              <button
                type="button"
                onPointerDown={keepFocus}
                onClick={() => setMode(mode === 'numbers' ? 'symbols' : 'numbers')}
                className="w-10 sm:w-14 shrink-0 min-h-[44px] sm:min-h-[46px] px-1 rounded-lg sm:rounded-xl bg-slate-300 hover:bg-slate-300/80 border border-slate-400 text-[11px] sm:text-xs font-extrabold text-slate-800 flex items-center justify-center transition cursor-pointer"
              >
                {mode === 'numbers' ? '#+=' : isArabic ? '١٢٣' : '123'}
              </button>
            )}

            <div className={`flex-1 min-w-0 grid gap-1 sm:gap-1.5 ${row3ColsClass}`}>
              {activeRows[2].map((k) => {
                const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
                return (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={keepFocus}
                    onClick={() => emitChar(k)}
                    className={`min-w-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 shadow-2xs font-bold text-slate-900 flex items-center justify-center transition cursor-pointer ${
                      isArabic ? 'text-sm sm:text-base leading-normal' : 'text-sm sm:text-base'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onPointerDown={startBackspaceHold}
              onPointerUp={stopBackspaceHold}
              onPointerLeave={stopBackspaceHold}
              onPointerCancel={stopBackspaceHold}
              aria-label="Hapus karakter"
              className="w-10 sm:w-14 shrink-0 min-h-[44px] sm:min-h-[46px] px-1 rounded-lg sm:rounded-xl bg-rose-100 hover:bg-rose-200 active:bg-rose-300 border border-rose-300 text-rose-700 flex items-center justify-center transition cursor-pointer"
            >
              <Delete size={16} aria-hidden="true" />
            </button>
          </div>

          {/* Baris 4: Mode Angka/Huruf, Ganti Bahasa (عربي/ABC), Spasi, Koma, Titik, Enter/Selesai */}
          <div className="flex items-center gap-1 sm:gap-1.5">
            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => {
                setMode(mode === 'letters' ? 'numbers' : 'letters');
                setShiftState('off');
              }}
              className="w-11 sm:w-14 shrink-0 min-h-[44px] sm:min-h-[46px] px-1 rounded-lg sm:rounded-xl bg-slate-300 hover:bg-slate-300/80 border border-slate-400 text-[11px] sm:text-xs font-extrabold text-slate-800 flex items-center justify-center transition cursor-pointer"
            >
              {mode === 'letters' ? (isArabic ? '١٢٣' : '123') : isArabic ? 'أبج' : 'ABC'}
            </button>

            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={toggleLanguage}
              aria-pressed={isArabic}
              aria-label={isArabic ? 'Beralih ke huruf Latin' : 'Beralih ke huruf Arab'}
              className={`w-11 sm:w-16 shrink-0 min-h-[44px] sm:min-h-[46px] px-1 rounded-lg sm:rounded-xl border text-[11px] sm:text-xs font-extrabold flex items-center justify-center transition cursor-pointer ${
                isArabic
                  ? 'bg-primary text-white border-primary hover:bg-blue-900'
                  : 'bg-indigo-100 text-primary border-indigo-300 hover:bg-indigo-200/80'
              }`}
            >
              {isArabic ? 'ABC' : 'عربي'}
            </button>

            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => onKeyAction({ type: 'space' })}
              className="flex-1 min-w-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 text-xs font-bold text-slate-600 flex items-center justify-center transition cursor-pointer"
            >
              {isArabic ? 'مسافة' : 'Spasi'}
            </button>

            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => emitChar(isArabic ? '،' : ',')}
              aria-label={isArabic ? 'Koma Arab' : 'Koma'}
              className="w-8 sm:w-11 shrink-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 text-base font-bold text-slate-900 flex items-center justify-center transition cursor-pointer"
            >
              {isArabic ? '،' : ','}
            </button>

            <button
              type="button"
              onPointerDown={keepFocus}
              onClick={() => emitChar('.')}
              aria-label="Titik"
              className="w-8 sm:w-11 shrink-0 min-h-[44px] sm:min-h-[46px] rounded-lg sm:rounded-xl bg-white hover:bg-slate-50 active:bg-indigo-100 border border-slate-300 text-base font-bold text-slate-900 flex items-center justify-center transition cursor-pointer"
            >
              .
            </button>

            {multiline ? (
              <button
                type="button"
                onPointerDown={keepFocus}
                onClick={() => onKeyAction({ type: 'enter' })}
                aria-label="Baris baru"
                className="w-12 sm:w-20 shrink-0 min-h-[44px] sm:min-h-[46px] px-2 rounded-lg sm:rounded-xl bg-primary hover:bg-blue-900 text-white font-bold text-xs flex items-center justify-center gap-1 transition cursor-pointer"
              >
                <CornerDownLeft size={15} aria-hidden="true" />
                <span className="hidden sm:inline">Enter</span>
              </button>
            ) : (
              <button
                type="button"
                onPointerDown={keepFocus}
                onClick={onToggleExpand}
                className="w-14 sm:w-20 shrink-0 min-h-[44px] sm:min-h-[46px] px-2 rounded-lg sm:rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] sm:text-xs flex items-center justify-center transition cursor-pointer"
              >
                Selesai
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
