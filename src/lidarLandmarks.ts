import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { Building } from './types';

export interface LidarLandmarkGrid {
  id: string;
  x0: number;
  z0: number;
  cell: number;
  cols: number;
  rows: number;
  h: number[]; // height above local ground in decimeters (0 = empty)
  c?: number[]; // packed 24-bit sRGB color from real ICGC LiDAR point cloud
  exclude: number[];
}

export interface LidarLandmarksData {
  landmarks: LidarLandmarkGrid[];
}

function pointInRing(px: number, pz: number, ring: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i];
    const [xj, zj] = ring[j];
    if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function closestPointOnRings(
  px: number,
  pz: number,
  rings: [number, number][][],
): [number, number] {
  let bestD2 = Infinity;
  let bx = px;
  let bz = pz;
  for (const ring of rings) {
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const l2 = dx * dx + dz * dz;
      let t = l2 > 1e-9 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
      t = Math.max(0, Math.min(1, t));
      const cx = x1 + t * dx;
      const cz = z1 + t * dz;
      const d2 = (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
      if (d2 < bestD2) {
        bestD2 = d2;
        bx = cx;
        bz = cz;
      }
    }
  }
  return [bx, bz];
}

// Edge-preserving bilateral filter: removes 10-20cm LiDAR jitter on domes/gables while keeping bell-tower walls sharp
function smoothHeightGrid(raw: number[], rows: number, cols: number, passes = 2): Float32Array {
  let cur = new Float32Array(rows * cols);
  for (let i = 0; i < raw.length; i++) cur[i] = raw[i] * 0.1;

  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(cur);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const hv = cur[r * cols + c];
        if (hv <= 0) continue;
        let sum = hv * 2.0;
        let wSum = 2.0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const cc = c + dc;
            if (cc < 0 || cc >= cols) continue;
            const nb = cur[rr * cols + cc];
            if (nb <= 0) continue;
            const diff = Math.abs(nb - hv);
            if (diff < 1.8) {
              const w = (dr === 0 || dc === 0 ? 1.0 : 0.6) * (1.0 - diff / 2.2);
              sum += nb * w;
              wSum += w;
            }
          }
        }
        next[r * cols + c] = sum / wSum;
      }
    }
    cur = next;
  }
  return cur;
}

function sampleGrid(
  grid: Float32Array,
  rows: number,
  cols: number,
  x0: number,
  z0: number,
  cell: number,
  x: number,
  z: number,
  fallbackH: number,
): number {
  const fc = (x - x0) / cell - 0.5;
  const fr = (z - z0) / cell - 0.5;
  const c0 = Math.floor(fc);
  const r0 = Math.floor(fr);
  let sum = 0;
  let wSum = 0;
  for (let dr = 0; dr <= 1; dr++) {
    const r = r0 + dr;
    if (r < 0 || r >= rows) continue;
    const wy = dr === 0 ? 1 - (fr - r0) : fr - r0;
    for (let dc = 0; dc <= 1; dc++) {
      const c = c0 + dc;
      if (c < 0 || c >= cols) continue;
      const v = grid[r * cols + c];
      if (v <= 0) continue;
      const wx = dc === 0 ? 1 - (fc - c0) : fc - c0;
      const w = Math.max(0.01, wx * wy);
      sum += v * w;
      wSum += w;
    }
  }
  if (wSum > 0) return sum / wSum;

  // Nearest valid cell within 3 cells (1.5m)
  const rc = Math.round(fr);
  const cc = Math.round(fc);
  let best = 0;
  let bestD = Infinity;
  for (let dr = -3; dr <= 3; dr++) {
    const r = rc + dr;
    if (r < 0 || r >= rows) continue;
    for (let dc = -3; dc <= 3; dc++) {
      const c = cc + dc;
      if (c < 0 || c >= cols) continue;
      const v = grid[r * cols + c];
      if (v <= 0) continue;
      const d = dr * dr + dc * dc;
      if (d < bestD) {
        bestD = d;
        best = v;
      }
    }
  }
  return best > 0 ? best : fallbackH;
}

export function buildLidarLandmarks(
  data: LidarLandmarksData,
  buildings: Building[],
  terrain: TerrainSampler,
): { group: THREE.Group; excludeIndices: Set<number>; material: THREE.MeshStandardMaterial } {
  const group = new THREE.Group();
  const excludeIndices = new Set<number>();

  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallCol: number[] = [];

  const defaultWallBot: [number, number, number] = [0.80, 0.79, 0.77];
  const defaultWallTop: [number, number, number] = [0.95, 0.94, 0.92];

  const material = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  const tmpColor = new THREE.Color();

  for (const lm of data.landmarks) {
    for (const idx of lm.exclude) excludeIndices.add(idx);

    const { x0, z0, cell, cols, rows, h } = lm;
    const grid = smoothHeightGrid(h, rows, cols, 2);
    const baseElev = terrain.heightAt(x0 + cols * cell * 0.5, z0 + rows * cell * 0.5);
    const foundationY = baseElev - 2.6;

    const rings: [number, number][][] = [];
    for (const idx of lm.exclude) {
      const b = buildings[idx];
      if (b && b.p.length >= 3) rings.push(b.p);
    }
    const isInsideAny = (px: number, pz: number): boolean =>
      rings.length === 0 || rings.some((r) => pointInRing(px, pz, r));

    // 1. Razor-sharp exterior walls directly from exact Catastro polygons, following the real LiDAR roofline
    for (const idx of lm.exclude) {
      const b = buildings[idx];
      if (!b || b.p.length < 3) continue;
      let area2 = 0;
      for (let i = 0; i < b.p.length; i++) {
        const [x1, z1] = b.p[i];
        const [x2, z2] = b.p[(i + 1) % b.p.length];
        area2 += x1 * z2 - x2 * z1;
      }
      const pts = area2 > 0 ? [...b.p].reverse() : b.p;
      let wallBot = defaultWallBot;
      let wallTop = defaultWallTop;
      if (b.wc) {
        tmpColor.set(b.wc);
        wallTop = [tmpColor.r, tmpColor.g, tmpColor.b];
        wallBot = [tmpColor.r * 0.80, tmpColor.g * 0.80, tmpColor.b * 0.80];
      }

      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[(i + 1) % pts.length];
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz);
        if (len < 0.08) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const segs = Math.max(1, Math.ceil(len / 0.6));

        for (let s = 0; s < segs; s++) {
          const t0 = s / segs;
          const t1 = (s + 1) / segs;
          const ax = x1 + dx * t0;
          const az = z1 + dz * t0;
          const bx = x1 + dx * t1;
          const bz = z1 + dz * t1;
          // Sample slightly inward (0.25m) so exterior wall top matches the roof edge cleanly
          const hA = sampleGrid(grid, rows, cols, x0, z0, cell, ax - nx * 0.25, az - nz * 0.25, b.h);
          const hB = sampleGrid(grid, rows, cols, x0, z0, cell, bx - nx * 0.25, bz - nz * 0.25, b.h);
          const yA = baseElev + hA;
          const yB = baseElev + hB;

          wallPos.push(
            ax, foundationY, az,
            bx, foundationY, bz,
            bx, yB, bz,
            ax, foundationY, az,
            bx, yB, bz,
            ax, yA, az,
          );
          for (let k = 0; k < 6; k++) wallNorm.push(nx, 0, nz);
          wallCol.push(...wallBot, ...wallBot, ...wallTop, ...wallBot, ...wallTop, ...wallTop);
        }
      }
    }

    // 2. Smooth indexed 50cm LiDAR roof surface clamped tightly to the Catastro footprint (zero outer staircase!)
    const inside = new Uint8Array(rows * cols);
    const vx = new Float32Array(rows * cols);
    const vz = new Float32Array(rows * cols);
    const vy = new Float32Array(rows * cols);

    for (let r = 0; r < rows; r++) {
      const cz = z0 + (r + 0.5) * cell;
      for (let c = 0; c < cols; c++) {
        const cx = x0 + (c + 0.5) * cell;
        const i = r * cols + c;
        vx[i] = cx;
        vz[i] = cz;
        const hv = grid[i];
        vy[i] = hv > 0 ? baseElev + hv : 0;
        if (hv > 0 && isInsideAny(cx, cz)) inside[i] = 1;
      }
    }

    // Boundary ring: clamp outside vertices adjacent to an inside cell directly onto the exact Catastro edge
    const active = new Uint8Array(inside);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        if (inside[i] || grid[i] <= 0) continue;
        let touchesInside = false;
        for (let dr = -1; dr <= 1 && !touchesInside; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc >= 0 && cc < cols && inside[rr * cols + cc]) {
              touchesInside = true;
              break;
            }
          }
        }
        if (touchesInside && rings.length > 0) {
          const [cx, cz] = closestPointOnRings(vx[i], vz[i], rings);
          vx[i] = cx;
          vz[i] = cz;
          vy[i] = baseElev + sampleGrid(grid, rows, cols, x0, z0, cell, cx, cz, grid[i]);
          active[i] = 1;
        }
      }
    }

    const rPos = new Float32Array(rows * cols * 3);
    const rCol = new Float32Array(rows * cols * 3);
    const rawRgb = lm.c;
    for (let i = 0; i < rows * cols; i++) {
      rPos[i * 3] = vx[i];
      rPos[i * 3 + 1] = vy[i];
      rPos[i * 3 + 2] = vz[i];
      const packed = rawRgb ? rawRgb[i] : 0;
      if (packed > 0) {
        tmpColor.setRGB(
          ((packed >> 16) & 255) / 255,
          ((packed >> 8) & 255) / 255,
          (packed & 255) / 255,
          THREE.SRGBColorSpace,
        );
        rCol[i * 3] = tmpColor.r;
        rCol[i * 3 + 1] = tmpColor.g;
        rCol[i * 3 + 2] = tmpColor.b;
      } else {
        rCol[i * 3] = 0.85;
        rCol[i * 3 + 1] = 0.83;
        rCol[i * 3 + 2] = 0.80;
      }
    }

    const indices: number[] = [];
    for (let r = 0; r < rows - 1; r++) {
      for (let c = 0; c < cols - 1; c++) {
        const i00 = r * cols + c;
        const i10 = i00 + 1;
        const i01 = i00 + cols;
        const i11 = i01 + 1;
        if (!active[i00] || !active[i10] || !active[i01] || !active[i11]) continue;
        // Require at least one vertex strictly inside so exterior boundary quads never fold outside
        if (!inside[i00] && !inside[i10] && !inside[i01] && !inside[i11]) continue;

        indices.push(i00, i01, i11, i00, i11, i10);
      }
    }

    if (indices.length > 0) {
      const roofGeo = new THREE.BufferGeometry();
      roofGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      roofGeo.setAttribute('color', new THREE.BufferAttribute(rCol, 3));
      roofGeo.setIndex(indices);
      roofGeo.computeVertexNormals();
      const roofMesh = new THREE.Mesh(roofGeo, material);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      group.add(roofMesh);
    }
  }

  if (wallPos.length > 0) {
    const wallGeo = new THREE.BufferGeometry();
    wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
    wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
    wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));
    const wallMesh = new THREE.Mesh(wallGeo, material);
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    group.add(wallMesh);
  }

  return { group, excludeIndices, material };
}
