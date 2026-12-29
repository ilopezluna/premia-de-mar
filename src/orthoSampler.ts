import type { FacadeStyle } from './pbrTextures';
import { getBoundsCenterOffset } from './terrain';
import type { BuildingKind, WorldMeta } from './types';

export interface OrthoColorSampler {
  sampleRgb: (x: number, z: number) => [number, number, number];
}

export interface BuildingColorProfile {
  style: FacadeStyle;
  wallColor: [number, number, number];
  roofColor: [number, number, number];
  isTerracottaRoof: boolean;
}

export function createOrthoColorSampler(
  meta: WorldMeta,
  image: HTMLImageElement | HTMLCanvasElement | ImageBitmap | null,
): OrthoColorSampler {
  if (!image || typeof document === 'undefined') {
    return { sampleRgb: () => [0.82, 0.78, 0.72] };
  }

  const W = 512;
  const H = 420;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { sampleRgb: () => [0.82, 0.78, 0.72] };

  ctx.drawImage(image as CanvasImageSource, 0, 0, W, H);
  const data = ctx.getImageData(0, 0, W, H).data;
  const { offsetX, offsetZ } = getBoundsCenterOffset(meta);
  const invW = 1 / meta.widthM;
  const invH = 1 / meta.heightM;

  function sampleRgb(x: number, z: number): [number, number, number] {
    const u = Math.max(0, Math.min(1, (x - offsetX) * invW + 0.5));
    const v = Math.max(0, Math.min(1, (z - offsetZ) * invH + 0.5));
    const px = Math.min(W - 1, Math.max(0, Math.floor(u * (W - 1))));
    const py = Math.min(H - 1, Math.max(0, Math.floor(v * (H - 1))));

    // 3x3 average around building centroid to ignore tiny rooftop AC shadows
    let sr = 0;
    let sg = 0;
    let sb = 0;
    let count = 0;
    for (let dy = -1; dy <= 1; dy++) {
      const y = Math.min(H - 1, Math.max(0, py + dy));
      for (let dx = -1; dx <= 1; dx++) {
        const ix = Math.min(W - 1, Math.max(0, px + dx));
        const idx = (y * W + ix) * 4;
        sr += data[idx];
        sg += data[idx + 1];
        sb += data[idx + 2];
        count++;
      }
    }
    return [sr / (count * 255), sg / (count * 255), sb / (count * 255)];
  }

  return { sampleRgb };
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

// Derive real roof color, luminous Mediterranean wall tint, and architectural style from actual ICGC aerial RGB
export function classifyFromOrthoRgb(
  r: number,
  g: number,
  b: number,
  kind: BuildingKind,
  height: number,
  seed: number,
): BuildingColorProfile {
  const luma = 0.299 * r + 0.587 * g + 0.114 * b;
  const warmth = r - b;
  const isTerracottaRoof = r > b * 1.18 && r > g * 1.05 && luma > 0.22;
  const isBrightWhite = luma > 0.68 && Math.abs(warmth) < 0.12;
  const isCoolGray = Math.abs(warmth) < 0.08 && luma >= 0.35 && luma <= 0.68;

  // Lift roof color slightly so multiplying by neutral roof texture stays faithful to ICGC ortho brightness
  const lift = luma < 0.4 ? 0.22 : 0.12;
  const roofColor: [number, number, number] = [
    clamp(r + lift, 0.38, 0.98),
    clamp(g + lift, 0.36, 0.97),
    clamp(b + lift, 0.34, 0.96),
  ];

  // Choose facade style from real building use + aerial color signature
  let style: FacadeStyle;
  if (kind === 'industrial') {
    style = 'industrial';
  } else if (kind === 'house' && height <= 8.5) {
    style = 'casaDeCos';
  } else if (isBrightWhite) {
    style = 'coastalWhite';
  } else if (isCoolGray) {
    style = seed > 0.45 ? 'modernGray' : 'coastalWhite';
  } else if (isTerracottaRoof && height > 8.5) {
    style = seed > 0.45 ? 'obraVista' : 'eixampleStucco';
  } else {
    style = seed > 0.55 ? 'coastalWhite' : 'eixampleStucco';
  }

  // Luminous Mediterranean wall color: blend 40% real sampled tone with 60% bright sunlit Catalan white/cream
  // (roofs are naturally darker/redder than sunlit vertical walls)
  const baseW: [number, number, number] =
    style === 'obraVista'
      ? [0.97, 0.91, 0.86]
      : style === 'coastalWhite'
        ? [0.99, 0.98, 0.96]
        : style === 'modernGray'
          ? [0.9, 0.9, 0.89]
          : [0.97, 0.94, 0.89];

  const wallColor: [number, number, number] = [
    clamp(baseW[0] * 0.68 + clamp(r + 0.26, 0.68, 1.0) * 0.32, 0.72, 1.0),
    clamp(baseW[1] * 0.68 + clamp(g + 0.26, 0.66, 1.0) * 0.32, 0.7, 0.99),
    clamp(baseW[2] * 0.68 + clamp(b + 0.26, 0.64, 1.0) * 0.32, 0.66, 0.98),
  ];

  return { style, wallColor, roofColor, isTerracottaRoof };
}
