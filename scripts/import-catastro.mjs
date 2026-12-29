import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORLD_JSON = path.resolve(__dirname, '../public/world/premia.json');

const CENTER_LAT = 41.4912;
const CENTER_LON = 2.3578;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);
const M_PER_DEG = 111320;

// Exact ETRS89 / UTM Zone 31N (EPSG:25831) -> WGS84 (lat, lon) inverse Transverse Mercator
function utm31nToLatLon(easting, northing) {
  const a = 6378137.0;
  const e2 = 0.00669438;
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const k0 = 0.9996;
  const lon0 = (3 * Math.PI) / 180; // Zone 31 central meridian = 3 deg E

  const x = easting - 500000.0;
  const y = northing;
  const M = y / k0;
  const mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));

  const phi1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 ** 2) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);

  const sinP = Math.sin(phi1);
  const cosP = Math.cos(phi1);
  const tanP = Math.tan(phi1);
  const ep2 = e2 / (1 - e2);
  const N1 = a / Math.sqrt(1 - e2 * sinP * sinP);
  const T1 = tanP * tanP;
  const C1 = ep2 * cosP * cosP;
  const R1 = (a * (1 - e2)) / Math.pow(1 - e2 * sinP * sinP, 1.5);
  const D = x / (N1 * k0);

  const lat =
    phi1 -
    ((N1 * tanP) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * D ** 4) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * D ** 6) / 720);

  const lon =
    lon0 +
    (D -
      ((1 + 2 * T1 + C1) * D ** 3) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * D ** 5) / 120) /
      cosP;

  return [(lat * 180) / Math.PI, (lon * 180) / Math.PI];
}

function project(lat, lon) {
  return [
    Math.round((lon - CENTER_LON) * COS_LAT * M_PER_DEG * 10) / 10,
    Math.round(-(lat - CENTER_LAT) * M_PER_DEG * 10) / 10,
  ];
}

function ringArea(ring) {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, z1] = ring[i];
    const [x2, z2] = ring[(i + 1) % ring.length];
    a += x1 * z2 - x2 * z1;
  }
  return Math.abs(a) * 0.5;
}

function centroid(ring) {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of ring) {
    sx += x;
    sz += z;
  }
  return [sx / ring.length, sz / ring.length];
}

function mapUseToKind(use, floors) {
  if (!use) return floors <= 2 ? 'house' : 'residential';
  if (use.includes('industrial')) return 'industrial';
  if (use.includes('retail') || use.includes('office') || use.includes('commercial')) return 'commercial';
  if (use.includes('publicServices')) return 'civic';
  return floors <= 2 ? 'house' : 'residential';
}

async function main() {
  const zipPath = process.argv[2];
  if (!zipPath) {
    console.error('Usage: node scripts/import-catastro.mjs <path-to-A.ES.SDGC.BU.08171.zip>');
    process.exit(1);
  }

  console.log('Extracting Catastro GML files from', zipPath);
  const buildingGml = execFileSync('unzip', ['-p', zipPath, 'A.ES.SDGC.BU.08171.building.gml'], {
    maxBuffer: 80 * 1024 * 1024,
    encoding: 'latin1',
  });
  const partGml = execFileSync('unzip', ['-p', zipPath, 'A.ES.SDGC.BU.08171.buildingpart.gml'], {
    maxBuffer: 120 * 1024 * 1024,
    encoding: 'latin1',
  });

  // 1. Parse building currentUse by refcat (localId)
  const useByRefcat = new Map();
  const bRegex = /<bu-ext2d:Building\b[\s\S]*?<\/bu-ext2d:Building>/g;
  for (const m of buildingGml.matchAll(bRegex)) {
    const block = m[0];
    const idM = block.match(/<base:localId>([^<]+)<\/base:localId>/);
    const useM = block.match(/<bu-ext2d:currentUse>([^<]+)<\/bu-ext2d:currentUse>/);
    if (idM && useM) useByRefcat.set(idM[1].trim(), useM[1].trim());
  }
  console.log(`Parsed ${useByRefcat.size} Catastro building use records`);

  // 2. Parse every BuildingPart with exact polygon + numberOfFloorsAboveGround
  const catastroParts = [];
  const pRegex = /<bu-ext2d:BuildingPart\b[\s\S]*?<\/bu-ext2d:BuildingPart>/g;
  let skippedUnderground = 0;
  let skippedTiny = 0;

  for (const m of partGml.matchAll(pRegex)) {
    const block = m[0];
    const floorsM = block.match(/<bu-ext2d:numberOfFloorsAboveGround>(-?\d+)<\/bu-ext2d:numberOfFloorsAboveGround>/);
    const floors = floorsM ? parseInt(floorsM[1], 10) : 0;
    if (!Number.isFinite(floors) || floors <= 0) {
      skippedUnderground++;
      continue;
    }

    const posM = block.match(/<gml:exterior>[\s\S]*?<gml:posList[^>]*>([\s\S]*?)<\/gml:posList>/);
    if (!posM) continue;

    const nums = posM[1].trim().split(/\s+/).map(Number);
    if (nums.length < 8) continue;

    const ring = [];
    for (let i = 0; i < nums.length - 1; i += 2) {
      const [lat, lon] = utm31nToLatLon(nums[i], nums[i + 1]);
      ring.push(project(lat, lon));
    }
    // Drop closing duplicate vertex
    if (ring.length >= 4) {
      const first = ring[0];
      const last = ring[ring.length - 1];
      if (Math.hypot(first[0] - last[0], first[1] - last[1]) < 0.2) ring.pop();
    }
    if (ring.length < 3) continue;

    // Skip tiny sub-6 m² sheds/lightwells to keep geometry crisp and compact
    if (ringArea(ring) < 6) {
      skippedTiny++;
      continue;
    }

    const idM = block.match(/<base:localId>([^<_]+)/);
    const refcat = idM ? idM[1].trim() : '';
    const use = useByRefcat.get(refcat);
    const kind = mapUseToKind(use, floors);
    const height = Math.round((floors === 1 ? 3.4 : floors * 3.1 + 1.0) * 10) / 10;

    catastroParts.push({
      p: ring,
      h: height,
      k: kind,
    });
  }

  console.log(
    `Parsed ${catastroParts.length} Catastro building parts (skipped ${skippedUnderground} underground/0-floor, ${skippedTiny} <6m²)`,
  );

  // 3. Merge into premia.json: replace OSM buildings inside Premià de Mar's Catastro footprint with exact Catastro parts,
  //    while keeping OSM buildings in neighboring Premià de Dalt / Vilassar / El Masnou for seamless horizon context!
  const world = JSON.parse(await fs.readFile(WORLD_JSON, 'utf8'));

  // Build spatial grid (25m cells) of Catastro parts to quickly filter overlapping OSM buildings
  const cellSize = 25;
  const occupied = new Set();
  for (const part of catastroParts) {
    for (const [x, z] of part.p) {
      occupied.add(`${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`);
    }
  }

  const keptOsm = world.buildings.filter((b) => {
    const [cx, cz] = centroid(b.p);
    const gx = Math.floor(cx / cellSize);
    const gz = Math.floor(cz / cellSize);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        if (occupied.has(`${gx + dx},${gz + dz}`)) return false;
      }
    }
    return true;
  });

  world.buildings = [...catastroParts, ...keptOsm];
  world.meta.catastroIntegrated = true;
  world.meta.generatedAt = new Date().toISOString();

  const raw = JSON.stringify(world);
  await fs.writeFile(WORLD_JSON, raw);
  console.log(
    `Merged ${catastroParts.length} Catastro parts + ${keptOsm.length} surrounding OSM buildings = ${world.buildings.length} total (${Math.round(raw.length / 1024)} KB)`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
