import * as THREE from 'three';
import type { AtmosphereState } from './atmosphere';
import type { Building, WorldData } from './types';

export interface BuiltWorld {
  group: THREE.Group;
  ground: THREE.Mesh;
  sea: THREE.Mesh;
  treesGroup: THREE.Group;
  applyAtmosphere: (atmo: AtmosphereState) => void;
  updateSea: (elapsed: number) => void;
}

function hash2d(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

function createFacadeTextures(): { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture } {
  const w = 256;
  const h = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = w;
  colorCanvas.height = h;
  const ctx = colorCanvas.getContext('2d')!;

  const emCanvas = document.createElement('canvas');
  emCanvas.width = w;
  emCanvas.height = h;
  const ectx = emCanvas.getContext('2d')!;

  // Base warm plaster
  ctx.fillStyle = '#ece6dc';
  ctx.fillRect(0, 0, w, h);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, w, h);

  // Subtle floor ledges
  const cols = 4;
  const rows = 4;
  const cw = w / cols;
  const rh = h / rows;

  for (let r = 0; r < rows; r++) {
    ctx.fillStyle = 'rgba(90, 75, 60, 0.14)';
    ctx.fillRect(0, r * rh, w, 3);

    for (let c = 0; c < cols; c++) {
      const wx = c * cw + 14;
      const wy = r * rh + 14;
      const ww = cw - 28;
      const wh = rh - 26;

      // Window frame & dark glass
      ctx.fillStyle = '#3c4952';
      ctx.fillRect(wx, wy, ww, wh);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.fillRect(wx + 2, wy + 2, ww - 4, 5);

      // Subtle shutter / balcony sill
      ctx.fillStyle = '#b9ab96';
      ctx.fillRect(wx - 3, wy + wh, ww + 6, 4);

      // Randomly lit windows for blue hour / sunset
      if (hash2d(c * 7.1 + 1.3, r * 11.7 + 2.9) > 0.42) {
        ectx.fillStyle = hash2d(c + 3, r + 5) > 0.5 ? '#ffca78' : '#ffdca3';
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;

  const emissive = new THREE.CanvasTexture(emCanvas);
  emissive.wrapS = THREE.RepeatWrapping;
  emissive.wrapT = THREE.RepeatWrapping;
  emissive.colorSpace = THREE.SRGBColorSpace;

  return { map, emissive };
}

const WALL_PALETTE: Record<Building['k'], number[]> = {
  residential: [0xf0e4d2, 0xe8d5bc, 0xf2ebe0, 0xe5ccb0, 0xded3c5, 0xeadac8],
  house: [0xf5ece0, 0xedd8be, 0xf0dfca, 0xe8d4bd],
  commercial: [0xe3dcd0, 0xd8d2c7, 0xebe4d8],
  civic: [0xded2be, 0xd6c7ae],
  church: [0xd5c4a1],
  industrial: [0xcfd4d8, 0xc3c9ce, 0xd8dad6],
};

const ROOF_PALETTE: Record<Building['k'], number[]> = {
  residential: [0xb46243, 0xa8583c, 0xc0704e, 0x9c553b, 0x9b8e80],
  house: [0xb86444, 0xc4714f, 0xa5573a],
  commercial: [0x8c8a84, 0x9b9286],
  civic: [0x9e6348, 0x8a7e72],
  church: [0x7e6d5a],
  industrial: [0x8d959b, 0x7e878e],
};

function buildBuildingsMeshes(
  buildings: Building[],
  facadeTex: { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture },
): { walls: THREE.Mesh; roofs: THREE.Mesh } {
  const wallPos: number[] = [];
  const wallNorm: number[] = [];
  const wallUv: number[] = [];
  const wallCol: number[] = [];

  const roofPos: number[] = [];
  const roofNorm: number[] = [];
  const roofCol: number[] = [];

  const color = new THREE.Color();

  for (const b of buildings) {
    const ring = b.p;
    if (ring.length < 3) continue;
    const h = b.h;
    const seed = hash2d(ring[0][0], ring[0][1]);

    const wPal = WALL_PALETTE[b.k] ?? WALL_PALETTE.residential;
    color.setHex(wPal[Math.floor(seed * wPal.length) % wPal.length]);
    const wr = color.r;
    const wg = color.g;
    const wb = color.b;

    // Ensure consistent winding for outward normals via signed area in XZ
    let area2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
    }
    const pts = area2 < 0 ? [...ring].reverse() : ring;

    // Walls
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;

      const nx = dz / len;
      const nz = -dx / len;
      const uSpan = len / 12;
      const vSpan = h / 12;

      // Two triangles: (x1,0,z1)-(x2,0,z2)-(x2,h,z2) and (x1,0,z1)-(x2,h,z2)-(x1,h,z1)
      wallPos.push(x1, 0, z1, x2, 0, z2, x2, h, z2, x1, 0, z1, x2, h, z2, x1, h, z1);
      for (let k = 0; k < 6; k++) {
        wallNorm.push(nx, 0, nz);
        wallCol.push(wr, wg, wb);
      }
      wallUv.push(0, 0, uSpan, 0, uSpan, vSpan, 0, 0, uSpan, vSpan, 0, vSpan);
    }

    // Roof triangulation in 2D (x, z)
    const rPal = ROOF_PALETTE[b.k] ?? ROOF_PALETTE.residential;
    color.setHex(rPal[Math.floor(seed * rPal.length) % rPal.length]);
    const rr = color.r;
    const rg = color.g;
    const rb = color.b;

    const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, bIdx, c] of faces) {
      const pa = pts[a];
      const pb = pts[bIdx];
      const pc = pts[c];
      // Upward-facing winding (+Y)
      roofPos.push(pa[0], h, pa[1], pc[0], h, pc[1], pb[0], h, pb[1]);
      for (let k = 0; k < 3; k++) {
        roofNorm.push(0, 1, 0);
        roofCol.push(rr, rg, rb);
      }
    }
  }

  const wallGeo = new THREE.BufferGeometry();
  wallGeo.setAttribute('position', new THREE.Float32BufferAttribute(wallPos, 3));
  wallGeo.setAttribute('normal', new THREE.Float32BufferAttribute(wallNorm, 3));
  wallGeo.setAttribute('uv', new THREE.Float32BufferAttribute(wallUv, 2));
  wallGeo.setAttribute('color', new THREE.Float32BufferAttribute(wallCol, 3));

  const wallMat = new THREE.MeshStandardMaterial({
    map: facadeTex.map,
    emissiveMap: facadeTex.emissive,
    emissive: new THREE.Color(0xffc978),
    emissiveIntensity: 0.15,
    vertexColors: true,
    roughness: 0.85,
    metalness: 0.02,
  });
  const walls = new THREE.Mesh(wallGeo, wallMat);
  walls.castShadow = true;
  walls.receiveShadow = true;

  const roofGeo = new THREE.BufferGeometry();
  roofGeo.setAttribute('position', new THREE.Float32BufferAttribute(roofPos, 3));
  roofGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roofNorm, 3));
  roofGeo.setAttribute('color', new THREE.Float32BufferAttribute(roofCol, 3));

  const roofMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.82,
    metalness: 0.04,
  });
  const roofs = new THREE.Mesh(roofGeo, roofMat);
  roofs.castShadow = true;
  roofs.receiveShadow = true;

  return { walls, roofs };
}

function buildTrees(trees: [number, number][]): THREE.Group {
  const group = new THREE.Group();
  if (trees.length === 0) return group;

  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.2, 6);
  const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b513e, roughness: 0.95 });
  const canopyGeo = new THREE.DodecahedronGeometry(2.6, 1);
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0x4c7a44, roughness: 0.88 });

  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, trees.length);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, trees.length);
  trunks.castShadow = true;
  canopies.castShadow = true;
  canopies.receiveShadow = true;

  const dummy = new THREE.Object3D();
  const c = new THREE.Color();

  trees.forEach(([x, z], idx) => {
    const s = 0.75 + hash2d(x, z) * 0.65;
    dummy.position.set(x, 1.6 * s, z);
    dummy.scale.set(s, s, s);
    dummy.rotation.y = hash2d(z, x) * Math.PI * 2;
    dummy.updateMatrix();
    trunks.setMatrixAt(idx, dummy.matrix);

    dummy.position.set(x, 4.1 * s, z);
    dummy.scale.set(s * 1.15, s * 0.9, s * 1.15);
    dummy.updateMatrix();
    canopies.setMatrixAt(idx, dummy.matrix);

    c.setHSL(0.28 + hash2d(x + 1, z) * 0.05, 0.34, 0.30 + hash2d(x, z + 1) * 0.10);
    canopies.setColorAt(idx, c);
  });

  group.add(trunks, canopies);
  return group;
}

function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTop: { value: THREE.Color };
    uHorizon: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uSunColor: { value: THREE.Color };
  };
} {
  const uniforms = {
    uTop: { value: new THREE.Color(0x335588) },
    uHorizon: { value: new THREE.Color(0xe6ad75) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffb86c) },
  };

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uTop;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vWorldPos;
      void main() {
        vec3 dir = normalize(vWorldPos);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 col = mix(uHorizon, uTop, pow(h, 0.55));
        float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
        col += uSunColor * (pow(sunAmt, 24.0) * 0.45 + pow(sunAmt, 320.0) * 1.4);
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(6500, 32, 20), mat);
  return { mesh, uniforms };
}

export function buildWorld(
  world: WorldData,
  orthoTexture: THREE.Texture,
  scene: THREE.Scene,
): BuiltWorld {
  const group = new THREE.Group();

  // shortcut: flat coastal ground plane at y=0, upgrade to ICGC MDT elevation mesh in Phase 2
  const groundGeo = new THREE.PlaneGeometry(world.meta.widthM, world.meta.heightM);
  groundGeo.rotateX(-Math.PI / 2);
  orthoTexture.colorSpace = THREE.SRGBColorSpace;
  orthoTexture.anisotropy = 8;

  const groundMat = new THREE.MeshStandardMaterial({
    map: orthoTexture,
    roughness: 0.86,
    metalness: 0.05,
  });
  const ground = new THREE.Mesh(groundGeo, groundMat);
  ground.receiveShadow = true;
  group.add(ground);

  // Extended Mediterranean horizon plane below y = -0.35 so outer sea blends seamlessly
  const seaGeo = new THREE.PlaneGeometry(14000, 14000);
  seaGeo.rotateX(-Math.PI / 2);
  const seaMat = new THREE.MeshStandardMaterial({
    color: 0x164e63,
    roughness: 0.22,
    metalness: 0.35,
  });
  const sea = new THREE.Mesh(seaGeo, seaMat);
  sea.position.y = -0.35;
  group.add(sea);

  // 3,447 real OSM buildings
  const facadeTex = createFacadeTextures();
  const { walls, roofs } = buildBuildingsMeshes(world.buildings, facadeTex);
  group.add(walls, roofs);

  // Trees
  const treesGroup = buildTrees(world.trees);
  group.add(treesGroup);

  // Lighting + Sky
  const sky = createSkyDome();
  scene.add(sky.mesh);

  const sunLight = new THREE.DirectionalLight(0xffd2a0, 1.6);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(2048, 2048);
  sunLight.shadow.camera.near = 50;
  sunLight.shadow.camera.far = 2600;
  const d = 950;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0005;
  scene.add(sunLight);

  const hemiLight = new THREE.HemisphereLight(0xb8c8dc, 0x4d4338, 0.7);
  scene.add(hemiLight);

  const fog = new THREE.FogExp2(0xd8b899, 0.00032);
  scene.fog = fog;
  scene.add(group);

  const wallMat = walls.material as THREE.MeshStandardMaterial;

  function applyAtmosphere(atmo: AtmosphereState) {
    const [sx, sy, sz] = atmo.sunDirection;
    sunLight.position.set(sx * 1100, sy * 1100, sz * 1100);
    sunLight.color.setRGB(...atmo.sunColor);
    sunLight.intensity = atmo.sunIntensity;

    hemiLight.color.setRGB(...atmo.hemiSky);
    hemiLight.groundColor.setRGB(...atmo.hemiGround);
    hemiLight.intensity = atmo.hemiIntensity;

    sky.uniforms.uTop.value.setRGB(...atmo.skyTop);
    sky.uniforms.uHorizon.value.setRGB(...atmo.skyHorizon);
    sky.uniforms.uSunDir.value.set(sx, sy, sz).normalize();
    sky.uniforms.uSunColor.value.setRGB(...atmo.sunColor);

    fog.color.setRGB(...atmo.fogColor);
    fog.density = atmo.fogDensity;

    wallMat.emissiveIntensity = atmo.windowGlow * 1.15;
    groundMat.roughness = atmo.groundRoughness;
    groundMat.metalness = atmo.groundRoughness < 0.5 ? 0.25 : 0.04;
    seaMat.color.setRGB(...atmo.seaColor);
  }

  function updateSea(elapsed: number) {
    seaMat.roughness = 0.2 + Math.sin(elapsed * 0.9) * 0.04;
  }

  return { group, ground, sea, treesGroup, applyAtmosphere, updateSea };
}
