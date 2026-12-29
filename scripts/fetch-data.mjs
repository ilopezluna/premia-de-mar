import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/world');

// Wider 4.2 x 3.3 km coastal panorama including Premià de Dalt hills & neighboring coastline
const BOUNDS = {
  centerLat: 41.4912,
  centerLon: 2.3578,
  south: 41.4775,
  north: 41.5075,
  west: 2.3330,
  east: 2.3820,
};

const COS_LAT = Math.cos((BOUNDS.centerLat * Math.PI) / 180);
const M_PER_DEG = 111320;

function project(lat, lon) {
  const x = Math.round((lon - BOUNDS.centerLon) * COS_LAT * M_PER_DEG * 10) / 10;
  const z = Math.round(-(lat - BOUNDS.centerLat) * M_PER_DEG * 10) / 10;
  return [x, z];
}

function unproject(x, z) {
  const lon = BOUNDS.centerLon + x / (COS_LAT * M_PER_DEG);
  const lat = BOUNDS.centerLat - z / M_PER_DEG;
  return [lat, lon];
}

// Minimal pure-JS PNG decoder for 8-bit RGB/RGBA Terrarium elevation tiles
function decodePng(buf) {
  let offset = 8; // skip PNG signature
  let width = 0;
  let height = 0;
  let colorType = 2;
  const idatChunks = [];

  while (offset < buf.length) {
    const len = buf.readUInt32BE(offset);
    const type = buf.toString('ascii', offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + len);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === 'IDAT') {
      idatChunks.push(data);
    } else if (type === 'IEND') {
      break;
    }
    offset += 12 + len;
  }

  const bpp = colorType === 6 ? 4 : 3;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const out = Buffer.alloc(height * stride);

  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const rowStart = y * (stride + 1) + 1;
    const outStart = y * stride;
    for (let i = 0; i < stride; i++) {
      const x = raw[rowStart + i];
      const a = i >= bpp ? out[outStart + i - bpp] : 0;
      const b = y > 0 ? out[outStart - stride + i] : 0;
      const c = i >= bpp && y > 0 ? out[outStart - stride + i - bpp] : 0;
      let val = x;
      if (filter === 1) val = (x + a) & 255;
      else if (filter === 2) val = (x + b) & 255;
      else if (filter === 3) val = (x + ((a + b) >> 1)) & 255;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        const pr = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
        val = (x + pr) & 255;
      }
      out[outStart + i] = val;
    }
  }
  return { width, height, bpp, data: out };
}

function latLonToTile(lat, lon, zoom) {
  const n = 2 ** zoom;
  const x = ((lon + 180) / 360) * n;
  const latRad = (lat * Math.PI) / 180;
  const y = ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n;
  return { tx: Math.floor(x), ty: Math.floor(y), fx: x - Math.floor(x), fy: y - Math.floor(y) };
}

async function fetchElevationGrid(widthM, heightM) {
  const zoom = 14;
  const nw = latLonToTile(BOUNDS.north, BOUNDS.west, zoom);
  const se = latLonToTile(BOUNDS.south, BOUNDS.east, zoom);
  const tiles = new Map();

  for (let ty = nw.ty; ty <= se.ty; ty++) {
    for (let tx = nw.tx; tx <= se.tx; tx++) {
      const url = `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${zoom}/${tx}/${ty}.png`;
      console.log('Fetching Terrarium DEM tile:', zoom, tx, ty);
      const res = await fetch(url);
      if (!res.ok) throw new Error(`Terrarium DEM failed: ${res.status}`);
      const png = decodePng(Buffer.from(await res.arrayBuffer()));
      tiles.set(`${tx},${ty}`, png);
    }
  }

  const cols = 100;
  const rows = 84;
  const values = [];

  for (let r = 0; r < rows; r++) {
    const v = r / (rows - 1);
    const z = (v - 0.5) * heightM;
    for (let c = 0; c < cols; c++) {
      const u = c / (cols - 1);
      const x = (u - 0.5) * widthM;
      const [lat, lon] = unproject(x, z);
      const t = latLonToTile(lat, lon, zoom);
      const png = tiles.get(`${t.tx},${t.ty}`);
      if (!png) {
        values.push(0);
        continue;
      }
      const px = Math.min(png.width - 1, Math.max(0, Math.floor(t.fx * png.width)));
      const py = Math.min(png.height - 1, Math.max(0, Math.floor(t.fy * png.height)));
      const idx = (py * png.width + px) * png.bpp;
      const R = png.data[idx];
      const G = png.data[idx + 1];
      const B = png.data[idx + 2];
      const elev = R * 256 + G + B / 256 - 32768;
      // Clamp underwater / tiny noise cleanly to 0
      values.push(Math.max(0, Math.round(elev * 10) / 10));
    }
  }

  // Light 3x3 box smoothing so DEM steps are silky smooth
  const smooth = [...values];
  for (let r = 1; r < rows - 1; r++) {
    for (let c = 1; c < cols - 1; c++) {
      let sum = 0;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          sum += values[(r + dr) * cols + (c + dc)];
        }
      }
      const avg = sum / 9;
      smooth[r * cols + c] = values[r * cols + c] <= 0.2 ? 0 : Math.round(avg * 10) / 10;
    }
  }

  const maxElev = Math.max(...smooth);
  console.log(`Built ${cols}x${rows} DEM grid (0m to ${maxElev}m)`);
  return { cols, rows, values: smooth };
}

function estimateHeight(tags) {
  if (tags.height) {
    const parsed = parseFloat(String(tags.height).replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 1.5 && parsed < 120) return Math.round(parsed * 10) / 10;
  }
  if (tags['building:levels']) {
    const levels = parseFloat(String(tags['building:levels']));
    if (Number.isFinite(levels) && levels > 0 && levels < 40) {
      return Math.round((levels * 3.15 + 1.0) * 10) / 10;
    }
  }
  const type = tags.building || 'yes';
  if (type === 'church' || type === 'cathedral') return 18;
  if (type === 'apartments') return 14.2;
  if (type === 'house' || type === 'detached' || type === 'semidetached_house' || type === 'terrace') return 7.4;
  if (type === 'industrial' || type === 'warehouse') return 8.2;
  if (type === 'retail' || type === 'commercial') return 6.2;
  if (type === 'school' || type === 'public' || type === 'civic') return 10.5;
  if (type === 'garage' || type === 'shed' || type === 'hut') return 3.2;
  return 10.2;
}

function buildingKind(tags) {
  const b = tags.building || 'yes';
  if (b === 'church' || tags.amenity === 'place_of_worship') return 'church';
  if (b === 'industrial' || b === 'warehouse') return 'industrial';
  if (b === 'retail' || b === 'commercial' || tags.shop) return 'commercial';
  if (b === 'public' || b === 'civic' || b === 'school' || tags.amenity === 'townhall') return 'civic';
  if (b === 'house' || b === 'terrace' || b === 'detached' || b === 'semidetached_house') return 'house';
  return 'residential';
}

function centroid(ring) {
  let sx = 0;
  let sz = 0;
  for (const [x, z] of ring) {
    sx += x;
    sz += z;
  }
  const n = ring.length || 1;
  return [Math.round((sx / n) * 10) / 10, Math.round((sz / n) * 10) / 10];
}

async function fetchOrthophoto() {
  const widthM = (BOUNDS.east - BOUNDS.west) * COS_LAT * M_PER_DEG;
  const heightM = (BOUNDS.north - BOUNDS.south) * M_PER_DEG;
  const pxW = 3200;
  const pxH = Math.round((pxW * heightM) / widthM);

  const url =
    'https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms' +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent` +
    `&STYLES=&SRS=EPSG:4326&BBOX=${BOUNDS.west},${BOUNDS.south},${BOUNDS.east},${BOUNDS.north}` +
    `&WIDTH=${pxW}&HEIGHT=${pxH}&FORMAT=image/jpeg`;

  console.log('Fetching hi-res ICGC orthophoto...', pxW, 'x', pxH);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`ICGC WMS failed: ${res.status} ${res.statusText}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(path.join(OUT_DIR, 'ortho.jpg'), buf);
  console.log(`Saved ortho.jpg (${Math.round(buf.length / 1024)} KB)`);
  return { widthM: Math.round(widthM * 10) / 10, heightM: Math.round(heightM * 10) / 10 };
}

async function fetchOsm() {
  const bbox = `${BOUNDS.south},${BOUNDS.west},${BOUNDS.north},${BOUNDS.east}`;
  const query = `
[out:json][timeout:60];
(
  way["building"](${bbox});
  way["highway"~"primary|secondary|tertiary|residential|pedestrian|living_street|unclassified|service|footway|cycleway"](${bbox});
  way["railway"="rail"](${bbox});
  way["man_made"~"pier|breakwater"](${bbox});
  way["natural"~"beach|water|wood|scrub"](${bbox});
  way["leisure"~"park|garden|pitch|marina"](${bbox});
  way["landuse"~"grass|forest|meadow|recreation_ground|orchard"](${bbox});
  node["natural"="tree"](${bbox});
);
out body;
>;
out skel qt;
`;

  const endpoints = [
    'https://overpass-api.de/api/interpreter',
    'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
    'https://overpass.kumi.systems/api/interpreter',
  ];

  let data = null;
  for (const endpoint of endpoints) {
    try {
      console.log('Querying Overpass:', endpoint);
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
          'User-Agent': 'PremiaDeMar3DAtlas/0.2 (+https://github.com/ilopezluna/premia-de-mar)',
        },
        body: 'data=' + encodeURIComponent(query),
      });
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
      data = await res.json();
      break;
    } catch (err) {
      console.warn(`Overpass ${endpoint} failed:`, err.message);
    }
  }
  if (!data) throw new Error('All Overpass endpoints failed');

  const nodes = new Map();
  const trees = [];
  for (const el of data.elements) {
    if (el.type === 'node') {
      const pt = project(el.lat, el.lon);
      nodes.set(el.id, pt);
      if (el.tags?.natural === 'tree') {
        trees.push(pt);
      }
    }
  }

  const buildings = [];
  const roads = [];
  const rails = [];
  const piers = [];
  const greens = [];
  const beaches = [];
  const streetMap = new Map();

  for (const el of data.elements) {
    if (el.type !== 'way' || !el.nodes || !el.tags) continue;
    const pts = el.nodes.map((id) => nodes.get(id)).filter(Boolean);
    if (pts.length < 2) continue;

    if (el.tags.building && pts.length >= 4) {
      const ring = pts.slice(0, -1);
      if (ring.length >= 3) {
        const entry = {
          p: ring,
          h: estimateHeight(el.tags),
          k: buildingKind(el.tags),
        };
        if (el.tags.name) entry.n = el.tags.name;
        if (el.tags['roof:shape'] === 'gabled' || el.tags['roof:shape'] === 'hipped') {
          entry.r = el.tags['roof:shape'];
        }
        buildings.push(entry);
      }
      continue;
    }

    if (el.tags.highway) {
      const hw = el.tags.highway;
      const major = ['primary', 'secondary', 'tertiary'].includes(hw);
      const ped = ['pedestrian', 'footway', 'cycleway', 'living_street'].includes(hw);
      roads.push({
        p: pts,
        w: major ? 10.5 : ped ? 3.8 : 6.8,
        t: major ? 'major' : ped ? 'ped' : 'street',
      });
      if (el.tags.name) {
        const cur = streetMap.get(el.tags.name) || { sx: 0, sz: 0, n: 0 };
        for (const [x, z] of pts) {
          cur.sx += x;
          cur.sz += z;
          cur.n += 1;
        }
        streetMap.set(el.tags.name, cur);
      }
      continue;
    }

    if (el.tags.railway === 'rail') {
      rails.push(pts);
      continue;
    }

    if (el.tags.man_made === 'pier') {
      piers.push(pts);
      continue;
    }

    if (
      el.tags.leisure === 'park' ||
      el.tags.leisure === 'garden' ||
      el.tags.natural === 'wood' ||
      el.tags.natural === 'scrub' ||
      el.tags.landuse === 'grass' ||
      el.tags.landuse === 'forest' ||
      el.tags.landuse === 'meadow' ||
      el.tags.landuse === 'recreation_ground' ||
      el.tags.landuse === 'orchard'
    ) {
      if (pts.length >= 4) greens.push(pts.slice(0, -1));
      continue;
    }

    if (el.tags.natural === 'beach' && pts.length >= 4) {
      beaches.push(pts.slice(0, -1));
    }
  }

  const streets = [...streetMap.entries()]
    .map(([name, acc]) => ({
      name,
      x: Math.round((acc.sx / acc.n) * 10) / 10,
      z: Math.round((acc.sz / acc.n) * 10) / 10,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'ca'));

  // Scatter dense realistic trees inside every park, garden, and hillside woodland polygon
  function pointInPoly(px, pz, ring) {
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

  const parkTrees = [...trees];
  for (const poly of greens) {
    const [cx, cz] = centroid(poly);
    parkTrees.push([cx, cz]);
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const step = 18;
    for (let x = minX + 6; x < maxX - 4; x += step) {
      for (let z = minZ + 6; z < maxZ - 4; z += step) {
        if (parkTrees.length >= 2400) break;
        const jx = x + (((Math.sin(x * 12.9 + z * 78.2) * 43758.5) % 1) * 8);
        const jz = z + (((Math.sin(z * 19.3 + x * 41.7) * 23421.6) % 1) * 8);
        if (pointInPoly(jx, jz, poly)) {
          parkTrees.push([Math.round(jx * 10) / 10, Math.round(jz * 10) / 10]);
        }
      }
      if (parkTrees.length >= 2400) break;
    }
  }

  console.log(
    `Parsed ${buildings.length} buildings, ${roads.length} roads, ${rails.length} rails, ${piers.length} piers, ${streets.length} named streets, ${parkTrees.length} trees`,
  );

  return { buildings, roads, rails, piers, greens, beaches, trees: parkTrees, streets };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const orthoMeta = await fetchOrthophoto();
  const [elevation, osm] = await Promise.all([
    fetchElevationGrid(orthoMeta.widthM, orthoMeta.heightM),
    fetchOsm(),
  ]);

  const world = {
    meta: {
      ...BOUNDS,
      ...orthoMeta,
      generatedAt: new Date().toISOString(),
    },
    elevation,
    ...osm,
  };

  const outPath = path.join(OUT_DIR, 'premia.json');
  const raw = JSON.stringify(world);
  await fs.writeFile(outPath, raw);
  console.log(`Saved premia.json (${Math.round(raw.length / 1024)} KB)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
