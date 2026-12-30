export type Lang = 'ca' | 'es' | 'en';
export type NavMode = 'explore' | 'walk' | 'flyover';
export type BuildingKind = 'church' | 'industrial' | 'commercial' | 'civic' | 'house' | 'residential';

export interface Building {
  p: [number, number][];
  h: number;
  k: BuildingKind;
  n?: string;
  r?: 'gabled' | 'hipped';
  wc?: string;
}

export interface Road {
  p: [number, number][];
  w: number;
  t: 'major' | 'street' | 'ped';
}

export interface StreetEntry {
  name: string;
  x: number;
  z: number;
}

export interface ElevationGrid {
  cols: number;
  rows: number;
  values: number[];
}

export interface WorldMeta {
  centerLat: number;
  centerLon: number;
  south: number;
  north: number;
  west: number;
  east: number;
  widthM: number;
  heightM: number;
  generatedAt: string;
}

export interface ShopEntry {
  x: number;
  z: number;
  n: string;
  c: 'pharmacy' | 'bakery' | 'cafe' | 'market' | 'bank' | 'shop';
}

export interface BusStopEntry {
  x: number;
  z: number;
  n: string;
}

export interface WorldData {
  meta: WorldMeta;
  elevation?: ElevationGrid;
  buildings: Building[];
  roads: Road[];
  rails: [number, number][][];
  piers?: [number, number][][];
  greens: [number, number][][];
  beaches: [number, number][][];
  trees: [number, number][];
  streets: StreetEntry[];
  shops?: ShopEntry[];
  busStops?: BusStopEntry[];
}

export interface Landmark {
  id: string;
  name: string;
  category: Record<Lang, string>;
  x: number;
  z: number;
  camOffset: [number, number, number];
  flyover?: boolean;
}

export interface ViewState {
  x: number;
  y: number;
  z: number;
  tx: number;
  ty: number;
  tz: number;
  mode: NavMode;
  hour: number;
  afterRain: boolean;
}
