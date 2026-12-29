import type { Landmark, StreetEntry } from './types';

// Must match scripts/fetch-data.mjs projection
const CENTER_LAT = 41.4912;
const CENTER_LON = 2.3578;
const COS_LAT = Math.cos((CENTER_LAT * Math.PI) / 180);
const M_PER_DEG = 111320;

function proj(lat: number, lon: number): [number, number] {
  return [
    Math.round((lon - CENTER_LON) * COS_LAT * M_PER_DEG * 10) / 10,
    Math.round(-(lat - CENTER_LAT) * M_PER_DEG * 10) / 10,
  ];
}

function makeLandmark(
  id: string,
  name: string,
  lat: number,
  lon: number,
  category: Landmark['category'],
  camOffset: [number, number, number],
  flyover = false,
): Landmark {
  const [x, z] = proj(lat, lon);
  return { id, name, category, x, z, camOffset, flyover };
}

export const LANDMARKS: Landmark[] = [
  makeLandmark(
    'sant-cristofol',
    'Església de Sant Cristòfol',
    41.4911,
    2.3578,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [-110, 95, 160],
    true,
  ),
  makeLandmark(
    'marina-port',
    'Marina Port Premià',
    41.4878,
    2.3652,
    { ca: 'Port i mar', es: 'Puerto y mar', en: 'Harbor & sea' },
    [-190, 125, 220],
    true,
  ),
  makeLandmark(
    'museu-estampacio',
    "Museu de l'Estampació (Fàbrica del Gas)",
    41.4889,
    2.3556,
    { ca: 'Cultura', es: 'Cultura', en: 'Culture' },
    [-120, 85, 145],
    true,
  ),
  makeLandmark(
    'ajuntament',
    "Plaça de l'Ajuntament",
    41.4906,
    2.3585,
    { ca: 'Centre històric', es: 'Centro histórico', en: 'Historic center' },
    [95, 78, 125],
    true,
  ),
  makeLandmark(
    'platja-llevant',
    'Platja de Llevant',
    41.4902,
    2.3692,
    { ca: 'Platja', es: 'Playa', en: 'Beach' },
    [-160, 80, 190],
    true,
  ),
  makeLandmark(
    'platja-bellamar',
    'Platja de Bellamar',
    41.4867,
    2.3540,
    { ca: 'Platja', es: 'Playa', en: 'Beach' },
    [130, 75, 175],
    false,
  ),
  makeLandmark(
    'estacio-rodalies',
    'Estació de Premià de Mar (R1)',
    41.4893,
    2.3602,
    { ca: 'Transport', es: 'Transporte', en: 'Transit' },
    [-110, 80, 140],
    false,
  ),
  makeLandmark(
    'gran-via',
    'Gran Via de Lluís Companys',
    41.4922,
    2.3584,
    { ca: 'Eix comercial', es: 'Eje comercial', en: 'Main avenue' },
    [-150, 95, 130],
    true,
  ),
  makeLandmark(
    'masia-ribas',
    'Masia Ribas',
    41.4944,
    2.3563,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [-115, 85, 130],
    true,
  ),
  makeLandmark(
    'can-manent',
    'Can Manent',
    41.4918,
    2.3596,
    { ca: 'Patrimoni', es: 'Patrimonio', en: 'Heritage' },
    [100, 75, 120],
    false,
  ),
  makeLandmark(
    'paisos-catalans',
    'Plaça dels Països Catalans',
    41.4913,
    2.3547,
    { ca: 'Plaça', es: 'Plaza', en: 'Square' },
    [-100, 80, 130],
    false,
  ),
  makeLandmark(
    'mercat-municipal',
    'Mercat Municipal',
    41.4927,
    2.3568,
    { ca: 'Comerç', es: 'Comercio', en: 'Market' },
    [105, 78, 120],
    false,
  ),
  makeLandmark(
    'biblioteca',
    'Biblioteca Martí Rosselló',
    41.4909,
    2.3542,
    { ca: 'Cultura', es: 'Cultura', en: 'Culture' },
    [-95, 75, 125],
    false,
  ),
  makeLandmark(
    'parc-aigua',
    'Zona Esportiva i Camp Municipal',
    41.4949,
    2.3532,
    { ca: 'Esports', es: 'Deportes', en: 'Sports' },
    [-150, 105, 150],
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
  kind: 'landmark' | 'street';
  landmark?: Landmark;
  x: number;
  z: number;
}

export function searchLocations(query: string, streets: StreetEntry[], limit = 8): SearchHit[] {
  const q = normalize(query);
  if (!q) return [];

  const hits: SearchHit[] = [];

  for (const lm of LANDMARKS) {
    if (normalize(lm.name).includes(q)) {
      hits.push({ id: lm.id, name: lm.name, kind: 'landmark', landmark: lm, x: lm.x, z: lm.z });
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
