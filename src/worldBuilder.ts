import * as THREE from 'three';
import type { AtmosphereState } from './atmosphere';
import { buildArchitecture } from './buildingsBuilder';
import { buildHeroMaquette } from './heroMaquette';
import type { LidarLandmarksData } from './lidarLandmarks';
import { createSkyAndSea } from './skyAndSea';
import { createTerrainSampler, type TerrainSampler } from './terrain';
import type { WorldData } from './types';

export interface BuiltWorld {
  group: THREE.Group;
  ground: THREE.Mesh;
  terrain: TerrainSampler;
  treesGroup: THREE.Group;
  applyAtmosphere: (atmo: AtmosphereState) => void;
  update: (elapsed: number, focusX: number, focusY: number, focusZ: number) => void;
}

export async function buildWorld(
  world: WorldData,
  orthoTexture: THREE.Texture,
  scene: THREE.Scene,
  renderer: THREE.WebGLRenderer,
): Promise<BuiltWorld> {
  const group = new THREE.Group();
  const terrain = createTerrainSampler(world.meta, world.elevation);
  const [skyAndSea, lidarData] = await Promise.all([
    createSkyAndSea(),
    fetch('./world/landmarks-lidar.json')
      .then((r) => (r.ok ? (r.json() as Promise<LidarLandmarksData>) : null))
      .catch(() => null),
  ]);

  // Real DEM terrain mesh draped with unaltered ICGC aerial orthophoto
  const segX = Math.max(1, (world.elevation?.cols ?? 2) - 1);
  const segZ = Math.max(1, (world.elevation?.rows ?? 2) - 1);
  const groundGeo = new THREE.PlaneGeometry(world.meta.widthM, world.meta.heightM, segX, segZ);
  groundGeo.rotateX(-Math.PI / 2);

  if (world.elevation) {
    const pos = groundGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      pos.setY(i, terrain.heightAt(lx + terrain.offsetX, lz + terrain.offsetZ));
    }
    groundGeo.computeVertexNormals();
  }

  orthoTexture.colorSpace = THREE.SRGBColorSpace;
  orthoTexture.anisotropy = 12;

  const groundMat = new THREE.MeshStandardMaterial({
    map: orthoTexture,
    roughness: 0.92,
    metalness: 0.03,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(terrain.offsetX, 0, terrain.offsetZ);
  ground.receiveShadow = true;
  group.add(ground);

  // Real 360-degree photographic Poly Haven sky + PMREM IBL & horizon sea plane
  scene.add(skyAndSea.skyMesh);
  scene.environmentIntensity = 0.42;
  group.add(skyAndSea.seaMesh);

  // Exclude only the 4 sculpted heritage footprints (keeping Ajuntament as pure Catastro+LiDAR)
  const excludeIndices = new Set<number>();
  if (lidarData) {
    for (const lm of lidarData.landmarks) {
      if (lm.id !== 'ajuntament') {
        for (const idx of lm.exclude) excludeIndices.add(idx);
      }
    }
  }

  // Architecturally faithful maquette sculptures for the 5 iconic landmarks
  const hero = buildHeroMaquette(terrain, excludeIndices);
  group.add(hero.group);

  // 100% real Catastro INSPIRE + OSM building footprints, PNOA-LiDAR heights, ICGC ortho roofs & OSM finishes
  const arch = buildArchitecture(world.buildings, terrain, world.meta, orthoTexture, excludeIndices);
  group.add(arch.group);

  // Empty placeholder group so HUD layers toggle stays compatible without synthetic props
  const treesGroup = new THREE.Group();
  group.add(treesGroup);

  // Directional Sun with tight camera-following shadow frustum for crisp cast shadows everywhere
  const sunLight = new THREE.DirectionalLight(0xffd2a0, 2.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 100;
  sunLight.shadow.camera.far = 2100;
  const d = 420;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0003;
  sunLight.shadow.normalBias = 0.035;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const hemiLight = new THREE.HemisphereLight(0xb8c8dc, 0x4d4338, 0.38);
  scene.add(hemiLight);

  const fog = new THREE.FogExp2(0xd8b899, 0.0003);
  scene.fog = fog;
  scene.add(group);

  let sunDir: [number, number, number] = [0.5, 0.35, 0.5];

  function applyAtmosphere(atmo: AtmosphereState) {
    sunDir = atmo.sunDirection;
    sunLight.color.setRGB(...atmo.sunColor);
    sunLight.intensity = atmo.sunIntensity * 1.48;

    hemiLight.color.setRGB(...atmo.hemiSky);
    hemiLight.groundColor.setRGB(...atmo.hemiGround);
    hemiLight.intensity = atmo.hemiIntensity * 0.48;

    skyAndSea.applyAtmosphere(atmo, renderer, scene);

    fog.color.setRGB(...atmo.fogColor);
    fog.density = atmo.fogDensity;

    const isWet = atmo.groundRoughness < 0.5;
    groundMat.roughness = atmo.groundRoughness;
    groundMat.metalness = isWet ? 0.22 : 0.04;
    for (const rm of arch.roofMaterials) {
      rm.roughness = isWet ? 0.34 : 0.88;
    }
  }

  function update(elapsed: number, focusX: number, focusY: number, focusZ: number) {
    // Keep shadow frustum centered on the active view (snapped to 4m grid to avoid shadow shimmer)
    const sx = Math.round(focusX / 4) * 4;
    const sz = Math.round(focusZ / 4) * 4;
    sunLight.target.position.set(sx, focusY, sz);
    sunLight.position.set(sx + sunDir[0] * 900, focusY + sunDir[1] * 900, sz + sunDir[2] * 900);

    skyAndSea.update(elapsed);
    hero.update(elapsed);
  }

  return {
    group,
    ground,
    terrain,
    treesGroup,
    applyAtmosphere,
    update,
  };
}
