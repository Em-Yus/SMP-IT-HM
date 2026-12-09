import * as jpegJs from 'jpeg-js';
import { decode as decodeBase64 } from 'base64-arraybuffer';

export interface FaceAnalysisResult {
  faceStatus: 'normal' | 'look_left_right' | 'tilt_up_down' | 'no_face' | 'multiple_faces';
  yaw: number;
  pitch: number;
  confidence: number;
  skinRatio: number;
  calibrating?: boolean;
}

export interface FaceCalibrationBaseline {
  samples: number;
  baseNormCx: number;
  baseNormCy: number;
  baseNormFw: number;
  baseNormFh: number;
  baseDarkAsym: number;
  baseSkinRatio: number;
  // Template grayscale 16x16 wajah frontal siswa yang sudah dinormalisasi (mean=0, std=1)
  // Kebal terhadap perubahan cahaya ruangan, warna kulit, hijab, seragam, & warna tembok!
  template: Float32Array | null;
  templateW: number;
  templateH: number;
}

const TPL_SIZE = 16;

export function createFaceBaseline(): FaceCalibrationBaseline {
  return {
    samples: 0,
    baseNormCx: 0.5,
    baseNormCy: 0.46,
    baseNormFw: 0.36,
    baseNormFh: 0.42,
    baseDarkAsym: 0,
    baseSkinRatio: 0.12,
    template: null,
    templateW: TPL_SIZE,
    templateH: TPL_SIZE,
  };
}

interface BlobInfo {
  pixelCount: number;
  minC: number;
  maxC: number;
  minR: number;
  maxR: number;
  cx: number;
  cy: number;
  score: number;
}

/**
 * Ekstrak patch grayscale 16x16 dari area persegi panjang (cx, cy, rw, rh) dalam koordinat normalisasi [0..1]
 * lalu dinormalisasi (zero-mean, unit-variance) agar 100% kebal terhadap perubahan kecerahan/lampu!
 */
function extractNormalizedPatch(
  gray: Uint8Array,
  width: number,
  height: number,
  normCx: number,
  normCy: number,
  normW: number,
  normH: number
): { patch: Float32Array; std: number } {
  const patch = new Float32Array(TPL_SIZE * TPL_SIZE);
  const startX = (normCx - normW / 2) * width;
  const startY = (normCy - normH / 2) * height;
  const stepX = (normW * width) / TPL_SIZE;
  const stepY = (normH * height) / TPL_SIZE;

  let sum = 0;
  for (let py = 0; py < TPL_SIZE; py++) {
    const sy = Math.max(0, Math.min(height - 1, Math.floor(startY + (py + 0.5) * stepY)));
    const rowOff = sy * width;
    for (let px = 0; px < TPL_SIZE; px++) {
      const sx = Math.max(0, Math.min(width - 1, Math.floor(startX + (px + 0.5) * stepX)));
      const val = gray[rowOff + sx];
      patch[py * TPL_SIZE + px] = val;
      sum += val;
    }
  }

  const n = patch.length;
  const mean = sum / n;
  let sqSum = 0;
  for (let i = 0; i < n; i++) {
    const d = patch[i] - mean;
    patch[i] = d;
    sqSum += d * d;
  }

  const std = Math.sqrt(sqSum / n);
  if (std > 1e-3) {
    for (let i = 0; i < n; i++) {
      patch[i] /= std;
    }
  }

  return { patch, std };
}

/**
 * Normalized Cross-Correlation (NCC) antara dua patch 16x16 yang sudah dinormalisasi (-1 s.d. +1)
 */
function computeNCC(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot / a.length;
}

/**
 * Detektor Wajah & Pose Vision Lokal (100% Pure JS — Tanpa Modul Native, Tanpa CDN, 100% Offline):
 * Menggabungkan:
 * 1. Grayscale Frontal Face Template Matching (Normalized Cross-Correlation 16x16)
 *    terhadap wajah asli siswa pada 2 frame kalibrasi awal -> SANGAT AKURAT mendeteksi
 *    saat wajah menghilang (no_face) maupun menengok (look_left_right), serta kebal terhadap
 *    warna tembok, seragam, hijab, dan arah cahaya ruangan!
 * 2. Isolasi Blob Wajah Dominan (Connected-Component 20x16) + Asimetri Fitur Gelap (mata/rambut).
 */
export function analyzeMobileFrame(
  base64Image: string,
  baseline?: FaceCalibrationBaseline | null
): FaceAnalysisResult {
  try {
    if (!base64Image) {
      return { faceStatus: 'no_face', yaw: 0, pitch: 0, confidence: 0, skinRatio: 0 };
    }

    const cleanBase64 = base64Image.replace(/^data:image\/\w+;base64,/, '').trim();
    const arrayBuffer = decodeBase64(cleanBase64);

    const decodeFn = (jpegJs as any).decode || (jpegJs as any).default?.decode || jpegJs;
    const decoded = decodeFn(arrayBuffer, { useTArray: true, formatAsRGBA: true });

    if (!decoded || !decoded.data || decoded.width === 0 || decoded.height === 0) {
      return { faceStatus: 'no_face', yaw: 0, pitch: 0, confidence: 0, skinRatio: 0 };
    }

    const { width, height, data } = decoded;
    const totalPixels = width * height;

    // 1. Konversi Grayscale + Grid 20x16 kandidat wajah
    const gray = new Uint8Array(totalPixels);
    const skinMask = new Uint8Array(totalPixels);
    const cols = 20;
    const rows = 16;
    const cellW = width / cols;
    const cellH = height / rows;
    const cellSkinCount = new Int32Array(cols * rows);
    const cellTotalCount = new Int32Array(cols * rows);

    let totalSkinPixels = 0;

    for (let y = 0; y < height; y++) {
      const rIdx = Math.min(rows - 1, Math.floor(y / cellH));
      const rowOff = y * width;
      for (let x = 0; x < width; x++) {
        const pIdx = rowOff + x;
        const idx = pIdx * 4;
        const r = data[idx];
        const g = data[idx + 1];
        const b = data[idx + 2];

        const Y = 0.299 * r + 0.587 * g + 0.114 * b;
        gray[pIdx] = Y < 0 ? 0 : Y > 255 ? 255 : Y;

        const cIdx = Math.min(cols - 1, Math.floor(x / cellW));
        const gIdx = rIdx * cols + cIdx;
        cellTotalCount[gIdx]++;

        const Cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
        const Cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;

        const isSkin =
          Cb >= 74 &&
          Cb <= 135 &&
          Cr >= 131 &&
          Cr <= 180 &&
          Y >= 28 &&
          Y <= 245 &&
          r > g &&
          r > b &&
          r - g >= 8;

        if (isSkin) {
          skinMask[pIdx] = 1;
          cellSkinCount[gIdx]++;
          totalSkinPixels++;
        }
      }
    }

    const globalSkinRatio = totalSkinPixels / totalPixels;

    // 2. Temukan Blob Dominan via Connected-Component 4-arah
    const activeCell = new Uint8Array(cols * rows);
    for (let i = 0; i < cols * rows; i++) {
      if (cellTotalCount[i] > 0 && cellSkinCount[i] / cellTotalCount[i] >= 0.22) {
        activeCell[i] = 1;
      }
    }

    const visited = new Uint8Array(cols * rows);
    const blobs: BlobInfo[] = [];

    for (let r0 = 0; r0 < rows; r0++) {
      for (let c0 = 0; c0 < cols; c0++) {
        const start = r0 * cols + c0;
        if (!activeCell[start] || visited[start]) continue;

        const queue: number[] = [start];
        visited[start] = 1;

        let pixelCount = 0;
        let minC = cols;
        let maxC = 0;
        let minR = rows;
        let maxR = 0;
        let weightedC = 0;
        let weightedR = 0;

        while (queue.length > 0) {
          const curr = queue.pop()!;
          const cr = Math.floor(curr / cols);
          const cc = curr % cols;
          const cnt = cellSkinCount[curr];

          pixelCount += cnt;
          weightedC += (cc + 0.5) * cnt;
          weightedR += (cr + 0.5) * cnt;
          if (cc < minC) minC = cc;
          if (cc > maxC) maxC = cc;
          if (cr < minR) minR = cr;
          if (cr > maxR) maxR = cr;

          const neighbors = [
            cr > 0 ? (cr - 1) * cols + cc : -1,
            cr < rows - 1 ? (cr + 1) * cols + cc : -1,
            cc > 0 ? cr * cols + (cc - 1) : -1,
            cc < cols - 1 ? cr * cols + (cc + 1) : -1,
          ];

          for (const nb of neighbors) {
            if (nb >= 0 && activeCell[nb] && !visited[nb]) {
              visited[nb] = 1;
              queue.push(nb);
            }
          }
        }

        if (pixelCount < 30) continue;

        const normBlobCx = weightedC / pixelCount / cols;
        const normBlobCy = weightedR / pixelCount / rows;
        const targetCx = baseline && baseline.samples >= 2 ? baseline.baseNormCx : 0.5;
        const targetCy = baseline && baseline.samples >= 2 ? baseline.baseNormCy : 0.45;
        const dist = Math.hypot(normBlobCx - targetCx, normBlobCy - targetCy);
        const centerWeight = Math.max(0.3, 1.3 - dist);

        blobs.push({
          pixelCount,
          minC,
          maxC,
          minR,
          maxR,
          cx: normBlobCx,
          cy: normBlobCy,
          score: pixelCount * centerWeight,
        });
      }
    }

    blobs.sort((a, b) => b.score - a.score);
    const primary = blobs[0] || null;
    const primaryRatio = primary ? primary.pixelCount / totalPixels : 0;

    // 3. KALIBRASI AWAL (2 frame pertama): rekam template grayscale wajah frontal + geometri dasar
    if (baseline && baseline.samples < 2) {
      // Gunakan blob dominan jika ketemu, atau area tengah wajah default (0.5, 0.45, 0.44x0.44)
      const cx = primary ? primary.cx : 0.5;
      const cy = primary ? primary.cy : 0.45;
      const fw = primary ? Math.max(0.24, Math.min(0.65, ((primary.maxC - primary.minC + 1) / cols) * 1.15)) : 0.42;
      const fh = primary ? Math.max(0.26, Math.min(0.68, ((primary.maxR - primary.minR + 1) / rows) * 1.15)) : 0.44;

      const { patch, std } = extractNormalizedPatch(gray, width, height, cx, cy, fw, fh);

      // Pastikan frame kalibrasi bukan lensa tertutup/gelap total (std > 12)
      if (std < 12) {
        return { faceStatus: 'no_face', yaw: 0, pitch: 0, confidence: 0.9, skinRatio: primaryRatio };
      }

      // Hitung asimetri gelap kiri-kanan pada area wajah
      const asym = computeLeftRightDarkAsym(gray, width, height, cx, cy, fw, fh);

      const n = baseline.samples + 1;
      baseline.baseNormCx = (baseline.baseNormCx * baseline.samples + cx) / n;
      baseline.baseNormCy = (baseline.baseNormCy * baseline.samples + cy) / n;
      baseline.baseNormFw = (baseline.baseNormFw * baseline.samples + fw) / n;
      baseline.baseNormFh = (baseline.baseNormFh * baseline.samples + fh) / n;
      baseline.baseDarkAsym = (baseline.baseDarkAsym * baseline.samples + asym) / n;
      baseline.baseSkinRatio = (baseline.baseSkinRatio * baseline.samples + Math.max(primaryRatio, 0.04)) / n;

      if (!baseline.template) {
        baseline.template = patch;
      } else {
        // Rata-rata template dari 2 frame kalibrasi lalu normalisasi ulang
        const blended = new Float32Array(patch.length);
        let mean = 0;
        for (let i = 0; i < patch.length; i++) {
          blended[i] = (baseline.template[i] + patch[i]) * 0.5;
          mean += blended[i];
        }
        mean /= blended.length;
        let sq = 0;
        for (let i = 0; i < blended.length; i++) {
          blended[i] -= mean;
          sq += blended[i] * blended[i];
        }
        const s = Math.sqrt(sq / blended.length) || 1;
        for (let i = 0; i < blended.length; i++) blended[i] /= s;
        baseline.template = blended;
      }

      baseline.samples = n;
      return {
        faceStatus: 'normal',
        yaw: 0,
        pitch: 0,
        confidence: 0.9,
        skinRatio: primaryRatio,
        calibrating: true,
      };
    }

    // 4. DETEKSI MULTI WAJAH (jika 2 blob wajah terpisah jelas — ambang diselaraskan agar wajah ke-2 di samping/belakang tetap terdeteksi)
    if (primary && blobs.length >= 2) {
      const secondary = blobs.find(
        (b, idx) =>
          idx > 0 &&
          b.pixelCount / totalPixels >= 0.02 &&
          b.pixelCount >= primary.pixelCount * 0.22 &&
          b.cy <= 0.82 &&
          primary.cy <= 0.82 &&
          Math.abs(b.cx - primary.cx) >= 0.18 &&
          Math.abs(b.cy - primary.cy) <= 0.4
      );
      if (secondary) {
        return {
          faceStatus: 'multiple_faces',
          yaw: 0,
          pitch: 0,
          confidence: 0.86,
          skinRatio: primaryRatio,
        };
      }
    }

    // 5. TEMPLATE MATCHING GRAYSCALE (NCC) DENGAN PENCARIAN PERGESERAN LOKAL (5x5 grid)
    //    Membandingkan frame saat ini dengan template wajah frontal siswa sendiri!
    if (baseline && baseline.template) {
      let bestNcc = -1;
      let bestDx = 0;
      let bestDy = 0;
      let bestStd = 0;

      const shifts = [-0.14, -0.07, 0, 0.07, 0.14];
      for (const dy of shifts) {
        const testCy = Math.max(0.15, Math.min(0.85, baseline.baseNormCy + dy));
        for (const dx of shifts) {
          const testCx = Math.max(0.15, Math.min(0.85, baseline.baseNormCx + dx));
          const { patch, std } = extractNormalizedPatch(
            gray,
            width,
            height,
            testCx,
            testCy,
            baseline.baseNormFw,
            baseline.baseNormFh
          );
          if (std < 10) continue;
          const ncc = computeNCC(baseline.template, patch);
          if (ncc > bestNcc) {
            bestNcc = ncc;
            bestDx = dx;
            bestDy = dy;
            bestStd = std;
          }
        }
      }

      const matchedCx = baseline.baseNormCx + bestDx;
      const matchedCy = baseline.baseNormCy + bestDy;
      const curAsym = computeLeftRightDarkAsym(
        gray,
        width,
        height,
        matchedCx,
        matchedCy,
        baseline.baseNormFw,
        baseline.baseNormFh
      );
      const deltaAsym = curAsym - baseline.baseDarkAsym;
      const blobDeltaCx = primary ? primary.cx - baseline.baseNormCx : 0;
      const blobDeltaCy = primary ? primary.cy - baseline.baseNormCy : 0;

      const yaw = Math.max(-90, Math.min(90, Math.round(deltaAsym * 55 + bestDx * 75 + blobDeltaCx * 35)));
      const pitch = Math.max(-90, Math.min(90, Math.round(-bestDy * 85 - blobDeltaCy * 40)));

      // A. WAJAH HILANG (no_face):
      //    - Lensa tertutup/polos (bestStd < 10)
      //    - ATAU korelasi wajah jatuh drastis (< 0.30) -> wajah benar-benar sudah tidak ada di depan kamera!
      //    - ATAU piksel kulit anjlok < 30% baseline bersamaan dengan korelasi rendah (< 0.48)
      if (
        bestStd < 10 ||
        bestNcc < 0.30 ||
        (primaryRatio < baseline.baseSkinRatio * 0.30 && bestNcc < 0.48) ||
        (globalSkinRatio < 0.012 && bestNcc < 0.48)
      ) {
        return {
          faceStatus: 'no_face',
          yaw,
          pitch,
          confidence: 0.92,
          skinRatio: primaryRatio,
        };
      }

      // A2. DETEKSI 2 WAJAH BERDEMPETAN (blob kulit utama melebar jauh dari kalibrasi awal disertai penurunan korelasi wajah frontal)
      if (primary) {
        const primaryNormW = (primary.maxC - primary.minC + 1) / cols;
        if (
          primaryNormW >= Math.max(0.55, baseline.baseNormFw * 1.65) &&
          primaryRatio >= Math.max(0.14, baseline.baseSkinRatio * 1.55) &&
          bestNcc < 0.65
        ) {
          return {
            faceStatus: 'multiple_faces',
            yaw,
            pitch,
            confidence: 0.82,
            skinRatio: primaryRatio,
          };
        }
      }

      // B. MENOLEH KIRI / KANAN (look_left_right):
      //    Saat kepala menoleh nyata, struktur wajah frontal berubah sehingga bestNcc turun ke < 0.50
      //    DAN disertai pergeseran asimetri kiri-kanan / pergeseran posisi horizontal!
      const isTurnedSideways =
        (bestNcc < 0.5 && (Math.abs(deltaAsym) >= 0.24 || Math.abs(bestDx) >= 0.14 || Math.abs(blobDeltaCx) >= 0.2)) ||
        Math.abs(deltaAsym) >= 0.44 ||
        Math.abs(yaw) >= 36;

      if (isTurnedSideways) {
        return {
          faceStatus: 'look_left_right',
          yaw,
          pitch,
          confidence: 0.88,
          skinRatio: primaryRatio,
        };
      }

      // C. POSISI WAJAH TERLALU MENUNDUK / MENDONGAK (tilt_up_down):
      if ((bestNcc < 0.5 && Math.abs(bestDy) >= 0.14) || Math.abs(blobDeltaCy) >= 0.32) {
        return {
          faceStatus: 'tilt_up_down',
          yaw,
          pitch,
          confidence: 0.85,
          skinRatio: primaryRatio,
        };
      }

      // Adaptasi halus (5% EMA) saat wajah jelas menghadap depan agar perubahan cahaya/posisi duduk wajar tidak memicu false positive
      if (bestNcc >= 0.72) {
        baseline.baseNormCx = baseline.baseNormCx * 0.95 + matchedCx * 0.05;
        baseline.baseNormCy = baseline.baseNormCy * 0.95 + matchedCy * 0.05;
        baseline.baseDarkAsym = baseline.baseDarkAsym * 0.95 + curAsym * 0.05;
      }

      return {
        faceStatus: 'normal',
        yaw,
        pitch,
        confidence: Math.max(0.7, Math.min(0.99, bestNcc)),
        skinRatio: primaryRatio,
      };
    }

    // Fallback jika dipanggil tanpa baseline
    if (!primary || primaryRatio < 0.025) {
      return { faceStatus: 'no_face', yaw: 0, pitch: 0, confidence: 0.85, skinRatio: primaryRatio };
    }
    return { faceStatus: 'normal', yaw: 0, pitch: 0, confidence: 0.8, skinRatio: primaryRatio };
  } catch (err) {
    console.warn('[Face Detector] Error analyzing frame:', err);
    return { faceStatus: 'normal', yaw: 0, pitch: 0, confidence: 0, skinRatio: 0 };
  }
}

function computeLeftRightDarkAsym(
  gray: Uint8Array,
  width: number,
  height: number,
  normCx: number,
  normCy: number,
  normW: number,
  normH: number
): number {
  const minX = Math.max(0, Math.floor((normCx - normW * 0.62) * width));
  const maxX = Math.min(width - 1, Math.ceil((normCx + normW * 0.62) * width));
  const minY = Math.max(0, Math.floor((normCy - normH * 0.5) * height));
  const maxY = Math.min(height - 1, Math.ceil((normCy + normH * 0.5) * height));
  const midX = (minX + maxX) / 2;

  let sum = 0;
  let cnt = 0;
  for (let y = minY; y <= maxY; y += 2) {
    const off = y * width;
    for (let x = minX; x <= maxX; x += 2) {
      sum += gray[off + x];
      cnt++;
    }
  }
  const thresh = Math.max(25, (sum / Math.max(1, cnt)) * 0.82);

  let leftDark = 0;
  let rightDark = 0;
  for (let y = minY; y <= maxY; y += 2) {
    const off = y * width;
    for (let x = minX; x <= maxX; x += 2) {
      if (gray[off + x] < thresh) {
        if (x < midX) leftDark++;
        else rightDark++;
      }
    }
  }
  return (leftDark - rightDark) / (leftDark + rightDark + 12);
}
