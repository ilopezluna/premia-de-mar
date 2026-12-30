import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORLD_JSON = path.resolve(__dirname, '../public/world/premia.json');

const CENTER_LAT = 41.4912;
const CENTER_LON = 2.3578;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);
const M_PER_DEG = 111320;

// Forward WGS84 -> ETRS89 / UTM Zone 30N (EPSG:3042) matching IGN PNOA-LiDAR mdsn_e025
function latLonToUtm30n(latDeg, lonDeg) {
  const a = 6378137.0;
  const f = 1 / 298.257222101;
  const k0 = 0.9996;
  const e2 = 2 * f - f * f;
  const ep2 = e2 / (1 - e2);
  const lat = (latDeg * Math.PI) / 180;
  const lon = (lonDeg * Math.PI) / 180;
  const lon0 = (-3 * Math.PI) / 180;
  const sinL = Math.sin(lat);
  const cosL = Math.cos(lat);
  const tanL = Math.tan(lat);
  const N = a / Math.sqrt(1 - e2 * sinL * sinL);
  const T = tanL * tanL;
  const C = ep2 * cosL * cosL;
  const A = (lon - lon0) * cosL;
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * lat -
      ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * lat) +
      ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * lat) -
      ((35 * e2 ** 3) / 3072) * Math.sin(6 * lat));
  const x =
    500000 +
    k0 *
      N *
      (A +
        ((1 - T + C) * A ** 3) / 6 +
        ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120);
  const y =
    k0 *
    (M +
      N *
        tanL *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [x, y];
}

function localToUtm30n(lx, lz) {
  const lat = CENTER_LAT - lz / M_PER_DEG;
  const lon = CENTER_LON + lx / (M_PER_DEG * COS_LAT);
  return latLonToUtm30n(lat, lon);
}

function readInt16GeoTiff(buf) {
  const ifdOff = buf.readUInt32LE(4);
  const count = buf.readUInt16LE(ifdOff);
  const tags = {};
  for (let i = 0; i < count; i++) {
    const o = ifdOff + 2 + i * 12;
    const tag = buf.readUInt16LE(o);
    const n = buf.readUInt32LE(o + 4);
    const valOff = buf.readUInt32LE(o + 8);
    tags[tag] = { n, valOff, shortVal: buf.readUInt16LE(o + 8) };
  }

  const width = tags[256].shortVal;
  const height = tags[257].shortVal;
  const rowsPerStrip = tags[278].shortVal;
  const scaleX = buf.readDoubleLE(tags[33550].valOff);
  const scaleY = buf.readDoubleLE(tags[33550].valOff + 8);
  const originX = buf.readDoubleLE(tags[33922].valOff + 24);
  const originY = buf.readDoubleLE(tags[33922].valOff + 32);

  const grid = new Int16Array(width * height);
  for (let s = 0; s < tags[273].n; s++) {
    const off = buf.readUInt32LE(tags[273].valOff + s * 4);
    const r0 = s * rowsPerStrip;
    const rows = Math.min(rowsPerStrip, height - r0);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < width; c++) {
        grid[(r0 + r) * width + c] = buf.readInt16LE(off + (r * width + c) * 2);
      }
    }
  }

  return { width, height, scaleX, scaleY, originX, originY, grid };
}

function pointInRing(px, py, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

async function main() {
  const tifPath = process.argv[2];
  if (!tifPath) {
    console.error('Usage: node scripts/apply-lidar-heights.mjs <path-to-mdsn_e025.tif>');
    process.exit(1);
  }

  const [tifBuf, worldRaw] = await Promise.all([
    fs.readFile(tifPath),
    fs.readFile(WORLD_JSON, 'utf8'),
  ]);
  const raster = readInt16GeoTiff(tifBuf);
  const world = JSON.parse(worldRaw);

  let updated = 0;
  let fallback = 0;
  const churchLog = [];

  for (const b of world.buildings) {
    if (!b.p || b.p.length < 3) continue;

    const utmRing = b.p.map(([lx, lz]) => localToUtm30n(lx, lz));
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    let sumX = 0;
    let sumY = 0;
    for (const [ux, uy] of utmRing) {
      if (ux < minX) minX = ux;
      if (ux > maxX) maxX = ux;
      if (uy < minY) minY = uy;
      if (uy > maxY) maxY = uy;
      sumX += ux;
      sumY += uy;
    }

    const c0 = Math.max(0, Math.floor((minX - raster.originX) / raster.scaleX));
    const c1 = Math.min(raster.width - 1, Math.floor((maxX - raster.originX) / raster.scaleX));
    const r0 = Math.max(0, Math.floor((raster.originY - maxY) / raster.scaleY));
    const r1 = Math.min(raster.height - 1, Math.floor((raster.originY - minY) / raster.scaleY));

    const samples = [];
    for (let r = r0; r <= r1; r++) {
      const py = raster.originY - (r + 0.5) * raster.scaleY;
      for (let c = c0; c <= c1; c++) {
        const px = raster.originX + (c + 0.5) * raster.scaleX;
        if (!pointInRing(px, py, utmRing)) continue;
        const v = raster.grid[r * raster.width + c];
        if (v >= 2 && v <= 80) samples.push(v);
      }
    }

    // Fallback to centroid pixel for narrow footprints that slip between 2.5m grid centers
    if (samples.length === 0) {
      const cx = sumX / utmRing.length;
      const cy = sumY / utmRing.length;
      const cc = Math.floor((cx - raster.originX) / raster.scaleX);
      const rr = Math.floor((raster.originY - cy) / raster.scaleY);
      if (rr >= 0 && rr < raster.height && cc >= 0 && cc < raster.width) {
        const v = raster.grid[rr * raster.width + cc];
        if (v >= 2 && v <= 80) samples.push(v);
      }
    }

    const oldH = b.h;
    if (samples.length > 0) {
      samples.sort((a, bVal) => a - bVal);
      // 80th percentile avoids low roof-edge bleed while ignoring single-pixel antenna spikes
      const p80 = samples[Math.min(samples.length - 1, Math.floor(samples.length * 0.8))];
      b.h = p80;
      updated++;
    } else {
      fallback++;
    }

    const lx = b.p.reduce((s, p) => s + p[0], 0) / b.p.length;
    const lz = b.p.reduce((s, p) => s + p[1], 0) / b.p.length;
    if (Math.hypot(lx - -99, lz - 172) < 25 && b.k === 'civic') {
      churchLog.push({
        cx: +lx.toFixed(1),
        cz: +lz.toFixed(1),
        pts: b.p.length,
        oldH,
        newH: b.h,
        samples: samples.length,
      });
    }
  }

  await fs.writeFile(WORLD_JSON, JSON.stringify(world));
  console.log(`Updated ${updated} buildings with PNOA-LiDAR heights (${fallback} kept Catastro fallback).`);
  console.log('Church & civic parts near Sant Cristòfol:', churchLog);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
