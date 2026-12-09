import React from 'react';
import { StyleSheet, TextStyle } from 'react-native';
import {
  DEFAULT_LATIN_FONT_SIZE,
  buildArabicRunStyle,
  computeArabicLineHeight,
  computeArabicScaledFontSize,
  hasArabicText,
  isBoldWeight,
  isPredominantlyArabicText,
  splitArabicSegments,
} from './arabicTextHelper';

interface ArabicTypographyContextValue {
  fontSize: number;
  isBold: boolean;
  inArabicSpan: boolean;
}

export const ArabicTypographyContext = React.createContext<ArabicTypographyContextValue>({
  fontSize: DEFAULT_LATIN_FONT_SIZE,
  isBold: false,
  inArabicSpan: false,
});

let isGlobalInstalled = false;

export function isGlobalArabicTypographyInstalled(): boolean {
  return isGlobalInstalled;
}

function hasDirectArabicString(children: React.ReactNode): boolean {
  if (typeof children === 'string') return hasArabicText(children);
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      if (hasDirectArabicString(children[i])) return true;
    }
  }
  return false;
}

function containsArabicDeep(children: React.ReactNode, depth = 0): boolean {
  if (depth > 4 || children == null || typeof children === 'boolean' || typeof children === 'number') {
    return false;
  }
  if (typeof children === 'string') return hasArabicText(children);
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      if (containsArabicDeep(children[i], depth + 1)) return true;
    }
    return false;
  }
  if (React.isValidElement(children)) {
    const props = children.props as { children?: React.ReactNode } | null;
    if (props && props.children !== undefined) {
      return containsArabicDeep(props.children, depth + 1);
    }
  }
  return false;
}

function hasNestedReactElements(children: React.ReactNode): boolean {
  if (children == null || typeof children === 'string' || typeof children === 'number' || typeof children === 'boolean') {
    return false;
  }
  if (Array.isArray(children)) {
    for (let i = 0; i < children.length; i++) {
      if (hasNestedReactElements(children[i])) return true;
    }
    return false;
  }
  return React.isValidElement(children);
}

/**
 * Mengaktifkan aturan tipografi Aksara Arab SIAKAD secara global untuk seluruh Mobile-App:
 * - Setiap segmen Aksara Arab di dalam <Text> (termasuk kalimat campuran Latin + Arab)
 *   otomatis dirender dengan font Amiri berukuran 1.5x lebih besar dari font Latin di sekitarnya.
 * - Pada <TextInput>, jika teks didominasi Aksara Arab, otomatis menggunakan Amiri 1.5x.
 */
export function installGlobalArabicTypography(): void {
  if (isGlobalInstalled) return;

  // WAJIB memakai require('react-native') langsung (bukan `import * as`),
  // karena Babel mengompilasi `import * as` menjadi salinan objek baru (_interopRequireWildcard),
  // sedangkan seluruh layar mengimpor `import { Text } from 'react-native'` yang membaca
  // properti live langsung dari objek `require('react-native')`.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const RN = require('react-native') as Record<string, any>;
  const OriginalText = RN.Text;
  const OriginalTextInput = RN.TextInput;

  if (!OriginalText) return;

  const transformDirectChildren = (
    node: React.ReactNode,
    arabicStyle: TextStyle,
    keyPrefix: string
  ): React.ReactNode => {
    if (typeof node === 'string') {
      if (!hasArabicText(node)) return node;
      const segments = splitArabicSegments(node);
      return segments.map((seg, idx) =>
        seg.isArabic ? (
          <OriginalText key={`${keyPrefix}-ar-${idx}`} style={arabicStyle}>
            {seg.text}
          </OriginalText>
        ) : (
          <React.Fragment key={`${keyPrefix}-lt-${idx}`}>{seg.text}</React.Fragment>
        )
      );
    }
    if (Array.isArray(node)) {
      return node.map((child, idx) =>
        transformDirectChildren(child, arabicStyle, `${keyPrefix}-${idx}`)
      );
    }
    return node;
  };

  const ArabicAwareText = (props: any) => {
    const { ref, style, children, ...restProps } = props;
    const ctx = React.useContext(ArabicTypographyContext);

    if (ctx.inArabicSpan) {
      return (
        <OriginalText ref={ref} style={style} {...restProps}>
          {children}
        </OriginalText>
      );
    }

    const directArabic = hasDirectArabicString(children);
    const hasElements = hasNestedReactElements(children);
    const deepArabic = directArabic || (hasElements && containsArabicDeep(children));

    if (!deepArabic && !hasElements) {
      return (
        <OriginalText ref={ref} style={style} {...restProps}>
          {children}
        </OriginalText>
      );
    }

    const flatStyle = style ? (StyleSheet.flatten(style) as TextStyle | undefined) : undefined;
    const effectiveFontSize =
      typeof flatStyle?.fontSize === 'number' && Number.isFinite(flatStyle.fontSize) && flatStyle.fontSize > 0
        ? flatStyle.fontSize
        : ctx.fontSize;
    const effectiveBold =
      flatStyle?.fontWeight !== undefined ? isBoldWeight(flatStyle.fontWeight) : ctx.isBold;

    let renderedChildren = children;
    let finalStyle = style;

    if (deepArabic) {
      const scaledSize = computeArabicScaledFontSize(effectiveFontSize);
      const safeLineHeight = computeArabicLineHeight(scaledSize, flatStyle?.lineHeight);

      if (
        typeof flatStyle?.lineHeight === 'number' &&
        flatStyle.lineHeight < safeLineHeight
      ) {
        finalStyle = [style, { lineHeight: safeLineHeight }];
      }

      if (directArabic) {
        const arabicRunStyle = buildArabicRunStyle(
          effectiveFontSize,
          effectiveBold,
          flatStyle?.lineHeight
        );
        renderedChildren = transformDirectChildren(children, arabicRunStyle, 'ar');
      }
    }

    if (hasElements) {
      return (
        <ArabicTypographyContext.Provider
          value={{
            fontSize: effectiveFontSize,
            isBold: effectiveBold,
            inArabicSpan: false,
          }}
        >
          <OriginalText ref={ref} style={finalStyle} {...restProps}>
            {renderedChildren}
          </OriginalText>
        </ArabicTypographyContext.Provider>
      );
    }

    return (
      <OriginalText ref={ref} style={finalStyle} {...restProps}>
        {renderedChildren}
      </OriginalText>
    );
  };
  ArabicAwareText.displayName = 'ArabicAwareText';

  const ArabicAwareTextInput = (props: any) => {
    const { ref, style, value, defaultValue, ...restProps } = props;
    const textVal =
      typeof value === 'string'
        ? value
        : typeof defaultValue === 'string'
        ? defaultValue
        : '';

    if (isPredominantlyArabicText(textVal)) {
      const flatStyle = style ? (StyleSheet.flatten(style) as TextStyle | undefined) : undefined;
      const baseSize =
        typeof flatStyle?.fontSize === 'number' && Number.isFinite(flatStyle.fontSize) && flatStyle.fontSize > 0
          ? flatStyle.fontSize
          : DEFAULT_LATIN_FONT_SIZE;
      const bold = isBoldWeight(flatStyle?.fontWeight);
      const arabicInputStyle = buildArabicRunStyle(baseSize, bold, flatStyle?.lineHeight);

      return (
        <OriginalTextInput
          ref={ref}
          style={[style, arabicInputStyle]}
          value={value}
          defaultValue={defaultValue}
          {...restProps}
        />
      );
    }

    return (
      <OriginalTextInput
        ref={ref}
        style={style}
        value={value}
        defaultValue={defaultValue}
        {...restProps}
      />
    );
  };
  ArabicAwareTextInput.displayName = 'ArabicAwareTextInput';

  try {
    Object.defineProperty(RN, 'Text', {
      configurable: true,
      enumerable: true,
      get: () => ArabicAwareText,
    });
    if (OriginalTextInput) {
      Object.defineProperty(RN, 'TextInput', {
        configurable: true,
        enumerable: true,
        get: () => ArabicAwareTextInput,
      });
    }
    isGlobalInstalled = true;
  } catch (err) {
    console.warn('Gagal memasang interceptor tipografi Aksara Arab global:', err);
  }
}

installGlobalArabicTypography();
