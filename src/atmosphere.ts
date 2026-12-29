export interface TimePreset {
  id: string;
  hour: number;
  labelTime: string;
}

export const TIME_PRESETS: TimePreset[] = [
  { id: 'morning', hour: 8.5, labelTime: '08:30' },
  { id: 'midday', hour: 12.75, labelTime: '12:45' },
  { id: 'afternoon', hour: 16.5, labelTime: '16:30' },
  { id: 'golden-hour', hour: 19.5, labelTime: '19:30' },
  { id: 'sunset', hour: 20.85, labelTime: '20:50' },
  { id: 'blue-hour', hour: 22.0, labelTime: '22:00' },
];

export interface AtmosphereState {
  sunDirection: [number, number, number];
  sunColor: [number, number, number];
  sunIntensity: number;
  hemiSky: [number, number, number];
  hemiGround: [number, number, number];
  hemiIntensity: number;
  skyTop: [number, number, number];
  skyHorizon: [number, number, number];
  fogColor: [number, number, number];
  fogDensity: number;
  windowGlow: number;
  groundRoughness: number;
  seaColor: [number, number, number];
}

interface Keyframe {
  h: number;
  sun: [number, number, number];
  sunInt: number;
  skyTop: [number, number, number];
  skyHor: [number, number, number];
  hemiSky: [number, number, number];
  hemiGnd: [number, number, number];
  hemiInt: number;
  glow: number;
  sea: [number, number, number];
}

const KEYS: Keyframe[] = [
  {
    h: 6.0,
    sun: [1.0, 0.62, 0.36],
    sunInt: 0.7,
    skyTop: [0.16, 0.25, 0.45],
    skyHor: [0.85, 0.56, 0.42],
    hemiSky: [0.55, 0.52, 0.65],
    hemiGnd: [0.22, 0.20, 0.18],
    hemiInt: 0.45,
    glow: 0.45,
    sea: [0.10, 0.26, 0.36],
  },
  {
    h: 8.5,
    sun: [1.0, 0.88, 0.72],
    sunInt: 1.7,
    skyTop: [0.24, 0.48, 0.78],
    skyHor: [0.76, 0.84, 0.90],
    hemiSky: [0.72, 0.84, 0.96],
    hemiGnd: [0.36, 0.34, 0.30],
    hemiInt: 0.75,
    glow: 0.0,
    sea: [0.08, 0.42, 0.52],
  },
  {
    h: 12.75,
    sun: [1.0, 0.98, 0.92],
    sunInt: 2.2,
    skyTop: [0.18, 0.46, 0.82],
    skyHor: [0.72, 0.85, 0.95],
    hemiSky: [0.78, 0.88, 1.0],
    hemiGnd: [0.42, 0.40, 0.36],
    hemiInt: 0.9,
    glow: 0.0,
    sea: [0.06, 0.46, 0.58],
  },
  {
    h: 16.5,
    sun: [1.0, 0.92, 0.78],
    sunInt: 1.9,
    skyTop: [0.22, 0.46, 0.76],
    skyHor: [0.82, 0.84, 0.86],
    hemiSky: [0.74, 0.82, 0.92],
    hemiGnd: [0.38, 0.34, 0.28],
    hemiInt: 0.8,
    glow: 0.0,
    sea: [0.07, 0.40, 0.50],
  },
  {
    h: 19.5,
    sun: [1.0, 0.72, 0.42],
    sunInt: 1.55,
    skyTop: [0.20, 0.34, 0.56],
    skyHor: [0.92, 0.68, 0.46],
    hemiSky: [0.72, 0.64, 0.62],
    hemiGnd: [0.32, 0.26, 0.22],
    hemiInt: 0.65,
    glow: 0.15,
    sea: [0.09, 0.31, 0.40],
  },
  {
    h: 20.85,
    sun: [1.0, 0.45, 0.24],
    sunInt: 0.85,
    skyTop: [0.12, 0.18, 0.36],
    skyHor: [0.86, 0.44, 0.30],
    hemiSky: [0.46, 0.38, 0.52],
    hemiGnd: [0.18, 0.15, 0.16],
    hemiInt: 0.45,
    glow: 0.65,
    sea: [0.06, 0.18, 0.28],
  },
  {
    h: 22.0,
    sun: [0.45, 0.55, 0.85],
    sunInt: 0.28,
    skyTop: [0.04, 0.07, 0.16],
    skyHor: [0.14, 0.20, 0.34],
    hemiSky: [0.18, 0.24, 0.40],
    hemiGnd: [0.08, 0.09, 0.12],
    hemiInt: 0.32,
    glow: 1.0,
    sea: [0.03, 0.09, 0.16],
  },
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

export function formatHour(hour: number): string {
  const clamped = ((hour % 24) + 24) % 24;
  const h = Math.floor(clamped);
  const m = Math.floor((clamped - h) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function closestPreset(hour: number): TimePreset {
  let best = TIME_PRESETS[3];
  let bestDiff = Infinity;
  for (const p of TIME_PRESETS) {
    const d = Math.abs(p.hour - hour);
    if (d < bestDiff) {
      bestDiff = d;
      best = p;
    }
  }
  return best;
}

export function computeAtmosphere(hour: number, afterRain: boolean): AtmosphereState {
  const clamped = Math.max(6, Math.min(22.5, hour));
  let a = KEYS[0];
  let b = KEYS[KEYS.length - 1];
  for (let i = 0; i < KEYS.length - 1; i++) {
    if (clamped >= KEYS[i].h && clamped <= KEYS[i + 1].h) {
      a = KEYS[i];
      b = KEYS[i + 1];
      break;
    }
  }
  const span = Math.max(0.001, b.h - a.h);
  const f = Math.max(0, Math.min(1, (clamped - a.h) / span));

  // Mediterranean solar arc: East (+X) in morning, South (+Z) at midday, West (-X) in evening
  const dayT = (clamped - 6.5) / 14.5; // 0 at sunrise, 0.5 at noon, 1 at sunset
  const az = Math.PI * (0.1 + dayT * 0.8);
  const elev = Math.max(0.08, Math.sin(Math.max(0, Math.min(1, dayT)) * Math.PI) * 1.12);
  const cosE = Math.cos(elev);
  const sunDirection: [number, number, number] = [
    Math.cos(az) * cosE,
    Math.sin(elev),
    Math.sin(az) * cosE * 0.65,
  ];

  const skyHorizon = lerp3(a.skyHor, b.skyHor, f);
  const rainMist: [number, number, number] = [0.46, 0.52, 0.58];
  const fogColor = afterRain ? lerp3(skyHorizon, rainMist, 0.35) : skyHorizon;

  return {
    sunDirection,
    sunColor: lerp3(a.sun, b.sun, f),
    sunIntensity: lerp(a.sunInt, b.sunInt, f) * (afterRain ? 0.85 : 1),
    hemiSky: lerp3(a.hemiSky, b.hemiSky, f),
    hemiGround: lerp3(a.hemiGnd, b.hemiGnd, f),
    hemiIntensity: lerp(a.hemiInt, b.hemiInt, f),
    skyTop: lerp3(a.skyTop, b.skyTop, f),
    skyHorizon,
    fogColor,
    fogDensity: afterRain ? 0.00058 : 0.00032,
    windowGlow: Math.round(lerp(a.glow, b.glow, f) * 100) / 100,
    groundRoughness: afterRain ? 0.24 : 0.86,
    seaColor: lerp3(a.sea, b.sea, f),
  };
}
