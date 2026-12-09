import React, {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import { StyleSheet, TurboModuleRegistry, View } from 'react-native';

function resolveSafeWebView(): any | null {
  try {
    // Cek secara aman apakah native binary APK benar-benar memiliki RNCWebViewModule
    // (TurboModuleRegistry.get mengembalikan null tanpa crash, berbeda dengan getEnforcing)
    const hasNativeWebView = Boolean(
      (TurboModuleRegistry as any)?.get?.('RNCWebViewModule') ||
        (TurboModuleRegistry as any)?.get?.('RNCWebView')
    );
    if (!hasNativeWebView) return null;
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-webview');
    return mod?.WebView || mod?.default || null;
  } catch (_e) {
    return null;
  }
}

const NativeWebView: any = resolveSafeWebView();

export type MediaPipeFaceStatus =
  | 'normal'
  | 'look_left_right'
  | 'tilt_up_down'
  | 'no_face'
  | 'multiple_faces';

export interface MediaPipeFaceResult {
  faceStatus: MediaPipeFaceStatus;
  yaw: number;
  pitch: number;
  faceCount: number;
  engine: 'mediapipe';
}

export type MediaPipeEngineStatus = 'loading' | 'ready' | 'error';

export interface MediaPipeProctorHandle {
  analyzeFrame: (base64Image: string) => Promise<MediaPipeFaceResult | null>;
  isReady: () => boolean;
}

interface MediaPipeProctorEngineProps {
  enabled: boolean;
  onStatusChange?: (status: MediaPipeEngineStatus, detail?: string) => void;
}

const CUSTOM_BASE_URL = process.env.EXPO_PUBLIC_MEDIAPIPE_BASE_URL || '';
const CUSTOM_MODEL_URL = process.env.EXPO_PUBLIC_MEDIAPIPE_MODEL_URL || '';

function buildMediaPipeHtml(): string {
  const visionSources = [
    ...(CUSTOM_BASE_URL ? [CUSTOM_BASE_URL.replace(/\/$/, '')] : []),
    'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14',
    'https://unpkg.com/@mediapipe/tasks-vision@0.10.14',
  ];

  const modelSources = [
    ...(CUSTOM_MODEL_URL ? [CUSTOM_MODEL_URL] : []),
    'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
    'https://cdn.jsdelivr.net/gh/google-ai-edge/mediapipe-samples@main/examples/face_landmarker/js/face_landmarker.task',
  ];

  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
</head>
<body>
  <canvas id="c"></canvas>
  <script type="module">
    const VISION_SOURCES = ${JSON.stringify(visionSources)};
    const MODEL_SOURCES = ${JSON.stringify(modelSources)};

    const post = (obj) => {
      try {
        if (window.ReactNativeWebView) {
          window.ReactNativeWebView.postMessage(JSON.stringify(obj));
        }
      } catch (_e) {}
    };

    let landmarker = null;
    let lockedRotation = null; // null = belum dikunci; 0 | 90 | 270
    let activeDelegate = 'GPU';
    let baselineSamples = 0;
    let baselineYaw = 0;
    let baselinePitch = 0;
    const canvas = document.getElementById('c');
    const ctx = canvas.getContext('2d', { willReadFrequently: true });

    async function createWithDelegate(visionMod, wasmRoot, modelUrl, delegate) {
      const fileset = await visionMod.FilesetResolver.forVisionTasks(wasmRoot);
      return await visionMod.FaceLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath: modelUrl,
          delegate,
        },
        runningMode: 'IMAGE',
        numFaces: 3,
        minFaceDetectionConfidence: 0.35,
        minFacePresenceConfidence: 0.35,
        minTrackingConfidence: 0.35,
        outputFaceBlendshapes: false,
        outputFacialTransformationMatrixes: true,
      });
    }

    async function init() {
      post({ type: 'status', status: 'loading', detail: 'Memuat modul AI MediaPipe...' });
      let lastError = '';

      for (const base of VISION_SOURCES) {
        let visionMod = null;
        try {
          visionMod = await import(base + '/vision_bundle.mjs');
        } catch (e) {
          lastError = 'Import gagal (' + base + '): ' + (e?.message || String(e));
          continue;
        }

        const wasmRoot = base + '/wasm';
        for (const modelUrl of MODEL_SOURCES) {
          // Coba GPU dulu, lalu otomatis fallback ke CPU agar jalan di 100% HP Android
          for (const delegate of ['GPU', 'CPU']) {
            try {
              landmarker = await createWithDelegate(visionMod, wasmRoot, modelUrl, delegate);
              activeDelegate = delegate;
              post({ type: 'status', status: 'ready', detail: 'MediaPipe aktif (' + delegate + ')' });
              return;
            } catch (err) {
              lastError = delegate + ' gagal (' + modelUrl + '): ' + (err?.message || String(err));
            }
          }
        }
      }

      post({ type: 'status', status: 'error', detail: lastError || 'Gagal memuat MediaPipe' });
    }

    function drawImageRotated(img, deg) {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (deg === 90 || deg === 270) {
        canvas.width = h;
        canvas.height = w;
      } else {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.save();
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((deg * Math.PI) / 180);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      ctx.restore();
    }

    function computeAnglesFromMatrix(matrix) {
      if (!matrix || matrix.length < 16) return null;
      const m00 = matrix[0];
      const m10 = matrix[1];
      const m20 = matrix[2];
      const m21 = matrix[6];
      const m22 = matrix[10];
      const pitch = Math.round(Math.atan2(-m21, m22) * (180 / Math.PI));
      const yaw = Math.round(Math.atan2(m20, Math.sqrt(m00 * m00 + m10 * m10)) * (180 / Math.PI));
      return { yaw, pitch };
    }

    function computeAnglesFromLandmarks(lm) {
      if (!lm || lm.length < 455) return { yaw: 0, pitch: 0 };
      const nose = lm[1];
      const leftCheek = lm[234];
      const rightCheek = lm[454];
      const forehead = lm[10];
      const chin = lm[152];

      const faceW = Math.max(0.01, Math.abs(rightCheek.x - leftCheek.x));
      const midX = (leftCheek.x + rightCheek.x) / 2;
      const yaw = Math.round(((nose.x - midX) / (faceW / 2)) * 55);

      const faceH = Math.max(0.01, Math.abs(chin.y - forehead.y));
      const midY = (forehead.y + chin.y) / 2;
      const pitch = Math.round(((midY - nose.y) / (faceH / 2)) * 45);
      return { yaw, pitch };
    }

    function detectWithAutoRotation(img) {
      if (lockedRotation !== null) {
        drawImageRotated(img, lockedRotation);
        return landmarker.detect(canvas);
      }

      // Pertama kali mendeteksi: cek 0° dulu, lalu 270° dan 90° jika sensor kamera Android miring
      drawImageRotated(img, 0);
      let res = landmarker.detect(canvas);
      if (res && res.faceLandmarks && res.faceLandmarks.length > 0) {
        lockedRotation = 0;
        return res;
      }

      for (const deg of [270, 90]) {
        drawImageRotated(img, deg);
        const alt = landmarker.detect(canvas);
        if (alt && alt.faceLandmarks && alt.faceLandmarks.length > 0) {
          lockedRotation = deg;
          return alt;
        }
      }

      return res;
    }

    window.__mpAnalyze = function(reqId, base64Data) {
      if (!landmarker) {
        post({ type: 'result', reqId, error: 'not_ready' });
        return;
      }

      const img = new Image();
      img.onload = () => {
        try {
          const results = detectWithAutoRotation(img);
          const count = results?.faceLandmarks?.length || 0;

          if (count === 0) {
            post({
              type: 'result',
              reqId,
              faceStatus: 'no_face',
              yaw: 0,
              pitch: 0,
              faceCount: 0,
            });
            return;
          }

          if (count > 1) {
            post({
              type: 'result',
              reqId,
              faceStatus: 'multiple_faces',
              yaw: 0,
              pitch: 0,
              faceCount: count,
            });
            return;
          }

          // 1 Wajah terdeteksi -> hitung sudut Euler 3D persis seperti Web-App
          let angles = null;
          if (results.facialTransformationMatrixes && results.facialTransformationMatrixes[0]) {
            angles = computeAnglesFromMatrix(results.facialTransformationMatrixes[0].data);
          }
          if (!angles) {
            angles = computeAnglesFromLandmarks(results.faceLandmarks[0]);
          }

          const yaw = angles.yaw || 0;
          const pitch = angles.pitch || 0;
          let faceStatus = 'normal';

          if (baselineSamples < 3) {
            const nextN = baselineSamples + 1;
            const avgYaw = (baselineYaw * baselineSamples + yaw) / nextN;
            const avgPitch = (baselinePitch * baselineSamples + pitch) / nextN;
            baselineSamples = nextN;
            baselineYaw = Math.max(-14, Math.min(14, avgYaw));
            baselinePitch = Math.max(-22, Math.min(22, avgPitch));
          }

          if (baselineSamples > 2) {
            const relYaw = yaw - baselineYaw;
            const relPitch = pitch - baselinePitch;

            // Ambang batas seimbang untuk posisi pegang HP maupun HP ditaruh di meja
            if (Math.abs(relYaw) > 35 || Math.abs(yaw) > 44) {
              faceStatus = 'look_left_right';
            } else if (relPitch < -36 || relPitch > 34 || pitch < -46 || pitch > 42) {
              faceStatus = 'tilt_up_down';
            }
          }

          post({
            type: 'result',
            reqId,
            faceStatus,
            yaw,
            pitch,
            faceCount: 1,
          });
        } catch (err) {
          post({ type: 'result', reqId, error: err?.message || 'detect_error' });
        }
      };
      img.onerror = () => {
        post({ type: 'result', reqId, error: 'img_decode_error' });
      };
      img.src = 'data:image/jpeg;base64,' + base64Data;
    };

    init();
  </script>
</body>
</html>`;
}

const MediaPipeProctorEngine = forwardRef<MediaPipeProctorHandle, MediaPipeProctorEngineProps>(
  ({ enabled, onStatusChange }, ref) => {
    const webViewRef = useRef<any>(null);
    const isReadyRef = useRef(false);
    const reqCounterRef = useRef(0);
    const pendingMapRef = useRef<
      Map<string, { resolve: (res: MediaPipeFaceResult | null) => void; timer: ReturnType<typeof setTimeout> }>
    >(new Map());

    const htmlContent = useMemo(() => buildMediaPipeHtml(), []);

    useEffect(() => {
      if (!enabled) {
        isReadyRef.current = false;
        pendingMapRef.current.forEach((item) => {
          clearTimeout(item.timer);
          item.resolve(null);
        });
        pendingMapRef.current.clear();
        return;
      }

      if (!NativeWebView) {
        isReadyRef.current = false;
        onStatusChange?.('error', 'RNCWebViewModule belum tertanam di binary APK, memakai AI Vision lokal');
        return;
      }

      onStatusChange?.('loading', 'Memuat AI MediaPipe...');

      // Watchdog 18 detik: jika jaringan memblokir/menjatuhkan paket CDN secara diam-diam,
      // otomatis aktifkan AI Cadangan agar proctoring tetap berjalan (jika MediaPipe selesai belakangan, otomatis upgrade ke 'ready')
      const watchdog = setTimeout(() => {
        if (!isReadyRef.current) {
          onStatusChange?.('error', 'Timeout memuat MediaPipe, beralih ke AI cadangan');
        }
      }, 18000);

      return () => {
        clearTimeout(watchdog);
      };
    }, [enabled]);

    useEffect(() => {
      return () => {
        pendingMapRef.current.forEach((item) => {
          clearTimeout(item.timer);
          item.resolve(null);
        });
        pendingMapRef.current.clear();
      };
    }, []);

    useImperativeHandle(ref, () => ({
      isReady: () => isReadyRef.current,
      analyzeFrame: (base64Image: string) => {
        return new Promise<MediaPipeFaceResult | null>((resolve) => {
          if (!isReadyRef.current || !webViewRef.current || !base64Image) {
            resolve(null);
            return;
          }

          const cleanB64 = base64Image.replace(/^data:image\/\w+;base64,/, '').replace(/[\r\n\s]/g, '');
          const reqId = `mp_${Date.now()}_${++reqCounterRef.current}`;

          const timer = setTimeout(() => {
            if (pendingMapRef.current.has(reqId)) {
              pendingMapRef.current.delete(reqId);
              resolve(null);
            }
          }, 3500);

          pendingMapRef.current.set(reqId, { resolve, timer });

          const js = `window.__mpAnalyze && window.__mpAnalyze(${JSON.stringify(reqId)}, ${JSON.stringify(cleanB64)}); true;`;
          try {
            webViewRef.current.injectJavaScript(js);
          } catch (_e) {
            clearTimeout(timer);
            pendingMapRef.current.delete(reqId);
            resolve(null);
          }
        });
      },
    }));

    const handleMessage = (event: any) => {
      try {
        const msg = JSON.parse(event.nativeEvent.data);
        if (msg.type === 'status') {
          isReadyRef.current = msg.status === 'ready';
          onStatusChange?.(msg.status, msg.detail);
        } else if (msg.type === 'result' && msg.reqId) {
          const entry = pendingMapRef.current.get(msg.reqId);
          if (entry) {
            clearTimeout(entry.timer);
            pendingMapRef.current.delete(msg.reqId);
            if (msg.error || !msg.faceStatus) {
              entry.resolve(null);
            } else {
              entry.resolve({
                faceStatus: msg.faceStatus,
                yaw: Number(msg.yaw) || 0,
                pitch: Number(msg.pitch) || 0,
                faceCount: Number(msg.faceCount) || 0,
                engine: 'mediapipe',
              });
            }
          }
        }
      } catch (_e) {}
    };

    if (!enabled || !NativeWebView) return null;

    return (
      <View style={styles.hiddenContainer} pointerEvents="none">
        <NativeWebView
          ref={webViewRef}
          source={{ html: htmlContent, baseUrl: 'https://cdn.jsdelivr.net/' }}
          originWhitelist={['*']}
          javaScriptEnabled={true}
          domStorageEnabled={true}
          cacheEnabled={true}
          mixedContentMode="always"
          allowFileAccess={true}
          allowsInlineMediaPlayback={true}
          onMessage={handleMessage}
          onError={(syntheticEvent: any) => {
            isReadyRef.current = false;
            onStatusChange?.('error', syntheticEvent?.nativeEvent?.description || 'WebView error');
          }}
        />
      </View>
    );
  }
);

const styles = StyleSheet.create({
  hiddenContainer: {
    position: 'absolute',
    width: 2,
    height: 2,
    top: -100,
    left: -100,
    opacity: 0.01,
    overflow: 'hidden',
  },
});

export default MediaPipeProctorEngine;
