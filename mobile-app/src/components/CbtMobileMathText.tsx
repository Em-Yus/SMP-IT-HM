import React from 'react';
import { View, Text, StyleSheet, TextStyle, ViewStyle, StyleProp } from 'react-native';
import {
  DEFAULT_LATIN_FONT_SIZE,
  buildArabicRunStyle,
  computeArabicLineHeight,
  computeArabicScaledFontSize,
  hasArabicText,
  isBoldWeight,
  splitArabicSegments,
} from '../utils/arabicTextHelper';
import {
  ArabicTypographyContext,
  isGlobalArabicTypographyInstalled,
} from '../utils/installGlobalArabicTypography';

interface CbtMobileMathTextProps {
  text?: string;
  style?: StyleProp<TextStyle>;
  containerStyle?: StyleProp<ViewStyle>;
  inline?: boolean;
}

// Map common superscripts and subscripts
const SUPERSCRIPTS: Record<string, string> = {
  '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴',
  '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹',
  '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾',
  'a': 'ᵃ', 'b': 'ᵇ', 'c': 'ᶜ', 'd': 'ᵈ', 'e': 'ᵉ',
  'f': 'ᶠ', 'g': 'ᵍ', 'h': 'ʰ', 'i': 'ⁱ', 'j': 'ʲ',
  'k': 'ᵏ', 'l': 'ˡ', 'm': 'ᵐ', 'n': 'ⁿ', 'o': 'ᵒ',
  'p': 'ᵖ', 'r': 'ʳ', 's': 'ˢ', 't': 'ᵗ', 'u': 'ᵘ',
  'v': 'ᵛ', 'w': 'ʷ', 'x': 'ˣ', 'y': 'ʸ', 'z': 'ᶻ',
  '°': '°',
};

const SUBSCRIPTS: Record<string, string> = {
  '0': '₀', '1': '₁', '2': '₂', '3': '₃', '4': '₄',
  '5': '₅', '6': '₆', '7': '₇', '8': '₈', '9': '₉',
  '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎',
  'a': 'ₐ', 'e': 'ₑ', 'h': 'ₕ', 'i': 'ᵢ', 'j': 'ⱼ',
  'k': 'ₖ', 'l': 'ₗ', 'm': 'ₘ', 'n': 'ₙ', 'o': 'ₒ',
  'p': 'ₚ', 'r': 'ᵣ', 's': 'ₛ', 't': 'ₜ', 'u': 'ᵤ',
  'v': 'ᵥ', 'x': 'ₓ',
};

const toSuperscript = (str: string): string => {
  return str
    .split('')
    .map((c) => SUPERSCRIPTS[c] || c)
    .join('');
};

const toSubscript = (str: string): string => {
  return str
    .split('')
    .map((c) => SUBSCRIPTS[c] || c)
    .join('');
};

// Convert basic LaTeX into clean readable Unicode math
export const formatLatexToUnicode = (latex: string): string => {
  if (!latex) return '';

  let res = latex.trim();

  // Normalize delimiters if included
  if (res.startsWith('$$') && res.endsWith('$$')) {
    res = res.slice(2, -2).trim();
  } else if (res.startsWith('$') && res.endsWith('$')) {
    res = res.slice(1, -1).trim();
  } else if (res.startsWith('\\[') && res.endsWith('\\]')) {
    res = res.slice(2, -2).trim();
  } else if (res.startsWith('\\(') && res.endsWith('\\)')) {
    res = res.slice(2, -2).trim();
  }

  // Replace \text{...}, \mathrm{...}, \mathbf{...} first so inner text is clean
  res = res.replace(/\\(?:text|mathrm|mathbf)\{([^{}]*)\}/g, '$1');

  // Overline / bar & overparen (e.g. \bar{x} -> x̄, \overparen{AB} -> ⌒AB)
  res = res.replace(/\\bar\{([^{}]+)\}/g, '$1\u0304');
  res = res.replace(/\\overline\{([^{}]+)\}/g, '$1\u0304');
  res = res.replace(/\\overparen\{([^{}]+)\}/g, '⌒$1');

  // Degree symbol inside superscript: ^{\circ} or ^\circ -> °
  res = res.replace(/\^\{\\circ\}/g, '°');
  res = res.replace(/\^\\circ/g, '°');

  // Common math symbols & operators (run before superscripts/fractions so inner symbols are resolved)
  const symbols: [RegExp, string][] = [
    [/\\times/g, '×'],
    [/\\div/g, '÷'],
    [/\\pm/g, '±'],
    [/\\mp/g, '∓'],
    [/\\cdot/g, '·'],
    [/\\le/g, '≤'],
    [/\\leq/g, '≤'],
    [/\\ge/g, '≥'],
    [/\\geq/g, '≥'],
    [/\\ne/g, '≠'],
    [/\\neq/g, '≠'],
    [/\\approx/g, '≈'],
    [/\\equiv/g, '≡'],
    [/\\cong/g, '≅'],
    [/\\sim/g, '∼'],
    [/\\in/g, '∈'],
    [/\\notin/g, '∉'],
    [/\\subset/g, '⊂'],
    [/\\subseteq/g, '⊆'],
    [/\\cup/g, '∪'],
    [/\\cap/g, '∩'],
    [/\\emptyset/g, '∅'],
    [/\\infty/g, '∞'],
    [/\\sum/g, '∑'],
    [/\\prod/g, '∏'],
    [/\\pi/g, 'π'],
    [/\\theta/g, 'θ'],
    [/\\alpha/g, 'α'],
    [/\\beta/g, 'β'],
    [/\\gamma/g, 'γ'],
    [/\\Delta/g, 'Δ'],
    [/\\delta/g, 'δ'],
    [/\\lambda/g, 'λ'],
    [/\\mu/g, 'μ'],
    [/\\sigma/g, 'σ'],
    [/\\omega/g, 'ω'],
    [/\\angle/g, '∠'],
    [/\\triangle/g, '△'],
    [/\\circ/g, '°'],
    [/\\degree/g, '°'],
    [/\\perp/g, '⊥'],
    [/\\parallel/g, '∥'],
    [/\\to/g, '→'],
    [/\\rightarrow/g, '→'],
    [/\\Rightarrow/g, '⇒'],
    [/\\leftarrow/g, '←'],
    [/\\Leftarrow/g, '⇐'],
    [/\\iff/g, '⇔'],
    [/\\therefore/g, '∴'],
    [/\\because/g, '∵'],
    [/\\%/g, '%'],
    [/\\quad/g, '  '],
    [/\\qquad/g, '    '],
    [/\\,/g, ' '],
    [/\\left\(/g, '('],
    [/\\right\)/g, ')'],
    [/\\left\[/g, '['],
    [/\\right\]/g, ']'],
    [/\\left\\\{/g, '{'],
    [/\\right\\\}/g, '}'],
  ];

  for (const [regex, rep] of symbols) {
    res = res.replace(regex, rep);
  }

  // Superscripts x^{2} or x^2 (run before \sqrt and \frac so inner x^2 becomes x² without braces)
  res = res.replace(/\^\{([^{}]+)\}/g, (_, exp) => toSuperscript(exp));
  res = res.replace(/\^([0-9a-zA-Z+-])/g, (_, c) => SUPERSCRIPTS[c] || `^${c}`);

  // Subscripts x_{1} or x_1
  res = res.replace(/_\{([^{}]+)\}/g, (_, sub) => toSubscript(sub));
  res = res.replace(/_([0-9a-zA-Z+-])/g, (_, c) => SUBSCRIPTS[c] || `_${c}`);

  // Mixed & regular fractions (apply twice to handle nested fractions)
  for (let i = 0; i < 2; i++) {
    res = res.replace(/([0-9]+)\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, '$1 ($2/$3)');
    res = res.replace(/\\d?frac\{([^{}]+)\}\{([^{}]+)\}/g, (_, num, den) => {
      const cleanNum = num.trim();
      const cleanDen = den.trim();
      if (cleanNum.length === 1 && cleanDen.length === 1) {
        return `${cleanNum}/${cleanDen}`;
      }
      return `(${cleanNum}/${cleanDen})`;
    });
  }

  // Square roots \sqrt[n]{x} or \sqrt{x} (apply twice for nested expressions)
  for (let i = 0; i < 2; i++) {
    res = res.replace(/\\sqrt\[([^{}\]]+)\]\{([^{}]+)\}/g, (_, rootIdx, rad) => {
      return `${toSuperscript(rootIdx.trim())}√(${rad.trim()})`;
    });
    res = res.replace(/\\sqrt\{([^{}]+)\}/g, (_, rad) => {
      const cleanRad = rad.trim();
      return cleanRad.length <= 2 ? `√${cleanRad}` : `√(${cleanRad})`;
    });
  }

  // Remove any remaining stray backslashes before plain letters
  res = res.replace(/\\([a-zA-Z]+)/g, '$1');

  return res;
};

/**
 * Memecah string teks biasa dan ekspresi matematika ($...$, $$...$$, \[...\], \(...\))
 * Identik dengan parseMathText pada Web-App CbtMathRenderer.jsx
 */
function parseMobileMathSegments(content?: string): Array<{ type: 'text' | 'math'; value: string; isBlock?: boolean }> {
  if (!content) return [];
  const text = String(content);

  const hasMathHint =
    text.includes('$') ||
    text.includes('\\') ||
    /\^[0-9a-zA-Z{]/.test(text) ||
    /_[0-9a-zA-Z{]/.test(text);

  if (!hasMathHint) {
    return [{ type: 'text', value: text }];
  }

  const mathRegex = /(\$\$[\s\S]*?\$\$|\$[^$\n]+?\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\))/g;
  const segments: Array<{ type: 'text' | 'math'; value: string; isBlock?: boolean }> = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = mathRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      segments.push({
        type: 'text',
        value: text.slice(lastIndex, match.index),
      });
    }

    const raw = match[0];
    const isBlock = (raw.startsWith('$$') && raw.endsWith('$$')) || (raw.startsWith('\\[') && raw.endsWith('\\]'));

    segments.push({
      type: 'math',
      value: formatLatexToUnicode(raw),
      isBlock,
    });

    lastIndex = match.index + raw.length;
  }

  if (lastIndex < text.length) {
    const remaining = text.slice(lastIndex);
    if (
      segments.length === 0 &&
      (remaining.startsWith('\\') || remaining.includes('\\frac') || remaining.includes('\\sqrt') || /\^[0-9a-zA-Z{]/.test(remaining))
    ) {
      segments.push({
        type: 'math',
        value: formatLatexToUnicode(remaining),
        isBlock: false,
      });
    } else {
      segments.push({
        type: 'text',
        value: remaining,
      });
    }
  }

  if (segments.length === 0) {
    segments.push({ type: 'text', value: text });
  }

  return segments;
}

export const CbtMobileMathText: React.FC<CbtMobileMathTextProps> = ({
  text = '',
  style,
  containerStyle,
  inline = false,
}) => {
  if (!text) return null;

  const segments = parseMobileMathSegments(text);

  // Fallback eksplisit bila interceptor global belum aktif (mis. pada bundler ESM ketat)
  const renderPlainSegment = (rawText: string, keyPrefix: string) => {
    if (isGlobalArabicTypographyInstalled() || !hasArabicText(rawText)) {
      return rawText;
    }
    const flatStyle = StyleSheet.flatten([styles.baseText, style]) as TextStyle | undefined;
    const baseSize =
      typeof flatStyle?.fontSize === 'number' && flatStyle.fontSize > 0
        ? flatStyle.fontSize
        : DEFAULT_LATIN_FONT_SIZE;
    const bold = isBoldWeight(flatStyle?.fontWeight);
    const arabicStyle = buildArabicRunStyle(baseSize, bold, flatStyle?.lineHeight);

    return (
      <ArabicTypographyContext.Provider
        value={{ fontSize: baseSize, isBold: bold, inArabicSpan: true }}
      >
        {splitArabicSegments(rawText).map((part, idx) =>
          part.isArabic ? (
            <Text key={`${keyPrefix}-ar-${idx}`} style={arabicStyle}>
              {part.text}
            </Text>
          ) : (
            <React.Fragment key={`${keyPrefix}-lt-${idx}`}>{part.text}</React.Fragment>
          )
        )}
      </ArabicTypographyContext.Provider>
    );
  };

  const hasArabicInText = hasArabicText(text);
  const flatOuter = hasArabicInText
    ? (StyleSheet.flatten([styles.baseText, style]) as TextStyle | undefined)
    : undefined;
  const arabicOuterLineHeightStyle: TextStyle | undefined =
    hasArabicInText && flatOuter
      ? {
          lineHeight: computeArabicLineHeight(
            computeArabicScaledFontSize(flatOuter.fontSize || DEFAULT_LATIN_FONT_SIZE),
            flatOuter.lineHeight
          ),
        }
      : undefined;

  if (segments.length === 1 && segments[0].type === 'text') {
    return (
      <Text style={[style, arabicOuterLineHeightStyle]}>
        {renderPlainSegment(segments[0].value, 'single')}
      </Text>
    );
  }

  return (
    <View style={[inline ? styles.inlineContainer : styles.blockContainer, containerStyle]}>
      <Text style={[styles.baseText, style, arabicOuterLineHeightStyle]}>
        {segments.map((seg, index) => {
          if (!seg.value) return null;

          if (seg.type === 'math') {
            if (seg.isBlock && !inline) {
              return (
                <Text key={index} style={styles.blockMathText}>
                  {'\n  '}{seg.value}{'  \n'}
                </Text>
              );
            }
            return (
              <Text key={index} style={styles.inlineMathText}>
                {' '}{seg.value}{' '}
              </Text>
            );
          }

          return <Text key={index}>{renderPlainSegment(seg.value, `seg-${index}`)}</Text>;
        })}
      </Text>
    </View>
  );
};

export default CbtMobileMathText;

const styles = StyleSheet.create({
  inlineContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
  },
  blockContainer: {
    width: '100%',
  },
  baseText: {
    fontSize: 14,
    color: '#1e293b',
    lineHeight: 22,
  },
  inlineMathText: {
    fontFamily: 'monospace',
    fontWeight: '700',
    color: '#1e1b4b',
    backgroundColor: '#eef2ff',
  },
  blockMathText: {
    fontFamily: 'monospace',
    fontWeight: '800',
    fontSize: 15,
    color: '#1e3a8a',
    textAlign: 'center',
  },
});
