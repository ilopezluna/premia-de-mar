import type { Landmark, ShopEntry, StreetEntry } from './types';

// Exact local-meter coordinates verified directly against OSM building/street centroids in premia.json
// (origin: lat 41.4912, lon 2.3578; +X East, +Z South)
function makeLandmark(
  id: string,
  name: string,
  x: number,
  z: number,
  category: Landmark['category'],
  camOffset: [number, number, number],
  flyover = false,
): Landmark {
  return { id, name, category, x, z, camOffset, flyover };
}

export const LANDMARKS: Landmark[] = [
  // Església de Sant Cristòfol (41.489639, 2.356583) right beside Plaça de l'Ajuntament
  makeLandmark(
    'sant-cristofol',
    'Església de Sant Cristòfol',
    -101.4,
    173.8,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [-78, 46, 118],
    true,
  ),
  // Marina Port Premià (center of harbor piers)
  makeLandmark(
    'marina-port',
    'Marina Port Premià',
    860.0,
    230.0,
    { ca: 'Port i mar', es: 'Puerto y mar', en: 'Harbor & sea' },
    [-165, 68, 190],
    true,
  ),
  // Museu de l'Estampació / Antiga Fàbrica del Gas (c. Joan XXIII, 2-8)
  makeLandmark(
    'museu-estampacio',
    "Museu de l'Estampació (Fàbrica del Gas)",
    -416.3,
    285.0,
    { ca: 'Cultura', es: 'Cultura', en: 'Culture' },
    [-120, 75, 145],
    true,
  ),
  // Plaça de l'Ajuntament
  makeLandmark(
    'ajuntament',
    "Plaça de l'Ajuntament",
    -80.1,
    173.1,
    { ca: 'Centre històric', es: 'Centro histórico', en: 'Historic center' },
    [90, 58, 115],
    true,
  ),
  // Can Manent (Camí Ral, 54; 41.488724, 2.357206)
  makeLandmark(
    'can-manent',
    'Can Manent',
    -60.6,
    262.5,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [95, 55, 115],
    false,
  ),
  // Platja de Llevant (east of Marina Port Premià)
  makeLandmark(
    'platja-llevant',
    'Platja de Llevant',
    1120.0,
    40.0,
    { ca: 'Platja', es: 'Playa', en: 'Beach' },
    [-160, 68, 185],
    true,
  ),
  // Platja de Bellamar (west of Marina Port Premià; 41.48959, 2.36316)
  makeLandmark(
    'platja-bellamar',
    'Platja de Bellamar',
    430.0,
    320.0,
    { ca: 'Platja', es: 'Playa', en: 'Beach' },
    [130, 65, 165],
    false,
  ),
  // Estació de Premià de Mar (Rodalies R1)
  makeLandmark(
    'estacio-rodalies',
    'Estació de Premià de Mar (R1)',
    -240.6,
    391.0,
    { ca: 'Transport', es: 'Transporte', en: 'Transit' },
    [-105, 65, 135],
    false,
  ),
  // Riera de Premià (iconic tree-lined central rambla)
  makeLandmark(
    'riera-premia',
    'Riera de Premià',
    -293.4,
    165.1,
    { ca: 'Rambla i passeig', es: 'Rambla y paseo', en: 'Boulevard' },
    [-115, 58, 130],
    true,
  ),
  // Gran Via de Lluís Companys
  makeLandmark(
    'gran-via',
    'Gran Via de Lluís Companys',
    -220.9,
    -11.3,
    { ca: 'Eix comercial', es: 'Eje comercial', en: 'Main avenue' },
    [-145, 75, 125],
    true,
  ),
  // Masia Ribas (Can Ribes)
  makeLandmark(
    'masia-ribas',
    'Masia Ribas (Can Ribes)',
    326.6,
    -104.3,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [-110, 68, 125],
    true,
  ),
  // Plaça dels Països Catalans
  makeLandmark(
    'paisos-catalans',
    'Plaça dels Països Catalans',
    28.8,
    -126.8,
    { ca: 'Plaça', es: 'Plaza', en: 'Square' },
    [-95, 65, 125],
    false,
  ),
  // Mercat de Sant Joan (Mercat Municipal)
  makeLandmark(
    'mercat-municipal',
    'Mercat de Sant Joan',
    -201.7,
    -66.9,
    { ca: 'Comerç', es: 'Comercio', en: 'Market' },
    [100, 65, 115],
    false,
  ),
  // Biblioteca Municipal Martí Rosselló i Lloveras (BMR)
  makeLandmark(
    'biblioteca',
    'Biblioteca Martí Rosselló',
    209.6,
    -617.4,
    { ca: 'Cultura', es: 'Cultura', en: 'Culture' },
    [-95, 68, 125],
    false,
  ),
  // Pavelló Municipal
  makeLandmark(
    'pavello-municipal',
    'Pavelló Municipal',
    -446.5,
    -568.6,
    { ca: 'Esports', es: 'Deportes', en: 'Sports' },
    [-140, 80, 145],
    false,
  ),
];

export const FLYOVER_STOPS = LANDMARKS.filter((l) => l.flyover);

function normalize(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export interface SearchHit {
  id: string;
  name: string;
  kind: 'landmark' | 'street' | 'shop';
  landmark?: Landmark;
  x: number;
  z: number;
}

export function searchLocations(
  query: string,
  streets: StreetEntry[],
  limit = 8,
  shops: ShopEntry[] = [],
): SearchHit[] {
  const q = normalize(query);
  if (!q) return [];

  const hits: SearchHit[] = [];

  for (const lm of LANDMARKS) {
    if (normalize(lm.name).includes(q)) {
      hits.push({ id: lm.id, name: lm.name, kind: 'landmark', landmark: lm, x: lm.x, z: lm.z });
    }
  }

  for (const sh of shops) {
    if (hits.length >= limit) break;
    if (normalize(sh.n).includes(q)) {
      hits.push({ id: `sh:${sh.n}`, name: sh.n, kind: 'shop', x: sh.x, z: sh.z });
    }
  }

  for (const st of streets) {
    if (hits.length >= limit) break;
    if (normalize(st.name).includes(q)) {
      hits.push({ id: `st:${st.name}`, name: st.name, kind: 'street', x: st.x, z: st.z });
    }
  }

  return hits.slice(0, limit);
}

export function findNearestLocation(x: number, z: number, streets: StreetEntry[]): string {
  let bestName = LANDMARKS[0].name;
  let bestDistSq = Infinity;

  for (const lm of LANDMARKS) {
    const dx = lm.x - x;
    const dz = lm.z - z;
    // Slight preference to landmarks over generic streets within 90 m
    const d2 = dx * dx + dz * dz;
    if (d2 < 90 * 90 && d2 < bestDistSq) {
      bestDistSq = d2;
      bestName = lm.name;
    }
  }
  if (bestDistSq < Infinity) return bestName;

  for (const st of streets) {
    const dx = st.x - x;
    const dz = st.z - z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestDistSq) {
      bestDistSq = d2;
      bestName = st.name;
    }
  }
  return bestName;
}
