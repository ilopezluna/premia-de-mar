import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORLD_JSON = path.resolve(__dirname, '../public/world/premia.json');

const CENTER_LAT = 41.4912;
const CENTER_LON = 2.3578;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);
const M_PER_DEG = 111320;

const CSS_COLORS = {
  white: '#f2f0ea',
  beige: '#dfd3bc',
  cream: '#efe4c8',
  yellow: '#e6c97a',
  orange: '#d9935f',
  red: '#b55b4b',
  brown: '#8f6850',
  grey: '#a8a8a6',
  gray: '#a8a8a6',
  lightgrey: '#cccbc8',
  darkgrey: '#767675',
  black: '#444444',
  blue: '#7a9ab5',
  green: '#849e82',
  pink: '#d9aba3',
  ochre: '#cf9e57',
  terracotta: '#b86c52',
};

const MATERIAL_COLORS = {
  brick: '#b86b52',
  stone: '#c9bfa8',
  concrete: '#bab8b2',
  plaster: '#ece6da',
  stucco: '#ece6da',
  glass: '#7b93a3',
  metal: '#9da3a8',
  wood: '#9c7450',
};

function parseOsmWallColor(tags) {
  const raw = (tags['building:colour'] || '').trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(raw)) return raw;
  if (/^#[0-9a-f]{3}$/.test(raw)) {
    return `#${raw[1]}${raw[1]}${raw[2]}${raw[2]}${raw[3]}${raw[3]}`;
  }
  if (CSS_COLORS[raw]) return CSS_COLORS[raw];
  const mat = (tags['building:material'] || '').trim().toLowerCase();
  if (MATERIAL_COLORS[mat]) return MATERIAL_COLORS[mat];
  return null;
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

async function main() {
  const osmPath = process.argv[2];
  if (!osmPath) {
    console.error('Usage: node scripts/apply-osm-finishes.mjs <osm-finishes.json>');
    process.exit(1);
  }

  const [osmRaw, worldRaw] = await Promise.all([
    fs.readFile(osmPath, 'utf8'),
    fs.readFile(WORLD_JSON, 'utf8'),
  ]);
  const osm = JSON.parse(osmRaw);
  const world = JSON.parse(worldRaw);

  // Precompute centroids
  const centroids = world.buildings.map((b) => {
    let sx = 0;
    let sz = 0;
    for (const [x, z] of b.p) {
      sx += x;
      sz += z;
    }
    return [sx / b.p.length, sz / b.p.length];
  });

  let matched = 0;
  for (const el of osm.elements || []) {
    if (!el.center || !el.tags) continue;
    const wc = parseOsmWallColor(el.tags);
    if (!wc) continue;
    const lx = (el.center.lon - CENTER_LON) * COS_LAT * M_PER_DEG;
    const lz = -(el.center.lat - CENTER_LAT) * M_PER_DEG;

    let hitIdx = -1;
    let bestD = 12;
    for (let i = 0; i < world.buildings.length; i++) {
      const [cx, cz] = centroids[i];
      const d = Math.hypot(cx - lx, cz - lz);
      if (d > 25) continue;
      if (pointInRing(lx, lz, world.buildings[i].p)) {
        hitIdx = i;
        break;
      }
      if (d < bestD) {
        bestD = d;
        hitIdx = i;
      }
    }
    if (hitIdx >= 0) {
      world.buildings[hitIdx].wc = wc;
      matched++;
    }
  }

  await fs.writeFile(WORLD_JSON, JSON.stringify(world));
  console.log(`Applied real OSM building:colour / material to ${matched} buildings.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
