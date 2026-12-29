import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SKY_DIR = path.resolve(__dirname, '../public/textures/skies');
const UA = 'PremiaDeMar3DAtlas/0.4 (+https://github.com/ilopezluna/premia-de-mar)';

// Real 360-degree photographic CC0 skies from Poly Haven (same skies used by buer.wittek.dev)
const SKIES = [
  { key: 'sky_day', id: 'kloofendal_48d_partly_cloudy_puresky' },
  { key: 'sky_golden', id: 'qwantani_sunset_puresky' },
  { key: 'sky_blue', id: 'qwantani_dusk_2_puresky' },
];

async function main() {
  await fs.mkdir(SKY_DIR, { recursive: true });
  for (const sky of SKIES) {
    const metaRes = await fetch(`https://api.polyhaven.com/files/${sky.id}`, {
      headers: { 'User-Agent': UA },
    });
    if (!metaRes.ok) throw new Error(`Poly Haven sky ${sky.id} failed: ${metaRes.status}`);
    const data = await metaRes.json();
    const url = data.tonemapped?.url;
    if (!url) throw new Error(`No tonemapped JPG for ${sky.id}`);
    console.log(`Downloading ${sky.key} (${sky.id})...`);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`Download failed: ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const dest = path.join(SKY_DIR, `${sky.key}.jpg`);
    await fs.writeFile(dest, buf);
    console.log(`Saved ${sky.key}.jpg (${Math.round(buf.length / 1024)} KB)`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
