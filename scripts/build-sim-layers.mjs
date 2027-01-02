import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORLD_DIR = path.resolve(__dirname, '../public/world');
const WORLD_JSON = path.join(WORLD_DIR, 'premia.json');
const SIM_META_JSON = path.join(WORLD_DIR, 'sim-layers.json');
const SIM_BIN_GZ = path.join(WORLD_DIR, 'sim-layers.bin.gz');

const SIM_COLS = 1640;
const SIM_ROWS = 1332;
const TERRAIN_COLS = 256;
const TERRAIN_ROWS = 200;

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

function sampleBilinear(raster, x, y, clampMin = 0) {
  const fc = (x - raster.originX) / raster.scaleX - 0.5;
  const fr = (raster.originY - y) / raster.scaleY - 0.5;
  const c0 = Math.max(0, Math.min(raster.width - 1, Math.floor(fc)));
  const r0 = Math.max(0, Math.min(raster.height - 1, Math.floor(fr)));
  const c1 = Math.min(raster.width - 1, c0 + 1);
  const r1 = Math.min(raster.height - 1, r0 + 1);
  const tx = Math.max(0, Math.min(1, fc - c0));
  const ty = Math.max(0, Math.min(1, fr - r0));

  const v00 = Math.max(clampMin, raster.grid[r0 * raster.width + c0]);
  const v10 = Math.max(clampMin, raster.grid[r0 * raster.width + c1]);
  const v01 = Math.max(clampMin, raster.grid[r1 * raster.width + c0]);
  const v11 = Math.max(clampMin, raster.grid[r1 * raster.width + c1]);
  const top = v00 * (1 - tx) + v10 * tx;
  const bot = v01 * (1 - tx) + v11 * tx;
  return top * (1 - ty) + bot * ty;
}

function pointInRing(px, pz, ring) {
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

function distToSegmentSq(px, pz, x1, z1, x2, z2) {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - x1) * dx + (pz - z1) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cz = z1 + t * dz;
  return (px - cx) * (px - cx) + (pz - cz) * (pz - cz);
}

async function main() {
  const mdtPath = process.argv[2];
  const vegPath = process.argv[3];
  const waterwaysPath = process.argv[4];
  if (!mdtPath || !vegPath) {
    console.error('Usage: node scripts/build-sim-layers.mjs <mdt_2m.tif> <mdsn_v025.tif> [osm-waterways.json]');
    process.exit(1);
  }

  const [mdtBuf, vegBuf, worldRaw, waterwaysRaw] = await Promise.all([
    fs.readFile(mdtPath),
    fs.readFile(vegPath),
    fs.readFile(WORLD_JSON, 'utf8'),
    waterwaysPath ? fs.readFile(waterwaysPath, 'utf8') : Promise.resolve(null),
  ]);

  const mdt = readInt16GeoTiff(mdtBuf);
  const veg = readInt16GeoTiff(vegBuf);
  const world = JSON.parse(worldRaw);
  const meta = world.meta;

  const cosLat = Math.cos((meta.centerLat * Math.PI) / 180);
  const mPerDeg = 111320;
  const offsetX = ((meta.west + meta.east) * 0.5 - meta.centerLon) * cosLat * mPerDeg;
  const offsetZ = -((meta.south + meta.north) * 0.5 - meta.centerLat) * mPerDeg;

  // 1. Build 5m simulation layers (hydro-conditioned mdtDm, vegM, mask)
  const N = SIM_COLS * SIM_ROWS;
  const rawElev = new Float32Array(N);
  const mdtDm = new Int16Array(N);
  const vegM = new Uint8Array(N);
  const mask = new Uint8Array(N);

  const cellW = meta.widthM / SIM_COLS;
  const cellH = meta.heightM / SIM_ROWS;
  const minX = offsetX - meta.widthM * 0.5;
  const minZ = offsetZ - meta.heightM * 0.5;

  let vegCells = 0;
  let seaCells = 0;
  for (let r = 0; r < SIM_ROWS; r++) {
    const lat = meta.north - ((r + 0.5) / SIM_ROWS) * (meta.north - meta.south);
    for (let c = 0; c < SIM_COLS; c++) {
      const lon = meta.west + ((c + 0.5) / SIM_COLS) * (meta.east - meta.west);
      const idx = r * SIM_COLS + c;

      const elev = sampleBilinear(mdt, lon, lat, 0);
      rawElev[idx] = elev;
      if (elev <= 0.15) {
        mask[idx] |= 2; // bit 1 = sea/water
        seaCells++;
      }

      const [ux, uy] = latLonToUtm30n(lat, lon);
      const vh = Math.round(sampleBilinear(veg, ux, uy, 0));
      if (vh > 0 && elev > 0.3) {
        vegM[idx] = Math.min(255, vh);
        vegCells++;
      }
    }
  }

  // Smooth 1m integer terraces of IGN mdt_2m.tif into continuous decimeter slopes on land (20 passes at 2.5m matches 6 passes at 5m)
  let smoothElev = new Float32Array(rawElev);
  for (let pass = 0; pass < 20; pass++) {
    const next = new Float32Array(smoothElev);
    for (let r = 1; r < SIM_ROWS - 1; r++) {
      const ro = r * SIM_COLS;
      for (let c = 1; c < SIM_COLS - 1; c++) {
        const i = ro + c;
        if ((mask[i] & 2) !== 0) continue;
        // Gentle 5-point smoothing removes artificial 45m flat integer terraces while preserving valleys
        next[i] =
          smoothElev[i] * 0.4 +
          (smoothElev[i - 1] + smoothElev[i + 1] + smoothElev[i - SIM_COLS] + smoothElev[i + SIM_COLS]) * 0.15;
      }
    }
    smoothElev = next;
  }
  for (let i = 0; i < N; i++) {
    mdtDm[i] = (mask[i] & 2) !== 0 ? 0 : Math.max(1, Math.round(smoothElev[i] * 10));
  }

  // Carve real OSM waterways (Riera de Premià, Torrent de ca l'Amell, Riera dels Bous, etc.) and railway underpasses
  let waterwayCells = 0;
  let underpassCells = 0;
  if (waterwaysRaw) {
    const ww = JSON.parse(waterwaysRaw);
    const nodes = new Map();
    for (const el of ww.elements || []) {
      if (el.type === 'node') {
        const lx = (el.lon - meta.centerLon) * cosLat * mPerDeg;
        const lz = -(el.lat - meta.centerLat) * mPerDeg;
        nodes.set(el.id, [lx, lz]);
      }
    }
    const carvePolyline = (pts, halfW, bit, carveDm) => {
      const r2 = halfW * halfW;
      let count = 0;
      for (let i = 0; i < pts.length - 1; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[i + 1];
        const c0 = Math.max(0, Math.floor((Math.min(x1, x2) - halfW - minX) / cellW));
        const c1 = Math.min(SIM_COLS - 1, Math.floor((Math.max(x1, x2) + halfW - minX) / cellW));
        const r0 = Math.max(0, Math.floor((Math.min(z1, z2) - halfW - minZ) / cellH));
        const r1 = Math.min(SIM_ROWS - 1, Math.floor((Math.max(z1, z2) + halfW - minZ) / cellH));
        for (let r = r0; r <= r1; r++) {
          const pz = minZ + (r + 0.5) * cellH;
          for (let c = c0; c <= c1; c++) {
            const px = minX + (c + 0.5) * cellW;
            if (distToSegmentSq(px, pz, x1, z1, x2, z2) <= r2) {
              const idx = r * SIM_COLS + c;
              if ((mask[idx] & 2) !== 0) continue;
              if ((mask[idx] & bit) === 0) {
                mask[idx] |= bit;
                mdtDm[idx] = Math.max(1, mdtDm[idx] - carveDm);
                count++;
              }
            }
          }
        }
      }
      return count;
    };

    for (const el of ww.elements || []) {
      if (el.type !== 'way' || !el.nodes || el.nodes.length < 2) continue;
      const pts = el.nodes.map((id) => nodes.get(id)).filter(Boolean);
      if (pts.length < 2) continue;
      if (el.tags?.waterway) {
        waterwayCells += carvePolyline(pts, 6.0, 8, 8); // bit 3 = waterway, carve 0.8m bed
      }
      if (el.tags?.tunnel === 'yes' && el.tags?.highway) {
        underpassCells += carvePolyline(pts, 4.5, 16, 15); // bit 4 = underpass, carve 1.5m depression
      }
    }
  }

  // Rasterize all 10,637 real Catastro + OSM building polygons onto bit 0 (2x2 sub-cell + guaranteed centroid)
  let bldgCells = 0;
  const markBldgCell = (r, c) => {
    const idx = r * SIM_COLS + c;
    // Clear sea bit on real harbor/marina buildings so they act as land barriers, never open sea
    mask[idx] &= ~2;
    if ((mask[idx] & 1) === 0) {
      mask[idx] |= 1; // bit 0 = building barrier
      bldgCells++;
    }
  };
  for (const b of world.buildings) {
    if (!b.p || b.p.length < 3) continue;
    let bMinX = Infinity;
    let bMaxX = -Infinity;
    let bMinZ = Infinity;
    let bMaxZ = -Infinity;
    let sumX = 0;
    let sumZ = 0;
    for (const [x, z] of b.p) {
      if (x < bMinX) bMinX = x;
      if (x > bMaxX) bMaxX = x;
      if (z < bMinZ) bMinZ = z;
      if (z > bMaxZ) bMaxZ = z;
      sumX += x;
      sumZ += z;
    }
    const c0 = Math.max(0, Math.floor((bMinX - minX) / cellW));
    const c1 = Math.min(SIM_COLS - 1, Math.floor((bMaxX - minX) / cellW));
    const r0 = Math.max(0, Math.floor((bMinZ - minZ) / cellH));
    const r1 = Math.min(SIM_ROWS - 1, Math.floor((bMaxZ - minZ) / cellH));
    for (let r = r0; r <= r1; r++) {
      const pz = minZ + (r + 0.5) * cellH;
      for (let c = c0; c <= c1; c++) {
        const px = minX + (c + 0.5) * cellW;
        if (pointInRing(px, pz, b.p)) {
          markBldgCell(r, c);
        }
      }
    }
    // Guarantee every building centroid is marked even for sub-2.5m narrow cases de cos
    const cc = Math.max(0, Math.min(SIM_COLS - 1, Math.floor((sumX / b.p.length - minX) / cellW)));
    const rc = Math.max(0, Math.min(SIM_ROWS - 1, Math.floor((sumZ / b.p.length - minZ) / cellH)));
    markBldgCell(rc, cc);
  }

  // Rasterize all 1,517 real OSM roads onto bit 2 (impervious street / firebreak)
  let roadCells = 0;
  for (const road of world.roads || []) {
    const pts = road.p;
    if (!pts || pts.length < 2) continue;
    const halfW = Math.max(2.5, (road.w || 6) * 0.5);
    const r2 = halfW * halfW;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const c0 = Math.max(0, Math.floor((Math.min(x1, x2) - halfW - minX) / cellW));
      const c1 = Math.min(SIM_COLS - 1, Math.floor((Math.max(x1, x2) + halfW - minX) / cellW));
      const r0 = Math.max(0, Math.floor((Math.min(z1, z2) - halfW - minZ) / cellH));
      const r1 = Math.min(SIM_ROWS - 1, Math.floor((Math.max(z1, z2) + halfW - minZ) / cellH));
      for (let r = r0; r <= r1; r++) {
        const pz = minZ + (r + 0.5) * cellH;
        for (let c = c0; c <= c1; c++) {
          const px = minX + (c + 0.5) * cellW;
          if (distToSegmentSq(px, pz, x1, z1, x2, z2) <= r2) {
            const idx = r * SIM_COLS + c;
            if ((mask[idx] & 4) === 0) {
              mask[idx] |= 4; // bit 2 = road/street
              roadCells++;
            }
          }
        }
      }
    }
  }

  // Pack binary buffer: [mdtDm (Int16, 2N)] [vegM (Uint8, N)] [mask (Uint8, N)] and gzip-compress for fast web delivery
  const outBuf = Buffer.allocUnsafe(N * 4);
  Buffer.from(mdtDm.buffer, mdtDm.byteOffset, mdtDm.byteLength).copy(outBuf, 0);
  Buffer.from(vegM.buffer, vegM.byteOffset, vegM.byteLength).copy(outBuf, N * 2);
  Buffer.from(mask.buffer, mask.byteOffset, mask.byteLength).copy(outBuf, N * 3);

  const gzBuf = gzipSync(outBuf, { level: 9 });
  await fs.writeFile(SIM_BIN_GZ, gzBuf);
  await fs.rm(path.join(WORLD_DIR, 'sim-layers.bin'), { force: true });
  await fs.writeFile(
    SIM_META_JSON,
    JSON.stringify(
      {
        cols: SIM_COLS,
        rows: SIM_ROWS,
        cellWidthM: +cellW.toFixed(3),
        cellHeightM: +cellH.toFixed(3),
        offsetX: +offsetX.toFixed(2),
        offsetZ: +offsetZ.toFixed(2),
        widthM: meta.widthM,
        heightM: meta.heightM,
        file: 'sim-layers.bin.gz',
        compressed: 'gzip',
        sources: {
          mdt: 'IGN PNOA-LiDAR Elevacion4258_2 (2m MDT)',
          vegetation: 'IGN PNOA-LiDAR mdsn_v025 (2.5m normalized vegetation height)',
          buildings: 'Catastro INSPIRE 08171 + OSM',
          roads: 'OpenStreetMap',
        },
        stats: { bldgCells, roadCells, vegCells, seaCells, waterwayCells, underpassCells },
      },
      null,
      2,
    ),
  );

  // 2. Upgrade world.elevation in premia.json from coarse 42m DEM to crisp 256x200 PNOA-LiDAR MDT
  const elevValues = new Array(TERRAIN_COLS * TERRAIN_ROWS);
  for (let r = 0; r < TERRAIN_ROWS; r++) {
    const lat = meta.north - (r / (TERRAIN_ROWS - 1)) * (meta.north - meta.south);
    for (let c = 0; c < TERRAIN_COLS; c++) {
      const lon = meta.west + (c / (TERRAIN_COLS - 1)) * (meta.east - meta.west);
      elevValues[r * TERRAIN_COLS + c] = Math.round(sampleBilinear(mdt, lon, lat, 0) * 10) / 10;
    }
  }
  world.elevation = { cols: TERRAIN_COLS, rows: TERRAIN_ROWS, values: elevValues };
  await fs.writeFile(WORLD_JSON, JSON.stringify(world));

  console.log(
    `Generated sim-layers.bin.gz (${(gzBuf.length / 1024).toFixed(0)} KB gz / ${(outBuf.length / 1024).toFixed(0)} KB raw, ${SIM_COLS}x${SIM_ROWS} @ ~${cellW.toFixed(1)}m):`,
    { bldgCells, roadCells, vegCells, seaCells, waterwayCells, underpassCells },
  );
  console.log(`Upgraded premia.json terrain elevation grid to ${TERRAIN_COLS}x${TERRAIN_ROWS} PNOA-LiDAR MDT.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
