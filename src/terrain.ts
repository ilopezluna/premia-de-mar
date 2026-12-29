import type { ElevationGrid, WorldMeta } from './types';

export interface TerrainSampler {
  heightAt: (x: number, z: number) => number;
  offsetX: number;
  offsetZ: number;
}

const M_PER_DEG = 111320;

// Exact world-meter offset of the orthophoto/DEM bounding-box center relative to (centerLat, centerLon)
export function getBoundsCenterOffset(meta: WorldMeta): { offsetX: number; offsetZ: number } {
  const cosLat = Math.cos((meta.centerLat * Math.PI) / 180);
  const midLon = (meta.west + meta.east) * 0.5;
  const midLat = (meta.south + meta.north) * 0.5;
  return {
    offsetX: (midLon - meta.centerLon) * cosLat * M_PER_DEG,
    offsetZ: -(midLat - meta.centerLat) * M_PER_DEG,
  };
}

export function createTerrainSampler(meta: WorldMeta, grid?: ElevationGrid): TerrainSampler {
  const { offsetX, offsetZ } = getBoundsCenterOffset(meta);
  if (!grid || grid.cols < 2 || grid.rows < 2) {
    return { heightAt: () => 0, offsetX, offsetZ };
  }

  const { cols, rows, values } = grid;
  const invW = 1 / meta.widthM;
  const invH = 1 / meta.heightM;

  function heightAt(x: number, z: number): number {
    const u = Math.max(0, Math.min(1, (x - offsetX) * invW + 0.5));
    const v = Math.max(0, Math.min(1, (z - offsetZ) * invH + 0.5));
    const fx = u * (cols - 1);
    const fz = v * (rows - 1);
    const c0 = Math.floor(fx);
    const r0 = Math.floor(fz);
    const c1 = Math.min(cols - 1, c0 + 1);
    const r1 = Math.min(rows - 1, r0 + 1);
    const tx = fx - c0;
    const tz = fz - r0;

    const h00 = values[r0 * cols + c0];
    const h10 = values[r0 * cols + c1];
    const h01 = values[r1 * cols + c0];
    const h11 = values[r1 * cols + c1];

    const h0 = h00 + (h10 - h00) * tx;
    const h1 = h01 + (h11 - h01) * tx;
    return h0 + (h1 - h0) * tz;
  }

  return { heightAt, offsetX, offsetZ };
}
