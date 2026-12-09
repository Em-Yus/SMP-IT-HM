import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
} from 'react-native';
import {
  ShieldCheck,
  Delete,
  CornerDownLeft,
  ChevronDown,
  ChevronUp,
  Languages,
} from 'lucide-react-native';
import type { SecureKeyAction } from '../utils/cbtAntiTranslateHelper';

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
const ARABIC_HARAKAT: Array<{ value: string; display: string; label: string }> = [
  { value: '\u064E', display: '\u0640\u064E', label: 'Fathah' },
  { value: '\u0650', display: '\u0640\u0650', label: 'Kasrah' },
  { value: '\u064F', display: '\u0640\u064F', label: 'Dammah' },
  { value: '\u0652', display: '\u0640\u0652', label: 'Sukun' },
  { value: '\u0651', display: '\u0640\u0651', label: 'Tasydid' },
  { value: '\u064B', display: '\u0640\u064B', label: 'Fathatain' },
  { value: '\u064D', display: '\u0640\u064D', label: 'Kasratain' },
  { value: '\u064C', display: '\u0640\u064C', label: 'Dammatain' },
  { value: '\u0670', display: '\u0640\u0670', label: 'Alif Kecil' },
];

export type SecureKeyboardLanguage = 'latin' | 'arabic';

interface CbtSecureKeyboardProps {
  onKeyAction: (action: SecureKeyAction) => void;
  multiline?: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  defaultLanguage?: SecureKeyboardLanguage;
  onLanguageChange?: (lang: SecureKeyboardLanguage) => void;
}

/**
 * Keyboard Aman Bawaan Aplikasi (Mobile-App / React Native)
 * - Mendukung mode Latin (QWERTY) & Bahasa Arab lengkap dengan Harakat/Syakal + varian Hamzah.
 * - Murni komponen View di dalam layar (BUKAN Native Modal -> 100% aman dari anti-cheat Android blur).
 * - Menggantikan keyboard sistem HP (Gboard / Samsung Keyboard / SwiftKey) sehingga fitur terjemahan
 *   bawaan keyboard, saran kata, dan clipboard history tidak pernah dapat diakses saat ujian.
 */
export default function CbtSecureKeyboard({
  onKeyAction,
  multiline = false,
  expanded,
  onToggleExpand,
  defaultLanguage = 'latin',
  onLanguageChange,
}: CbtSecureKeyboardProps) {
  const [language, setLanguage] = useState<SecureKeyboardLanguage>(
    defaultLanguage === 'arabic' ? 'arabic' : 'latin'
  );
  const [mode, setMode] = useState<'letters' | 'numbers' | 'symbols'>('letters');
  const [shiftState, setShiftState] = useState<'off' | 'once' | 'caps'>('off');
  const lastShiftTapRef = useRef<number>(0);
  const backspaceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const targetLang: SecureKeyboardLanguage = defaultLanguage === 'arabic' ? 'arabic' : 'latin';
    setLanguage(targetLang);
    setMode('letters');
    setShiftState('off');
  }, [defaultLanguage]);

  useEffect(() => {
    if (onLanguageChange) {
      onLanguageChange(language);
    }
  }, [language, onLanguageChange]);

  useEffect(() => {
    return () => {
      if (backspaceTimerRef.current) {
        clearInterval(backspaceTimerRef.current);
        backspaceTimerRef.current = null;
      }
    };
  }, []);

  const isArabic = language === 'arabic';
  const isUpper = shiftState === 'once' || shiftState === 'caps';

  const toggleLanguage = () => {
    setLanguage((prev) => (prev === 'arabic' ? 'latin' : 'arabic'));
    setMode('letters');
    setShiftState('off');
  };

  const handleShiftPress = () => {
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

  const emitChar = (rawChar: string, keepShift = false) => {
    const out = !isArabic && mode === 'letters' && isUpper ? rawChar.toUpperCase() : rawChar;
    onKeyAction({ type: 'char', value: out });
    if (!keepShift && mode === 'letters' && shiftState === 'once') {
      setShiftState('off');
    }
  };

  const startContinuousBackspace = () => {
    if (backspaceTimerRef.current) clearInterval(backspaceTimerRef.current);
    backspaceTimerRef.current = setInterval(() => {
      onKeyAction({ type: 'backspace' });
    }, 95);
  };

  const stopContinuousBackspace = () => {
    if (backspaceTimerRef.current) {
      clearInterval(backspaceTimerRef.current);
      backspaceTimerRef.current = null;
    }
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

  const isDenseRow = activeRows[0].length >= 11;

  return (
    <View style={styles.container}>
      {/* Header Status Keyboard Aman + Switcher Bahasa Cepat */}
      <View style={styles.headerBar}>
        <View style={styles.headerLeft}>
          <ShieldCheck size={14} color="#1E257F" />
          <Text style={styles.headerTitle} numberOfLines={1}>
            {isArabic ? 'Keyboard Aman • Arab + Harakat' : 'Keyboard Aman • Anti-Terjemahan'}
          </Text>
        </View>

        <View style={styles.headerActions}>
          <TouchableOpacity
            activeOpacity={0.75}
            onPress={toggleLanguage}
            style={[styles.langHeaderBtn, isArabic && styles.langHeaderBtnActive]}
          >
            <Languages size={12} color={isArabic ? '#ffffff' : '#1E257F'} />
            <Text style={[styles.langHeaderText, isArabic && styles.langHeaderTextActive]}>
              {isArabic ? 'ABC' : 'عربي'}
            </Text>
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.75}
            onPress={onToggleExpand}
            style={styles.toggleBtn}
          >
            {expanded ? (
              <ChevronDown size={13} color="#1E257F" />
            ) : (
              <ChevronUp size={13} color="#1E257F" />
            )}
            <Text style={styles.toggleBtnText}>
              {expanded ? 'Tutup' : 'Buka'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {expanded && (
        <View style={styles.keysBody}>
          {/* Baris Harakat / Syakal Cepat (Hanya muncul saat mode Arab aktif) */}
          {isArabic && (
            <View style={styles.harakatRow}>
              {ARABIC_HARAKAT.map((h) => (
                <TouchableOpacity
                  key={h.label}
                  activeOpacity={0.65}
                  accessibilityLabel={`Harakat ${h.label}`}
                  style={styles.harakatBtn}
                  onPress={() => emitChar(h.value, true)}
                >
                  <Text style={styles.harakatText}>{h.display}</Text>
                </TouchableOpacity>
              ))}
            </View>
          )}

          {/* Baris 1 */}
          <View style={[styles.keyRow, isDenseRow && styles.keyRowDense]}>
            {activeRows[0].map((k) => {
              const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
              return (
                <TouchableOpacity
                  key={k}
                  activeOpacity={0.65}
                  style={styles.keyBtn}
                  onPress={() => emitChar(k)}
                >
                  <Text style={isArabic ? styles.arabicKeyText : styles.keyText}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Baris 2 */}
          <View
            style={[
              styles.keyRow,
              activeRows[1].length >= 11
                ? styles.keyRowDense
                : activeRows[1].length <= 9
                ? { paddingHorizontal: 12 }
                : null,
            ]}
          >
            {activeRows[1].map((k) => {
              const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
              return (
                <TouchableOpacity
                  key={k}
                  activeOpacity={0.65}
                  style={styles.keyBtn}
                  onPress={() => emitChar(k)}
                >
                  <Text style={isArabic ? styles.arabicKeyText : styles.keyText}>{label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {/* Baris 3: Shift / Varian Arab / Simbol + Karakter + Backspace */}
          <View style={[styles.keyRow, isArabic && styles.keyRowDense]}>
            {mode === 'letters' ? (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={handleShiftPress}
                style={[
                  styles.fnKeyBtn,
                  isArabic && styles.fnKeyBtnCompact,
                  shiftState === 'caps' && styles.fnKeyBtnCaps,
                  shiftState === 'once' && styles.fnKeyBtnOnce,
                ]}
              >
                <Text
                  style={[
                    styles.fnKeyText,
                    isArabic && styles.arabicFnKeyText,
                    shiftState === 'caps' && { color: '#ffffff' },
                    shiftState === 'once' && { color: '#1E257F' },
                  ]}
                >
                  {isArabic
                    ? shiftState === 'caps'
                      ? 'أإ●'
                      : 'أإ'
                    : shiftState === 'caps'
                    ? 'CAPS'
                    : '⇧'}
                </Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                activeOpacity={0.7}
                onPress={() => setMode(mode === 'numbers' ? 'symbols' : 'numbers')}
                style={[styles.fnKeyBtn, isArabic && styles.fnKeyBtnCompact]}
              >
                <Text style={styles.fnKeyText}>
                  {mode === 'numbers' ? '#+=' : isArabic ? '١٢٣' : '123'}
                </Text>
              </TouchableOpacity>
            )}

            {activeRows[2].map((k) => {
              const label = !isArabic && mode === 'letters' && isUpper ? k.toUpperCase() : k;
              return (
                <TouchableOpacity
                  key={k}
                  activeOpacity={0.65}
                  style={styles.keyBtn}
                  onPress={() => emitChar(k)}
                >
                  <Text style={isArabic ? styles.arabicKeyText : styles.keyText}>{label}</Text>
                </TouchableOpacity>
              );
            })}

            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => onKeyAction({ type: 'backspace' })}
              onLongPress={startContinuousBackspace}
              onPressOut={stopContinuousBackspace}
              delayLongPress={260}
              style={[styles.backspaceBtn, isArabic && styles.backspaceBtnCompact]}
            >
              <Delete size={16} color="#be123c" />
            </TouchableOpacity>
          </View>

          {/* Baris 4: Mode Angka/Huruf, Ganti Bahasa (عربي/ABC), Spasi, Koma, Titik, Enter/Selesai */}
          <View style={styles.keyRow}>
            <TouchableOpacity
              activeOpacity={0.7}
              onPress={() => {
                setMode(mode === 'letters' ? 'numbers' : 'letters');
                setShiftState('off');
              }}
              style={styles.modeBtn}
            >
              <Text style={styles.fnKeyText}>
                {mode === 'letters' ? (isArabic ? '١٢٣' : '123') : isArabic ? 'أبج' : 'ABC'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.7}
              onPress={toggleLanguage}
              style={[styles.langBottomBtn, isArabic && styles.langBottomBtnActive]}
            >
              <Text style={[styles.langBottomText, isArabic && styles.langBottomTextActive]}>
                {isArabic ? 'ABC' : 'عربي'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.65}
              onPress={() => onKeyAction({ type: 'space' })}
              style={styles.spaceBtn}
            >
              <Text style={isArabic ? styles.arabicSpaceText : styles.spaceText}>
                {isArabic ? 'مسافة' : 'Spasi'}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.65}
              onPress={() => emitChar(isArabic ? '،' : ',')}
              style={styles.punctBtn}
            >
              <Text style={isArabic ? styles.arabicKeyText : styles.keyText}>
                {isArabic ? '،' : ','}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              activeOpacity={0.65}
              onPress={() => emitChar('.')}
              style={styles.punctBtn}
            >
              <Text style={styles.keyText}>.</Text>
            </TouchableOpacity>

            {multiline ? (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={() => onKeyAction({ type: 'enter' })}
                style={styles.enterBtn}
              >
                <CornerDownLeft size={15} color="#ffffff" />
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                activeOpacity={0.75}
                onPress={onToggleExpand}
                style={styles.doneBtn}
              >
                <Text style={styles.doneBtnText}>Selesai</Text>
              </TouchableOpacity>
            )}
          </View>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexShrink: 0,
    backgroundColor: '#e2e8f0',
    borderTopWidth: 1,
    borderTopColor: '#cbd5e1',
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: '#eef2ff',
    borderBottomWidth: 1,
    borderBottomColor: '#c7d2fe',
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  headerTitle: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1E257F',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  langHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  langHeaderBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  langHeaderText: {
    fontSize: 10.5,
    fontWeight: '800',
    color: '#1E257F',
  },
  langHeaderTextActive: {
    color: '#ffffff',
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#c7d2fe',
    borderRadius: 8,
    paddingHorizontal: 7,
    paddingVertical: 4,
  },
  toggleBtnText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#1E257F',
  },
  keysBody: {
    paddingHorizontal: 4,
    paddingVertical: 6,
    gap: 5,
  },
  harakatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  harakatBtn: {
    flex: 1,
    minHeight: 36,
    backgroundColor: '#eef2ff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#c7d2fe',
    alignItems: 'center',
    justifyContent: 'center',
  },
  harakatText: {
    fontSize: 13.5,
    fontWeight: '700',
    color: '#1E257F',
  },
  keyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  keyRowDense: {
    gap: 2.5,
  },
  keyBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 1,
  },
  keyText: {
    fontSize: 15,
    fontWeight: '700',
    color: '#0f172a',
  },
  arabicKeyText: {
    fontSize: 12.5,
    fontWeight: '700',
    color: '#0f172a',
  },
  fnKeyBtn: {
    minWidth: 42,
    minHeight: 42,
    paddingHorizontal: 6,
    backgroundColor: '#cbd5e1',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fnKeyBtnCompact: {
    minWidth: 36,
    paddingHorizontal: 4,
  },
  fnKeyBtnOnce: {
    backgroundColor: '#e0e7ff',
    borderColor: '#6366f1',
  },
  fnKeyBtnCaps: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  fnKeyText: {
    fontSize: 11.5,
    fontWeight: '800',
    color: '#1e293b',
  },
  arabicFnKeyText: {
    fontSize: 10,
  },
  backspaceBtn: {
    minWidth: 44,
    minHeight: 42,
    paddingHorizontal: 8,
    backgroundColor: '#ffe4e6',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#fda4af',
    alignItems: 'center',
    justifyContent: 'center',
  },
  backspaceBtnCompact: {
    minWidth: 36,
    paddingHorizontal: 5,
  },
  modeBtn: {
    minWidth: 42,
    minHeight: 42,
    paddingHorizontal: 6,
    backgroundColor: '#cbd5e1',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#94a3b8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBottomBtn: {
    minWidth: 46,
    minHeight: 42,
    paddingHorizontal: 6,
    backgroundColor: '#e0e7ff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#a5b4fc',
    alignItems: 'center',
    justifyContent: 'center',
  },
  langBottomBtnActive: {
    backgroundColor: '#1E257F',
    borderColor: '#1E257F',
  },
  langBottomText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#1E257F',
  },
  langBottomTextActive: {
    color: '#ffffff',
  },
  punctBtn: {
    width: 30,
    minHeight: 42,
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spaceBtn: {
    flex: 1,
    minHeight: 42,
    backgroundColor: '#ffffff',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#cbd5e1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  spaceText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#64748b',
  },
  arabicSpaceText: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#64748b',
  },
  enterBtn: {
    minWidth: 48,
    minHeight: 42,
    paddingHorizontal: 8,
    backgroundColor: '#1E257F',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtn: {
    minWidth: 54,
    minHeight: 42,
    paddingHorizontal: 8,
    backgroundColor: '#16a34a',
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  doneBtnText: {
    fontSize: 11,
    fontWeight: '800',
    color: '#ffffff',
  },
});
