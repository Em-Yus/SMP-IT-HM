import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  Image,
  TouchableOpacity,
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
} from 'react-native';
import { SvgXml } from 'react-native-svg';
import CryptoJS from 'crypto-js';
import { Maximize2, X, ZoomIn, ZoomOut, RotateCcw } from 'lucide-react-native';
import { sanitizeSvgXmlForMobile } from '../utils/cbtSvgSanitizer';

class SvgXmlErrorBoundary extends React.Component<
  { fallback?: React.ReactNode; children: React.ReactNode },
  { hasError: boolean }
> {
  constructor(props: { fallback?: React.ReactNode; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidUpdate(prevProps: { children: React.ReactNode }) {
    if (prevProps.children !== this.props.children && this.state.hasError) {
      this.setState({ hasError: false });
    }
  }
  render() {
    if (this.state.hasError) {
      return this.props.fallback ?? <Text style={{ fontSize: 12, color: '#64748b' }}>Diagram tidak dapat dimuat</Text>;
    }
    return this.props.children;
  }
}

function parseInlineSvg(uri: string): { xml: string; aspectRatio: number } | null {
  const trimmed = String(uri || '').trim();
  if (!trimmed.startsWith('data:image/svg+xml')) return null;

  let xml = '';
  try {
    if (trimmed.includes(';base64,')) {
      const b64 = trimmed.split(';base64,')[1] || '';
      const parsed = CryptoJS.enc.Base64.parse(b64);
      xml = CryptoJS.enc.Utf8.stringify(parsed);
    } else if (trimmed.includes(',')) {
      xml = decodeURIComponent(trimmed.substring(trimmed.indexOf(',') + 1));
    }
  } catch (_e) {
    xml = '';
  }

  xml = sanitizeSvgXmlForMobile(xml);
  if (!xml || !xml.includes('<svg')) return null;

  let aspectRatio = 16 / 10;
  const vbMatch = xml.match(/viewBox\s*=\s*["']([^"']+)["']/i);
  if (vbMatch) {
    const parts = vbMatch[1].trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts[2] > 0 && parts[3] > 0) {
      aspectRatio = parts[2] / parts[3];
    }
  } else {
    const wMatch = xml.match(/\bwidth\s*=\s*["'](\d+(?:\.\d+)?)/i);
    const hMatch = xml.match(/\bheight\s*=\s*["'](\d+(?:\.\d+)?)/i);
    if (wMatch && hMatch && Number(wMatch[1]) > 0 && Number(hMatch[1]) > 0) {
      aspectRatio = Number(wMatch[1]) / Number(hMatch[1]);
    }
  }

  return { xml, aspectRatio: Math.max(0.65, Math.min(3.5, aspectRatio)) };
}

/**
 * Overlay Zoom Layar Penuh (bisa dirender langsung sebagai absolute overlay di dalam cbt-ujian.tsx
 * agar TIDAK memicu Android window blur / anti-cheat, maupun di dalam Modal untuk halaman non-ujian).
 */
export function CbtImageLightboxOverlay({
  uri,
  caption,
  onClose,
}: {
  uri: string | null;
  caption?: string;
  onClose: () => void;
}) {
  const { width: winW, height: winH } = useWindowDimensions();
  const [scale, setScale] = useState(1);
  const [naturalAspect, setNaturalAspect] = useState(16 / 10);

  const svgInfo = useMemo(() => (uri ? parseInlineSvg(uri) : null), [uri]);

  useEffect(() => {
    setScale(1);
    if (!uri) return;
    if (svgInfo) {
      setNaturalAspect(svgInfo.aspectRatio);
      return;
    }
    Image.getSize(
      uri,
      (w, h) => {
        if (w > 0 && h > 0) {
          setNaturalAspect(Math.max(0.4, Math.min(4, w / h)));
        }
      },
      () => {}
    );
  }, [uri, svgInfo]);

  if (!uri) return null;

  const baseW = Math.max(240, winW - 24);
  const baseH = Math.min(winH * 0.72, baseW / naturalAspect);
  const zoomedW = Math.round(baseW * scale);
  const zoomedH = Math.round(baseH * scale);

  return (
    <View style={styles.lightboxRoot}>
      {/* Header Toolbar */}
      <View style={styles.lightboxHeader}>
        <Text style={styles.lightboxTitle} numberOfLines={1}>
          {caption || 'Pratinjau Gambar'}
        </Text>
        <View style={styles.lightboxActions}>
          <TouchableOpacity
            onPress={() => setScale((s) => Math.max(1, Number((s - 0.5).toFixed(2))))}
            disabled={scale <= 1}
            style={[styles.zoomIconBtn, scale <= 1 && { opacity: 0.4 }]}
            activeOpacity={0.75}
          >
            <ZoomOut size={16} color="#fff" />
          </TouchableOpacity>
          <Text style={styles.zoomPctText}>{Math.round(scale * 100)}%</Text>
          <TouchableOpacity
            onPress={() => setScale((s) => Math.min(3, Number((s + 0.5).toFixed(2))))}
            disabled={scale >= 3}
            style={[styles.zoomIconBtn, scale >= 3 && { opacity: 0.4 }]}
            activeOpacity={0.75}
          >
            <ZoomIn size={16} color="#fff" />
          </TouchableOpacity>
          {scale !== 1 && (
            <TouchableOpacity
              onPress={() => setScale(1)}
              style={styles.zoomIconBtn}
              activeOpacity={0.75}
            >
              <RotateCcw size={15} color="#fff" />
            </TouchableOpacity>
          )}
          <TouchableOpacity onPress={onClose} style={styles.closeBtn} activeOpacity={0.8}>
            <X size={16} color="#fff" />
            <Text style={styles.closeBtnText}>Tutup</Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Scrollable Horizontal & Vertical Zoom Area */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={styles.lightboxScrollCenter}
        showsVerticalScrollIndicator={false}
        maximumZoomScale={3}
        minimumZoomScale={1}
      >
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.lightboxScrollCenter}
        >
          <TouchableOpacity
            activeOpacity={0.95}
            onPress={() => setScale((s) => (s >= 2 ? 1 : Number((s + 0.5).toFixed(2))))}
            style={[styles.lightboxImageCard, { width: zoomedW, height: zoomedH }]}
          >
            {svgInfo ? (
              <SvgXmlErrorBoundary>
                <SvgXml key={svgInfo.xml} xml={svgInfo.xml} width="100%" height="100%" />
              </SvgXmlErrorBoundary>
            ) : (
              <Image
                source={{ uri }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="contain"
              />
            )}
          </TouchableOpacity>
        </ScrollView>
      </ScrollView>

      <Text style={styles.lightboxHint}>
        Ketuk gambar atau gunakan tombol +/- untuk memperbesar • Geser saat diperbesar
      </Text>
    </View>
  );
}

/**
 * Gambar CBT Lebar Penuh (width: '100%' mentok border kanan card) dengan aspect ratio otomatis
 * & fitur tap-to-zoom layar penuh (mendukung gambar URL/base64 dan SVG AI).
 */
export default function CbtZoomableImage({
  uri,
  caption = 'Gambar Soal',
  borderRadius = 10,
  maxHeight,
  compact = false,
  onRequestZoom,
  style,
}: {
  uri?: string | null;
  caption?: string;
  borderRadius?: number;
  maxHeight?: number;
  compact?: boolean;
  onRequestZoom?: (uri: string, caption?: string) => void;
  style?: any;
}) {
  const [imgLoading, setImgLoading] = useState(true);
  const [imgError, setImgError] = useState(false);
  const [aspectRatio, setAspectRatio] = useState<number>(16 / 10);
  const [internalZoomOpen, setInternalZoomOpen] = useState(false);

  const trimmed = useMemo(() => String(uri || '').trim(), [uri]);
  const svgInfo = useMemo(() => (trimmed ? parseInlineSvg(trimmed) : null), [trimmed]);

  useEffect(() => {
    setImgError(false);
    if (!trimmed) return;
    if (svgInfo) {
      setAspectRatio(svgInfo.aspectRatio);
      setImgLoading(false);
      return;
    }
    setImgLoading(true);
    let mounted = true;
    Image.getSize(
      trimmed,
      (w, h) => {
        if (mounted && w > 0 && h > 0) {
          // Jaga agar gambar mengisi penuh 100% lebar card, namun gambar potret ekstrim tetap proporsional
          setAspectRatio(Math.max(0.65, Math.min(3.5, w / h)));
        }
      },
      () => {}
    );
    return () => {
      mounted = false;
    };
  }, [trimmed, svgInfo]);

  if (!trimmed) return null;

  const handleOpenZoom = () => {
    if (onRequestZoom) {
      onRequestZoom(trimmed, caption);
    } else {
      setInternalZoomOpen(true);
    }
  };

  return (
    <>
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={handleOpenZoom}
        style={[
          styles.imageFrame,
          {
            width: '100%',
            aspectRatio,
            borderRadius,
            ...(maxHeight ? { maxHeight } : {}),
          },
          style,
        ]}
      >
        {svgInfo ? (
          <View style={styles.svgWrap}>
            <SvgXmlErrorBoundary fallback={<Text style={styles.errorText}>Diagram tidak dapat dimuat</Text>}>
              <SvgXml key={svgInfo.xml} xml={svgInfo.xml} width="100%" height="100%" />
            </SvgXmlErrorBoundary>
          </View>
        ) : (
          <>
            {imgLoading && !imgError && (
              <ActivityIndicator
                size="small"
                color="#1E257F"
                style={styles.loaderOverlay}
              />
            )}
            {imgError ? (
              <Text style={styles.errorText}>Gambar tidak dapat dimuat</Text>
            ) : (
              <Image
                source={{ uri: trimmed }}
                style={{ width: '100%', height: '100%' }}
                resizeMode="contain"
                onLoad={(e) => {
                  const src = e?.nativeEvent?.source;
                  if (src?.width > 0 && src?.height > 0) {
                    setAspectRatio(Math.max(0.65, Math.min(3.5, src.width / src.height)));
                  }
                  setImgLoading(false);
                }}
                onLoadEnd={() => setImgLoading(false)}
                onError={() => {
                  setImgLoading(false);
                  setImgError(true);
                }}
              />
            )}
          </>
        )}

        {/* Badge Perbesar */}
        <View style={[styles.zoomBadge, compact && styles.zoomBadgeCompact]}>
          <Maximize2 size={compact ? 10 : 11} color="#fff" />
          <Text style={[styles.zoomBadgeText, compact && { fontSize: 9.5 }]}>Perbesar</Text>
        </View>
      </TouchableOpacity>

      {/* Modal Zoom Bawaan (hanya aktif untuk layar non-ujian saat onRequestZoom tidak diberikan) */}
      {!onRequestZoom && (
        <Modal
          visible={internalZoomOpen}
          transparent
          animationType="fade"
          onRequestClose={() => setInternalZoomOpen(false)}
        >
          <CbtImageLightboxOverlay
            uri={internalZoomOpen ? trimmed : null}
            caption={caption}
            onClose={() => setInternalZoomOpen(false)}
          />
        </Modal>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  imageFrame: {
    width: '100%',
    backgroundColor: '#ffffff',
    borderWidth: 1,
    borderColor: '#e2e8f0',
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  svgWrap: {
    width: '100%',
    height: '100%',
    padding: 4,
    backgroundColor: '#ffffff',
  },
  loaderOverlay: {
    position: 'absolute',
    zIndex: 2,
  },
  errorText: {
    fontSize: 11,
    color: '#94a3b8',
  },
  zoomBadge: {
    position: 'absolute',
    top: 8,
    right: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  zoomBadgeCompact: {
    top: 6,
    right: 6,
    paddingHorizontal: 6,
    paddingVertical: 3,
    borderRadius: 6,
  },
  zoomBadgeText: {
    color: '#ffffff',
    fontSize: 10.5,
    fontWeight: '700',
  },
  lightboxRoot: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1300,
    backgroundColor: 'rgba(2, 6, 23, 0.96)',
    paddingTop: 42,
    paddingBottom: 24,
  },
  lightboxHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.12)',
    gap: 8,
  },
  lightboxTitle: {
    flex: 1,
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  lightboxActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  zoomIconBtn: {
    padding: 7,
    borderRadius: 8,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  zoomPctText: {
    color: '#c7d2fe',
    fontSize: 11,
    fontWeight: '800',
    minWidth: 38,
    textAlign: 'center',
  },
  closeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#e11d48',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 8,
    marginLeft: 2,
  },
  closeBtnText: {
    color: '#ffffff',
    fontSize: 11.5,
    fontWeight: '800',
  },
  lightboxScrollCenter: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 12,
  },
  lightboxImageCard: {
    backgroundColor: '#ffffff',
    borderRadius: 12,
    overflow: 'hidden',
    padding: 4,
  },
  lightboxHint: {
    color: '#94a3b8',
    fontSize: 11,
    textAlign: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
  },
});
