import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WORLD_JSON = path.resolve(__dirname, '../public/world/premia.json');

const CENTER_LAT = 41.4912;
const CENTER_LON = 2.3578;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);
const M_PER_DEG = 111320;

function project(lat, lon) {
  return [
    Math.round((lon - CENTER_LON) * COS_LAT * M_PER_DEG * 10) / 10,
    Math.round(-(lat - CENTER_LAT) * M_PER_DEG * 10) / 10,
  ];
}

function shopCategory(tags) {
  if (tags.amenity === 'pharmacy') return 'pharmacy';
  if (tags.shop === 'bakery' || tags.shop === 'pastry') return 'bakery';
  if (tags.amenity === 'cafe' || tags.amenity === 'bar' || tags.amenity === 'restaurant') return 'cafe';
  if (tags.shop === 'supermarket' || tags.shop === 'convenience' || tags.shop === 'greengrocer') return 'market';
  if (tags.amenity === 'bank') return 'bank';
  return 'shop';
}

async function main() {
  const bbox = '41.4840,2.3450,41.4985,2.3690';
  const query = `
[out:json][timeout:45];
(
  node["shop"]["name"](${bbox});
  node["amenity"~"cafe|restaurant|bar|pharmacy|bank|post_office"](${bbox});
  node["highway"="bus_stop"](${bbox});
);
out body;
`;

  const res = await fetch('https://overpass-api.de/api/interpreter', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      'User-Agent': 'PremiaDeMar3DAtlas/0.5 (+https://github.com/ilopezluna/premia-de-mar)',
    },
    body: 'data=' + encodeURIComponent(query),
  });
  if (!res.ok) throw new Error(`Overpass failed: ${res.status}`);
  const data = await res.json();

  const shops = [];
  const busStops = [];

  for (const el of data.elements || []) {
    if (el.type !== 'node' || !el.tags) continue;
    const [x, z] = project(el.lat, el.lon);

    if (el.tags.highway === 'bus_stop') {
      busStops.push({ x, z, n: el.tags.name || 'Bus' });
      continue;
    }

    if (el.tags.name) {
      shops.push({
        x,
        z,
        n: el.tags.name,
        c: shopCategory(el.tags),
      });
    }
  }

  const world = JSON.parse(await fs.readFile(WORLD_JSON, 'utf8'));
  world.shops = shops;
  world.busStops = busStops;
  await fs.writeFile(WORLD_JSON, JSON.stringify(world));
  console.log(`Added ${shops.length} real OSM shops/amenities and ${busStops.length} bus stops to premia.json`);
  console.log('Sample shops:', shops.slice(0, 15).map((s) => `${s.n} (${s.c})`));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
