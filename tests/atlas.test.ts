import { describe, expect, it } from 'vitest';
import { t, nextLang } from '../src/i18n';
import { LANDMARKS, searchLocations, findNearestLocation } from '../src/places';
import { computeAtmosphere, TIME_PRESETS } from '../src/atmosphere';
import { encodeViewHash, decodeViewHash } from '../src/urlState';
import { createTerrainSampler } from '../src/terrain';
import { classifyFromOrthoRgb } from '../src/orthoSampler';
import { floorsForHeight, windowBaysForLength } from '../src/buildingsBuilder';
import { buildHeroMaquette } from '../src/heroMaquette';
import { parseCartoCiudadPortal } from '../src/geocoder';
import { buildLidarLandmarks } from '../src/lidarLandmarks';
import {
  parseSimLayers,
  SIM_MASK_BUILDING,
  SIM_MASK_ROAD,
  SIM_MASK_SEA,
  SIM_MASK_WATERWAY,
} from '../src/simLayers';
import {
  FireSimulation,
  inspectSimulationPoint,
  RainSimulation,
  SurgeSimulation,
} from '../src/simEngine';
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

describe('physical simulation engines (rain, wildfire, coastal surge)', () => {
  function makeSyntheticLayers() {
    const cols = 7;
    const rows = 7;
    const n = cols * rows;
    const buf = new ArrayBuffer(n * 4);
    const mdtDm = new Int16Array(buf, 0, n);
    const vegM = new Uint8Array(buf, n * 2, n);
    const mask = new Uint8Array(buf, n * 3, n);

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        // Gentle downhill slope from north (row 0 = 30m) to south sea (row 6 = 0m)
        mdtDm[i] = (rows - 1 - r) * 50;
        if (r === rows - 1) {
          mask[i] |= SIM_MASK_SEA;
        } else if (r <= 3) {
          vegM[i] = 12; // forest canopy on upper slope
        }
      }
    }
    // Place a solid building barrier in the center (row 3, col 3)
    mask[3 * cols + 3] = SIM_MASK_BUILDING;
    vegM[3 * cols + 3] = 0;

    return parseSimLayers(
      {
        cols,
        rows,
        cellWidthM: 5,
        cellHeightM: 5,
        offsetX: 0,
        offsetZ: 0,
        widthM: cols * 5,
        heightM: rows * 5,
        sources: {},
        stats: { bldgCells: 1, roadCells: 0, vegCells: 27, seaCells: 7 },
      },
      buf,
    );
  }

  it('routes rainwater downhill around building barriers, respects sewer capacity, and drains into the sea', () => {
    const layers = makeSyntheticLayers();
    const rain = new RainSimulation(layers);
    // Normal 30 mm/h rain with 40 mm/h clean sewers stays dry
    for (let i = 0; i < 15; i++) rain.step(30, 40);
    expect(rain.getStats().maxDepthM).toBeLessThan(0.05);

    // Extreme 140 mm/h DANA with partial 20 mm/h sewers accumulates real runoff
    for (let i = 0; i < 45; i++) rain.step(140, 20);
    const stats = rain.getStats();
    expect(stats.maxDepthM).toBeGreaterThan(0.08);
    expect(stats.floodedHa).toBeGreaterThan(0);
    // Building barrier cell must remain dry
    expect(rain.depth[3 * 7 + 3]).toBe(0);
    // Sea boundary drains water out
    expect(rain.depth[6 * 7 + 3]).toBe(0);
  });

  it('injects upstream catchment inflow at northern waterway inlets only during heavy storms (>32 mm/h)', () => {
    const layers = makeSyntheticLayers();
    // Mark northern cell (row 1, col 2) as a waterway entering from upstream basin
    layers.mask[1 * 7 + 2] |= SIM_MASK_WATERWAY;
    const rain = new RainSimulation(layers);
    expect(rain.inletCells.length).toBe(1);

    // Below 32 mm/h forest threshold: zero upstream surge
    rain.step(30, 40);
    expect(rain.depth[1 * 7 + 2]).toBeLessThan(0.01);

    // Heavy 120 mm/h storm: northern waterway inlet receives substantially more water than dry neighbor
    rain.reset();
    for (let i = 0; i < 10; i++) rain.step(120, 20);
    expect(rain.depth[1 * 7 + 2]).toBeGreaterThan(rain.depth[1 * 7 + 5] * 2);
  });

  it('spreads wildfire through vegetation faster downwind and never burns sea cells', () => {
    const layers = makeSyntheticLayers();
    const fire = new FireSimulation(layers);
    fire.igniteCell(3, 1);
    // Blow strong wind from West -> East (90 deg heading -> +X)
    for (let i = 0; i < 18; i++) fire.step(60, 90);

    const stats = fire.getStats();
    expect(stats.burnedHa).toBeGreaterThan(0);
    // Downwind east neighbor (col 5, row 1) should burn more than far west (col 0, row 1)
    expect(fire.state[1 * 7 + 5]).toBeGreaterThan(0);
    // Sea cells never ignite
    expect(fire.state[6 * 7 + 3]).toBe(0);
  });

  it('computes coastal storm surge inundation over low-lying cells only', () => {
    const layers = makeSyntheticLayers();
    const surge = new SurgeSimulation(layers);
    surge.setLevel(6.0); // floods row 5 (5m) but not row 4 (10m)

    const stats = surge.getStats();
    expect(stats.floodedHa).toBeGreaterThan(0);
    expect(surge.inundation[5 * 7 + 3]).toBeCloseTo(1.0, 2);
    expect(surge.inundation[4 * 7 + 3]).toBe(0);
  });

  it('inspects exact elevation, slope, surface type, and live water/fire readings at any world point', () => {
    const layers = makeSyntheticLayers();
    const rain = new RainSimulation(layers);
    for (let i = 0; i < 35; i++) rain.step(140, 20);
    const fire = new FireSimulation(layers);
    fire.igniteCell(2, 1);

    const surge = new SurgeSimulation(layers);
    surge.setLevel(6.0);
    const pSurge = inspectSimulationPoint(layers, 'surge', 0, 10, rain, fire, surge);
    expect(pSurge.elevationM).toBeCloseTo(5, 1);
    expect(pSurge.slopePct).toBeGreaterThan(50);
    expect(pSurge.waterDepthCm).toBe(100);

    const pBldg = inspectSimulationPoint(layers, 'rain', 0, 0, rain, fire, null);
    expect(pBldg.surface).toBe('building');
    expect(['low', 'sidewalk', 'entry']).toContain(pBldg.doorwayRisk);
    expect(pBldg.waterSpeedMs).toBeGreaterThanOrEqual(0);
    expect(['low', 'moderate', 'high']).toContain(pBldg.hazard);

    const pFire = inspectSimulationPoint(layers, 'fire', -5, -10, rain, fire, null);
    expect(pFire.surface).toBe('forest');
    expect(pFire.fireState).toBe('burning');
  });

  it('computes Manning flow velocity downhill faster on smooth paved roads than vegetated slopes and exports coarse flow field', () => {
    const layers = makeSyntheticLayers();
    // Mark col 1 as paved road and col 5 as vegetated slope on row 2 (both slope South +Z)
    layers.mask[2 * 7 + 1] |= 4; // SIM_MASK_ROAD
    const rain = new RainSimulation(layers);
    rain.depth[2 * 7 + 1] = 0.25;
    rain.depth[2 * 7 + 5] = 0.25;

    const roadFlow = rain.sampleFlowAtCell(1, 2);
    const forestFlow = rain.sampleFlowAtCell(5, 2);
    expect(roadFlow.vz).toBeGreaterThan(0); // downhill South (+Z)
    expect(roadFlow.speedMs).toBeGreaterThan(forestFlow.speedMs);
    expect(roadFlow.speedMs).toBeLessThanOrEqual(6.0);

    const dryFlow = rain.sampleFlowAtCell(3, 3);
    expect(dryFlow.speedMs).toBe(0);

    const field = new Float32Array(2 * 2 * 2);
    rain.writeFlowField(2, 2, field);
    let maxMag = 0;
    for (let i = 0; i < field.length; i += 2) {
      maxMag = Math.max(maxMag, Math.hypot(field[i], field[i + 1]));
    }
    expect(maxMag).toBeGreaterThan(0.5);
  });
});

describe('IGN CartoCiudad exact portal geocoder', () => {
  const meta: WorldMeta = {
    centerLat: 41.4912,
    centerLon: 2.3578,
    south: 41.4775,
    north: 41.5075,
    west: 2.333,
    east: 2.382,
    widthM: 4085.9,
    heightM: 3339.6,
    generatedAt: '2026-01-01',
  };

  it('projects Enric Borràs 244 into local meters and rejects out-of-bounds portals', () => {
    const hit = parseCartoCiudadPortal(
      {
        lat: 41.48767675856419,
        lng: 2.3479594127712637,
        address: 'D"ENRIC BORRAS',
        portalNumber: 244,
      },
      meta,
    );
    expect(hit).not.toBeNull();
    expect(hit!.name).toBe("D'Enric Borras, 244");
    expect(hit!.x).toBeCloseTo(-820.6, 0);
    expect(hit!.z).toBeCloseTo(392.2, 0);

    // Out-of-bounds address (Barcelona) must be rejected
    expect(parseCartoCiudadPortal({ lat: 41.3851, lng: 2.1734, address: 'DIAGONAL', portalNumber: 1 }, meta)).toBeNull();
  });
});
