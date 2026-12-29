import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TEX_DIR = path.resolve(__dirname, '../public/textures');
const LANDMARK_DIR = path.join(TEX_DIR, 'landmarks');

const UA = 'PremiaDeMar3DAtlas/0.3 (+https://github.com/ilopezluna/premia-de-mar)';

// Curated Poly Haven CC0 PBR surface assets (1K JPEGs keep bundle super light)
const POLYHAVEN_ASSETS = [
  { key: 'brick', id: 'red_brick' },
  { key: 'plaster', id: 'beige_wall_001' },
  { key: 'terracotta', id: 'roof_07' },
  { key: 'asphalt', id: 'asphalt_02' },
  { key: 'cobble', id: 'cobblestone_floor_08' },
  { key: 'sand', id: 'sand_01' },
];

// Real Premià de Mar landmark photos from Wikimedia Commons (CC BY-SA / CC BY)
const WIKIMEDIA_LANDMARKS = [
  {
    key: 'sant-cristofol',
    title: 'File:Sant Cristòfol de Premià de Mar.jpg',
    fallbackQuery: 'Sant Cristòfol Premià de Mar',
  },
  {
    key: 'can-manent',
    title: 'File:161 Can Manent, camí Ral 54 (Premià de Mar).jpg',
    fallbackQuery: 'Can Manent Premià de Mar',
  },
  {
    key: 'fabrica-del-gas',
    title: 'File:141 Antiga Fàbrica del Gas, c. Joan XXIII 2-8 (Premià de Mar).jpg',
    fallbackQuery: 'Fàbrica del Gas Premià de Mar',
  },
  {
    key: 'masia-ribas',
    title: 'File:052 Can Ribes, c. Joaquim Ruyra 7-11 (Premià de Mar).jpg',
    fallbackQuery: 'Can Ribes Premià de Mar',
  },
  {
    key: 'ajuntament',
    title: 'File:Catalonia Premià De Mar Ajuntament.JPG',
    fallbackQuery: "Ajuntament Premià de Mar",
  },
  {
    key: 'biblioteca',
    title: 'File:Biblioteca Martí Rosselló i Lloveras.jpg',
    fallbackQuery: 'Biblioteca Martí Rosselló',
  },
  {
    key: 'pavello',
    title: 'File:Poliesportiu de Premià de Mar.jpg',
    fallbackQuery: 'Poliesportiu Premià de Mar',
  },
  {
    key: 'club-nautic',
    title: 'File:Club Nàutic Premià.jpg',
    fallbackQuery: 'Club Nàutic Premià',
  },
  {
    key: 'estacio',
    title: 'File:Estació de Premià de Mar.jpg',
    fallbackQuery: 'Estació de Premià de Mar',
  },
];

async function downloadFile(url, dest) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(dest, buf);
  return buf.length;
}

async function fetchPolyHaven(asset) {
  const metaUrl = `https://api.polyhaven.com/files/${asset.id}`;
  const res = await fetch(metaUrl, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`Poly Haven API failed for ${asset.id}: ${res.status}`);
  const files = await res.json();

  const diffUrl = files.Diffuse?.['1k']?.jpg?.url;
  const norUrl = files.nor_gl?.['1k']?.jpg?.url;
  const roughUrl = files.Rough?.['1k']?.jpg?.url;

  const result = { key: asset.key, id: asset.id, license: 'CC0 (Poly Haven)', files: {} };
  if (diffUrl) {
    const bytes = await downloadFile(diffUrl, path.join(TEX_DIR, `${asset.key}_diff.jpg`));
    result.files.diff = `${asset.key}_diff.jpg`;
    console.log(`  [Poly Haven] ${asset.key}_diff.jpg (${Math.round(bytes / 1024)} KB)`);
  }
  if (norUrl) {
    const bytes = await downloadFile(norUrl, path.join(TEX_DIR, `${asset.key}_nor.jpg`));
    result.files.nor = `${asset.key}_nor.jpg`;
    console.log(`  [Poly Haven] ${asset.key}_nor.jpg (${Math.round(bytes / 1024)} KB)`);
  }
  if (roughUrl) {
    const bytes = await downloadFile(roughUrl, path.join(TEX_DIR, `${asset.key}_rough.jpg`));
    result.files.rough = `${asset.key}_rough.jpg`;
    console.log(`  [Poly Haven] ${asset.key}_rough.jpg (${Math.round(bytes / 1024)} KB)`);
  }
  return result;
}

async function queryCommonsImage(title) {
  const url =
    'https://commons.wikimedia.org/w/api.php' +
    `?action=query&format=json&titles=${encodeURIComponent(title)}` +
    '&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1024';
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = Object.values(data.query?.pages || {});
  const page = pages[0];
  if (!page || page.missing !== undefined || !page.imageinfo?.[0]) return null;
  const info = page.imageinfo[0];
  return {
    title: page.title,
    thumbUrl: info.thumburl || info.url,
    descriptionUrl: info.descriptionurl,
    artist: (info.extmetadata?.Artist?.value || 'Wikimedia Commons contributor').replace(/<[^>]+>/g, '').trim(),
    license: info.extmetadata?.LicenseShortName?.value || 'CC BY-SA',
  };
}

async function searchCommonsImage(query) {
  const url =
    'https://commons.wikimedia.org/w/api.php' +
    `?action=query&format=json&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=${encodeURIComponent(query)}` +
    '&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1024';
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) return null;
  const data = await res.json();
  const pages = Object.values(data.query?.pages || {});
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info) continue;
    const u = info.thumburl || info.url;
    if (!/\.(jpe?g|png|webp)(\?|$)/i.test(u)) continue;
    return {
      title: page.title,
      thumbUrl: u,
      descriptionUrl: info.descriptionurl,
      artist: (info.extmetadata?.Artist?.value || 'Wikimedia Commons contributor').replace(/<[^>]+>/g, '').trim(),
      license: info.extmetadata?.LicenseShortName?.value || 'CC BY-SA',
    };
  }
  return null;
}

async function fetchLandmarkPhoto(item) {
  let meta = await queryCommonsImage(item.title);
  if (!meta) {
    meta = await searchCommonsImage(item.fallbackQuery);
  }
  if (!meta) {
    console.warn(`  [Wikimedia] Not found: ${item.key}`);
    return null;
  }
  const dest = path.join(LANDMARK_DIR, `${item.key}.jpg`);
  const bytes = await downloadFile(meta.thumbUrl, dest);
  console.log(`  [Wikimedia] ${item.key}.jpg (${Math.round(bytes / 1024)} KB) — ${meta.title} (${meta.license})`);
  return {
    key: item.key,
    file: `landmarks/${item.key}.jpg`,
    title: meta.title,
    artist: meta.artist,
    license: meta.license,
    sourceUrl: meta.descriptionUrl,
  };
}

async function main() {
  await fs.mkdir(LANDMARK_DIR, { recursive: true });

  console.log('Downloading Poly Haven CC0 PBR textures...');
  const pbrCredits = [];
  for (const asset of POLYHAVEN_ASSETS) {
    try {
      pbrCredits.push(await fetchPolyHaven(asset));
    } catch (err) {
      console.warn(`  Skipped Poly Haven ${asset.id}:`, err.message);
    }
  }

  console.log('Downloading Wikimedia Commons real Premià de Mar landmark photos...');
  const landmarkCredits = [];
  for (const item of WIKIMEDIA_LANDMARKS) {
    try {
      const info = await fetchLandmarkPhoto(item);
      if (info) landmarkCredits.push(info);
    } catch (err) {
      console.warn(`  Skipped Wikimedia ${item.key}:`, err.message);
    }
  }

  const credits = {
    generatedAt: new Date().toISOString(),
    pbr: pbrCredits,
    landmarks: landmarkCredits,
  };
  await fs.writeFile(path.join(TEX_DIR, 'credits.json'), JSON.stringify(credits, null, 2));
  console.log('Saved public/textures/credits.json');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
