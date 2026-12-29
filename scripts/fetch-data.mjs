import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../public/world');

const BOUNDS = {
  centerLat: 41.4912,
  centerLon: 2.3578,
  south: 41.4825,
  north: 41.5005,
  west: 2.3435,
  east: 2.3725,
};

const COS_LAT = Math.cos((BOUNDS.centerLat * Math.PI) / 180);
const M_PER_DEG = 111320;

function project(lat, lon) {
  const x = Math.round((lon - BOUNDS.centerLon) * COS_LAT * M_PER_DEG * 10) / 10;
  const z = Math.round(-(lat - BOUNDS.centerLat) * M_PER_DEG * 10) / 10;
  return [x, z];
}

function estimateHeight(tags) {
  if (tags.height) {
    const parsed = parseFloat(String(tags.height).replace(',', '.'));
    if (Number.isFinite(parsed) && parsed > 1.5 && parsed < 120) return Math.round(parsed * 10) / 10;
  }
  if (tags['building:levels']) {
    const levels = parseFloat(String(tags['building:levels']));
    if (Number.isFinite(levels) && levels > 0 && levels < 40) {
      return Math.round((levels * 3.1 + 0.8) * 10) / 10;
    }
  }
  const type = tags.building || 'yes';
  if (type === 'church' || type === 'cathedral') return 18;
  if (type === 'apartments') return 13.5;
  if (type === 'house' || type === 'detached' || type === 'semidetached_house' || type === 'terrace') return 7.2;
  if (type === 'industrial' || type === 'warehouse') return 8.5;
  if (type === 'retail' || type === 'commercial') return 6.5;
  if (type === 'school' || type === 'public' || type === 'civic') return 10;
  if (type === 'garage' || type === 'shed' || type === 'hut') return 3.2;
  return 9.5;
}

function buildingKind(tags) {
  const b = tags.building || 'yes';
  if (b === 'church' || tags.amenity === 'place_of_worship') return 'church';
  if (b === 'industrial' || b === 'warehouse') return 'industrial';
  if (b === 'retail' || b === 'commercial' || tags.shop) return 'commercial';
  if (b === 'public' || b === 'civic' || b === 'school' || tags.amenity === 'townhall') return 'civic';
  if (b === 'house' || b === 'terrace' || b === 'detached') return 'house';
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
  const pxW = 2048;
  const pxH = Math.round((pxW * heightM) / widthM);

  const url =
    'https://geoserveis.icgc.cat/servei/catalunya/orto-territorial/wms' +
    `?SERVICE=WMS&VERSION=1.1.1&REQUEST=GetMap&LAYERS=ortofoto_color_vigent` +
    `&STYLES=&SRS=EPSG:4326&BBOX=${BOUNDS.west},${BOUNDS.south},${BOUNDS.east},${BOUNDS.north}` +
    `&WIDTH=${pxW}&HEIGHT=${pxH}&FORMAT=image/jpeg`;

  console.log('Fetching ICGC orthophoto...', pxW, 'x', pxH);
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
  way["natural"~"beach|water|coastline"](${bbox});
  way["leisure"~"park|garden|pitch|marina"](${bbox});
  way["landuse"~"grass|forest|meadow|recreation_ground"](${bbox});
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
          'User-Agent': 'PremiaDeMar3DAtlas/0.1 (+https://github.com/premia-de-mar-3d)',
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
        w: major ? 10 : ped ? 3.5 : 6.5,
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

    if (
      el.tags.leisure === 'park' ||
      el.tags.leisure === 'garden' ||
      el.tags.landuse === 'grass' ||
      el.tags.landuse === 'forest' ||
      el.tags.landuse === 'meadow' ||
      el.tags.landuse === 'recreation_ground'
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

  // Add synthetic trees inside parks if OSM tree count is sparse
  const parkTrees = [...trees];
  for (const poly of greens) {
    const [cx, cz] = centroid(poly);
    parkTrees.push([cx, cz]);
  }

  console.log(
    `Parsed ${buildings.length} buildings, ${roads.length} roads, ${streets.length} named streets, ${parkTrees.length} trees`,
  );

  return { buildings, roads, rails, greens, beaches, trees: parkTrees, streets };
}

async function main() {
  await fs.mkdir(OUT_DIR, { recursive: true });
  const [orthoMeta, osm] = await Promise.all([fetchOrthophoto(), fetchOsm()]);

  const world = {
    meta: {
      ...BOUNDS,
      ...orthoMeta,
      generatedAt: new Date().toISOString(),
    },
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
