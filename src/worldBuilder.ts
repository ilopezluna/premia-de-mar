import * as THREE from 'three';
import type { AtmosphereState } from './atmosphere';
import { buildArchitecture } from './buildingsBuilder';
import { buildCentralAxisDetails } from './centralAxis';
import { buildHeroLandmarks } from './landmarks3d';
import { createOrthoColorSampler } from './orthoSampler';
import { loadPbrLibrary } from './pbrTextures';
import { createSkyAndSea } from './skyAndSea';
import { buildStreetsAndLife } from './streetsBuilder';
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
  const [pbr, skyAndSea] = await Promise.all([loadPbrLibrary(), createSkyAndSea()]);

  // Real DEM terrain mesh draped with high-res ICGC orthophoto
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
  // Blend subtle high-frequency Poly Haven stone/sand micro-grain over the orthophoto so close-ups never look blurry
  groundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailTex = { value: pbr.sand.map };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D uDetailTex;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        vec3 micro = texture2D(uDetailTex, vMapUv * 160.0).rgb;
        diffuseColor.rgb *= mix(vec3(1.0), micro * 1.18, 0.24);`,
      );
  };
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.position.set(terrain.offsetX, 0, terrain.offsetZ);
  ground.receiveShadow = true;
  group.add(ground);

  // Real 360-degree photographic Poly Haven sky + PMREM IBL & animated Mediterranean sea
  scene.add(skyAndSea.skyMesh);
  scene.environmentIntensity = 0.42;
  group.add(skyAndSea.seaMesh);

  // 10,637 real Catastro + OSM buildings colored directly from the aligned ICGC orthophoto
  const orthoSampler = createOrthoColorSampler(world.meta, orthoTexture.image as HTMLImageElement | null);
  const arch = buildArchitecture(world.buildings, terrain, pbr, orthoSampler);
  group.add(arch.group);

  // Custom hero landmarks (Església de Sant Cristòfol, Fàbrica del Gas chimney, Marina boats)
  const landmarks = buildHeroLandmarks(terrain, pbr, world.piers);
  group.add(landmarks.group);

  // 3D Streets, sidewalks, beaches, parks, Rodalies R1 railway, streetlamps, parked cars, palms, and moving train
  const streets = buildStreetsAndLife(
    world.roads,
    world.rails,
    world.trees,
    world.beaches,
    world.greens,
    terrain,
    pbr,
  );
  group.add(streets.roadsGroup);
  group.add(streets.detailsGroup);

  // Real named OSM shops, glowing pharmacy crosses, awnings, café terraces & bus shelters
  const centralAxis = buildCentralAxisDetails(world.shops, world.busStops, world.roads, terrain);
  streets.detailsGroup.add(centralAxis.group);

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

    // Warm glowing windows, church stained glass, and streetlamps at dusk / blue hour
    for (const m of arch.wallMaterials) {
      m.emissiveIntensity = atmo.windowGlow * 1.35;
    }
    landmarks.stainedGlassMat.emissiveIntensity = 0.2 + atmo.windowGlow * 2.2;
    streets.lampBulbMaterial.emissiveIntensity = 0.15 + atmo.windowGlow * 3.2;
    centralAxis.pharmacyCrossMat.emissiveIntensity = 0.7 + atmo.windowGlow * 2.8;
    for (const sm of centralAxis.signMaterials) {
      sm.emissiveIntensity = 0.08 + atmo.windowGlow * 1.1;
    }

    // Wet surfaces ("Després de la pluja") reflect the cloudy sky & golden lamps
    const isWet = atmo.groundRoughness < 0.5;
    groundMat.roughness = atmo.groundRoughness;
    groundMat.metalness = isWet ? 0.22 : 0.04;
    for (const rm of streets.roadMaterials) {
      rm.roughness = isWet ? 0.16 : 0.86;
      rm.metalness = isWet ? 0.42 : 0.06;
    }
    for (const rm of arch.roofMaterials) {
      rm.roughness = isWet ? 0.34 : 0.85;
    }
  }

  function update(elapsed: number, focusX: number, focusY: number, focusZ: number) {
    // Keep shadow frustum centered on the active view (snapped to 4m grid to avoid shadow shimmer)
    const sx = Math.round(focusX / 4) * 4;
    const sz = Math.round(focusZ / 4) * 4;
    sunLight.target.position.set(sx, focusY, sz);
    sunLight.position.set(sx + sunDir[0] * 900, focusY + sunDir[1] * 900, sz + sunDir[2] * 900);

    skyAndSea.update(elapsed);
    landmarks.updateBoats(elapsed);
    streets.updateTraffic(elapsed);
  }

  return {
    group,
    ground,
    terrain,
    treesGroup: streets.detailsGroup,
    applyAtmosphere,
    update,
  };
}
