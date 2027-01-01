import type { WorldMeta } from './types';

export interface GeocodedAddress {
  name: string;
  x: number;
  z: number;
  portalNumber?: number;
}

interface CartoCiudadResponse {
  lat?: number;
  lng?: number;
  address?: string;
  portalNumber?: number | string | null;
  type?: string;
  muni?: string;
}

function titleCase(str: string): string {
  return str
    .replace(/"/g, "'")
    .toLowerCase()
    .replace(/(^|[\s'’-])([a-zà-ÿ])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

export function parseCartoCiudadPortal(
  data: CartoCiudadResponse | null | undefined,
  meta: WorldMeta,
): GeocodedAddress | null {
  if (!data || typeof data.lat !== 'number' || typeof data.lng !== 'number') return null;
  if (!Number.isFinite(data.lat) || !Number.isFinite(data.lng)) return null;
  // Reject matches outside the Premià de Mar atlas bounding box
  if (
    data.lat < meta.south ||
    data.lat > meta.north ||
    data.lng < meta.west ||
    data.lng > meta.east
  ) {
    return null;
  }

  const cosLat = Math.cos((meta.centerLat * Math.PI) / 180);
  const mPerDeg = 111320;
  const x = Math.round((data.lng - meta.centerLon) * cosLat * mPerDeg * 10) / 10;
  const z = Math.round(-(data.lat - meta.centerLat) * mPerDeg * 10) / 10;

  const street = data.address ? titleCase(data.address.trim()) : 'Premià de Mar';
  const num = data.portalNumber ? Number(data.portalNumber) : undefined;
  const name = num ? `${street}, ${num}` : street;
  return { name, x, z, portalNumber: num };
}

export async function geocodePremiaAddress(
  query: string,
  meta: WorldMeta,
  signal?: AbortSignal,
): Promise<GeocodedAddress | null> {
  const clean = query.trim();
  if (clean.length < 3 || !/\d/.test(clean)) return null;
  const q = /premi[aà]/i.test(clean) ? clean : `${clean}, Premià de Mar`;
  const url = `https://www.cartociudad.es/geocoder/api/geocoder/find?q=${encodeURIComponent(q)}`;
  try {
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const json = (await res.json()) as CartoCiudadResponse;
    return parseCartoCiudadPortal(json, meta);
  } catch {
    return null;
  }
}
