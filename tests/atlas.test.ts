import { describe, expect, it } from 'vitest';
import { t, nextLang } from '../src/i18n';
import { LANDMARKS, searchLocations, findNearestLocation } from '../src/places';
import { computeAtmosphere, TIME_PRESETS } from '../src/atmosphere';
import { encodeViewHash, decodeViewHash } from '../src/urlState';
import { createTerrainSampler } from '../src/terrain';
import { classifyFromOrthoRgb } from '../src/orthoSampler';
import { floorsForHeight, windowBaysForLength } from '../src/buildingsBuilder';
import { buildHeroMaquette } from '../src/heroMaquette';
import { buildLidarLandmarks } from '../src/lidarLandmarks';
import {
  parseSimLayers,
  SIM_MASK_BUILDING,
  SIM_MASK_ROAD,
  SIM_MASK_SEA,
} from '../src/simLayers';
import type { StreetEntry, WorldMeta } from '../src/types';

describe('i18n', () => {
  it('translates UI labels in Catalan, Spanish, and English', () => {
    expect(t('ca', 'mode.explore')).toBe('Explora');
    expect(t('es', 'mode.explore')).toBe('Explorar');
    expect(t('en', 'mode.explore')).toBe('Explore');
  });

  it('cycles languages CA -> ES -> EN -> CA', () => {
    expect(nextLang('ca')).toBe('es');
    expect(nextLang('es')).toBe('en');
    expect(nextLang('en')).toBe('ca');
  });
});

describe('places & search', () => {
  const sampleStreets: StreetEntry[] = [
    { name: 'Gran Via de Lluís Companys', x: 55, z: -70 },
    { name: 'Carrer de Sant Antoni', x: -20, z: 30 },
  ];

  it('matches landmarks and streets ignoring accents and case', () => {
    const church = searchLocations('cristofol', sampleStreets);
    expect(church.length).toBeGreaterThan(0);
    expect(church[0].id).toBe('sant-cristofol');

    const street = searchLocations('lluis companys', sampleStreets);
    expect(street.some((r) => r.name === 'Gran Via de Lluís Companys')).toBe(true);

    const shopHit = searchLocations('condis', sampleStreets, 8, [{ name: '', x: 0, z: 0, n: 'Condis', c: 'market' } as never]);
    expect(shopHit.some((r) => r.name === 'Condis' && r.kind === 'shop')).toBe(true);
  });

  it('finds the nearest landmark or street for a world position', () => {
    const santCristofol = LANDMARKS.find((l) => l.id === 'sant-cristofol')!;
    const near = findNearestLocation(santCristofol.x + 5, santCristofol.z - 5, sampleStreets);
    expect(near).toBe(santCristofol.name);
  });
});

describe('atmosphere & daylight', () => {
  it('provides 6 time presets from morning to blue hour', () => {
    expect(TIME_PRESETS).toHaveLength(6);
    expect(TIME_PRESETS[0].id).toBe('morning');
    expect(TIME_PRESETS[5].id).toBe('blue-hour');
  });

  it('computes bright sun at midday and warm night lights at blue hour', () => {
    const midday = computeAtmosphere(12.75, false);
    const blueHour = computeAtmosphere(22.0, false);

    expect(midday.sunIntensity).toBeGreaterThan(blueHour.sunIntensity);
    expect(midday.windowGlow).toBe(0);
    expect(blueHour.windowGlow).toBeGreaterThan(0.7);
  });

  it('increases ground wetness and lowers roughness when afterRain is enabled', () => {
    const dry = computeAtmosphere(19.5, false);
    const wet = computeAtmosphere(19.5, true);

    expect(wet.groundRoughness).toBeLessThan(dry.groundRoughness);
    expect(wet.fogDensity).toBeGreaterThan(dry.fogDensity);
  });
});

describe('urlState', () => {
  it('round-trips camera, mode, hour, and rain through a compact hash', () => {
    const hash = encodeViewHash({
      x: 120.4,
      y: 85.2,
      z: 210.8,
      tx: 10.1,
      ty: 0,
      tz: -15.5,
      mode: 'walk',
      hour: 21.25,
      afterRain: true,
    });

    const parsed = decodeViewHash(hash);
    expect(parsed).toEqual({
      x: 120.4,
      y: 85.2,
      z: 210.8,
      tx: 10.1,
      ty: 0,
      tz: -15.5,
      mode: 'walk',
      hour: 21.25,
      afterRain: true,
    });
  });

  it('returns null for invalid hashes', () => {
    expect(decodeViewHash('')).toBeNull();
    expect(decodeViewHash('#invalid/abc')).toBeNull();
  });
});

describe('terrain elevation sampler', () => {
  const meta: WorldMeta = {
    centerLat: 41.4912,
    centerLon: 2.3578,
    south: 41.4822,
    north: 41.5002,
    west: 2.3438,
    east: 2.3718,
    widthM: 100,
    heightM: 100,
    generatedAt: '2026-01-01',
  };

  it('bilinearly interpolates terrain height and clamps outside bounds', () => {
    const sampler = createTerrainSampler(meta, {
      cols: 2,
      rows: 2,
      values: [20, 40, 0, 10], // north-west 20, north-east 40, south-west 0, south-east 10
    });

    expect(sampler.heightAt(0, 0)).toBeCloseTo(17.5, 5);
    expect(sampler.heightAt(-50, -50)).toBeCloseTo(20, 5);
    expect(sampler.heightAt(50, 50)).toBeCloseTo(10, 5);
    expect(sampler.heightAt(500, 500)).toBeCloseTo(10, 5);
  });

  it('offsets sampling cleanly when bounds center differs from projection origin', () => {
    const shiftedMeta: WorldMeta = {
      ...meta,
      south: 41.4775,
      north: 41.5075, // midpoint 41.4925 -> ~144.7m north (-Z) of centerLat 41.4912
    };
    const sampler = createTerrainSampler(shiftedMeta, {
      cols: 2,
      rows: 2,
      values: [20, 40, 0, 10],
    });
    expect(sampler.offsetZ).toBeLessThan(-140);
    expect(sampler.heightAt(sampler.offsetX, sampler.offsetZ)).toBeCloseTo(17.5, 5);
  });
});

describe('ICGC orthophoto building color classifier', () => {
  it('classifies bright white roofs as coastalWhite and warm red roofs as terracotta', () => {
    const white = classifyFromOrthoRgb(0.85, 0.84, 0.82, 'residential', 14, 0.5);
    expect(white.style).toBe('coastalWhite');
    expect(white.isTerracottaRoof).toBe(false);
    expect(white.wallColor[0]).toBeGreaterThan(0.88);

    const terra = classifyFromOrthoRgb(0.68, 0.44, 0.34, 'residential', 14, 0.6);
    expect(terra.isTerracottaRoof).toBe(true);
    expect(terra.style).toBe('obraVista');
  });
});

describe('exact Catastro floor and window bay snapping', () => {
  it('maps Catastro heights to exact integer floors without stretching', () => {
    expect(floorsForHeight(3.4)).toBe(1);
    expect(floorsForHeight(7.2)).toBe(2);
    expect(floorsForHeight(13.4)).toBe(4);
    expect(floorsForHeight(19.6)).toBe(6);
  });

  it('snaps facade lengths to integer window bays', () => {
    expect(windowBaysForLength(3.5)).toBe(1);
    expect(windowBaysForLength(10.2)).toBe(3);
    expect(windowBaysForLength(20.4)).toBe(6);
  });
});

describe('50cm ICGC LiDAR landmark surface builder', () => {
  it('builds smooth roof geometry, vertical walls, and exclusion indices from a LiDAR grid', () => {
    const terrain = createTerrainSampler({
      centerLat: 41.4912,
      centerLon: 2.3578,
      south: 41.4822,
      north: 41.5002,
      west: 2.3438,
      east: 2.3718,
      widthM: 100,
      heightM: 100,
      generatedAt: '2026-01-01',
    });
    const built = buildLidarLandmarks(
      {
        landmarks: [
          {
            id: 'test-church',
            x0: 0,
            z0: 0,
            cell: 0.5,
            cols: 2,
            rows: 2,
            h: [150, 160, 155, 220], // 15m..16m roof + 22m spire step
            exclude: [0],
          },
        ],
      },
      [{ p: [[0, 0], [1, 0], [1, 1], [0, 1]], h: 15, k: 'civic' }],
      terrain,
    );
    expect(built.excludeIndices.has(0)).toBe(true);
    expect(built.group.children.length).toBeGreaterThanOrEqual(1);
  });
});

describe('hero maquette landmarks', () => {
  it('builds the 5 architectural maquette landmarks and animates marina boats cleanly', () => {
    const terrain = createTerrainSampler({
      centerLat: 41.4912,
      centerLon: 2.3578,
      south: 41.4822,
      north: 41.5002,
      west: 2.3438,
      east: 2.3718,
      widthM: 100,
      heightM: 100,
      generatedAt: '2026-01-01',
    });
    const hero = buildHeroMaquette(terrain, new Set([4161, 4163]));
    expect(hero.group.children.length).toBeGreaterThanOrEqual(5);
    expect(() => hero.update(1.5)).not.toThrow();
  });
});

describe('5m PNOA-LiDAR simulation layers', () => {
  it('decodes elevation, vegetation, obstacle flags, and downhill slope cleanly', () => {
    const cols = 3;
    const rows = 3;
    const n = cols * rows;
    const buf = new ArrayBuffer(n * 4);
    const mdtDm = new Int16Array(buf, 0, n);
    const vegM = new Uint8Array(buf, n * 2, n);
    const mask = new Uint8Array(buf, n * 3, n);

    // North row = 20m, center = 10m, south row = 0m (sloping toward sea at +Z)
    mdtDm.set([200, 200, 200, 100, 100, 100, 0, 0, 0]);
    vegM[0] = 14; // 14m pine in NW hill
    mask[4] = SIM_MASK_BUILDING | SIM_MASK_ROAD;
    mask[7] = SIM_MASK_SEA;

    const layers = parseSimLayers(
      {
        cols,
        rows,
        cellWidthM: 5,
        cellHeightM: 5,
        offsetX: 0,
        offsetZ: 0,
        widthM: 15,
        heightM: 15,
        sources: {},
        stats: { bldgCells: 1, roadCells: 1, vegCells: 1, seaCells: 1 },
      },
      buf,
    );

    const nw = layers.sampleAt(-5, -5);
    expect(nw.elevationM).toBeCloseTo(20, 5);
    expect(nw.vegetationM).toBe(14);
    expect(nw.isBuilding).toBe(false);

    const center = layers.sampleAt(0, 0);
    expect(center.elevationM).toBeCloseTo(10, 5);
    expect(center.isBuilding).toBe(true);
    expect(center.isRoad).toBe(true);

    const south = layers.sampleAt(0, 5);
    expect(south.isSea).toBe(true);

    const slope = layers.downhillSlopeAt(0, 0);
    expect(slope.gx).toBeCloseTo(0, 5);
    expect(slope.gz).toBeGreaterThan(1.5); // downhill toward +Z (sea)
  });
});
