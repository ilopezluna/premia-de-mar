import * as THREE from 'three';
import type { PbrLibrary } from './pbrTextures';
import type { TerrainSampler } from './terrain';
import type { Road } from './types';

export interface BuiltStreets {
  roadsGroup: THREE.Group;
  detailsGroup: THREE.Group;
  roadMaterials: THREE.MeshStandardMaterial[];
  lampBulbMaterial: THREE.MeshStandardMaterial;
  updateTraffic: (elapsed: number) => void;
}

interface RibbonBucket {
  pos: number[];
  norm: number[];
  uv: number[];
}

function makeRibbon(): RibbonBucket {
  return { pos: [], norm: [], uv: [] };
}

function addRibbonSegment(
  b: RibbonBucket,
  x1: number,
  y1: number,
  z1: number,
  x2: number,
  y2: number,
  z2: number,
  nx: number,
  nz: number,
  offsetLeft: number,
  offsetRight: number,
  u0: number,
  u1: number,
  vScale: number,
) {
  const len = Math.hypot(x2 - x1, z2 - z1);
  const vLen = len / vScale;

  const lx1 = x1 + nx * offsetLeft;
  const lz1 = z1 + nz * offsetLeft;
  const rx1 = x1 + nx * offsetRight;
  const rz1 = z1 + nz * offsetRight;
  const lx2 = x2 + nx * offsetLeft;
  const lz2 = z2 + nz * offsetLeft;
  const rx2 = x2 + nx * offsetRight;
  const rz2 = z2 + nz * offsetRight;

  // Two upward-facing (+Y) triangles
  b.pos.push(lx1, y1, lz1, rx2, y2, rz2, rx1, y1, rz1, lx1, y1, lz1, lx2, y2, lz2, rx2, y2, rz2);
  for (let i = 0; i < 6; i++) b.norm.push(0, 1, 0);
  b.uv.push(u0, 0, u1, vLen, u1, 0, u0, 0, u0, vLen, u1, vLen);
}

function finalizeRibbon(b: RibbonBucket, mat: THREE.MeshStandardMaterial): THREE.Mesh | null {
  if (b.pos.length === 0) return null;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(b.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function buildStreetsAndLife(
  roads: Road[],
  rails: [number, number][][],
  osmTrees: [number, number][],
  beaches: [number, number][][],
  greens: [number, number][][],
  terrain: TerrainSampler,
  pbr: PbrLibrary,
): BuiltStreets {
  const roadsGroup = new THREE.Group();
  const detailsGroup = new THREE.Group();

  const majorB = makeRibbon();
  const streetB = makeRibbon();
  const pedB = makeRibbon();
  const sidewalkB = makeRibbon();
  const railB = makeRibbon();

  const lampSpots: { x: number; y: number; z: number }[] = [];
  const carSpots: { x: number; y: number; z: number; angle: number; color: number }[] = [];
  const streetTrees: { x: number; y: number; z: number; palm: boolean }[] = [];
  const benchSpots: { x: number; y: number; z: number; angle: number }[] = [];
  const crosswalkSpots: { x: number; y: number; z: number; angle: number; width: number }[] = [];
  const propGrid = new Map<string, [number, number][]>();

  function claimPropSpot(x: number, z: number, minDist = 5.5): boolean {
    const gx = Math.floor(x / 8);
    const gz = Math.floor(z / 8);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = propGrid.get(`${gx + dx},${gz + dz}`);
        if (!list) continue;
        for (const [px, pz] of list) {
          if ((px - x) * (px - x) + (pz - z) * (pz - z) < minDist * minDist) return false;
        }
      }
    }
    const key = `${gx},${gz}`;
    let list = propGrid.get(key);
    if (!list) {
      list = [];
      propGrid.set(key, list);
    }
    list.push([x, z]);
    return true;
  }

  const CAR_COLORS = [0xe8ecef, 0x2b333b, 0x8f9aa3, 0x223c58, 0x8a3430, 0x454c54, 0xd4cfc4];

  for (const road of roads) {
    const pts = road.p;
    if (pts.length < 2) continue;

    let accDist = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;

      const nx = dz / len;
      const nz = -dx / len;
      const y1 = terrain.heightAt(x1, z1);
      const y2 = terrain.heightAt(x2, z2);
      const half = road.w * 0.5;

      if (road.t === 'major') {
        // Sidewalk bed sits BELOW asphalt (+0.24 vs +0.38) so sidewalks NEVER cut across intersections or roundabouts!
        addRibbonSegment(sidewalkB, x1, y1 + 0.24, z1, x2, y2 + 0.24, z2, nx, nz, -half - 2.3, half + 2.3, 0, 2.5, 6);
        addRibbonSegment(majorB, x1, y1 + 0.38, z1, x2, y2 + 0.38, z2, nx, nz, -half, half, 0, 1, 14);
      } else if (road.t === 'street') {
        addRibbonSegment(sidewalkB, x1, y1 + 0.22, z1, x2, y2 + 0.22, z2, nx, nz, -half - 1.6, half + 1.6, 0, 2, 5);
        addRibbonSegment(streetB, x1, y1 + 0.33, z1, x2, y2 + 0.33, z2, nx, nz, -half, half, 0, 1, 10);
      } else {
        // Pedestrian paths sit below vehicle asphalt so they never slice across roadways at crossings
        addRibbonSegment(pedB, x1, y1 + 0.28, z1, x2, y2 + 0.28, z2, nx, nz, -half, half, 0, 1, 6);
      }

      // Skip placing lamps, parked cars, or trees on short roundabout/junction segments (< 18m)
      if (len < 18) {
        accDist += len;
        continue;
      }

      // Place streetlamps, parked cars, and avenue trees along straight road segments (with collision spacing)
      const step = road.t === 'major' ? 34 : 44;
      let cursor = Math.max(8, step - (accDist % step));
      const angle = Math.atan2(dx, dz);

      while (cursor < len - 8) {
        const t = cursor / len;
        const px = x1 + dx * t;
        const pz = z1 + dz * t;
        const py = terrain.heightAt(px, pz);

        if (lampSpots.length < 480 && (road.t === 'major' || hash(px, pz) > 0.45)) {
          const side = hash(px + 2, pz) > 0.5 ? 1 : -1;
          const lx = px + nx * side * (half + 1.2);
          const lz = pz + nz * side * (half + 1.2);
          if (claimPropSpot(lx, lz, 6)) {
            lampSpots.push({ x: lx, y: py, z: lz });
          }
        }

        if (road.t !== 'ped' && carSpots.length < 320 && hash(pz, px) > 0.58) {
          const side = hash(px, pz + 4) > 0.5 ? 1 : -1;
          const cx = px + nx * side * (half - 1.25);
          const cz = pz + nz * side * (half - 1.25);
          if (claimPropSpot(cx, cz, 6.5)) {
            const colIdx = Math.floor(hash(px + 7, pz + 3) * CAR_COLORS.length);
            carSpots.push({
              x: cx,
              y: py + 0.36,
              z: cz,
              angle: side > 0 ? angle : angle + Math.PI,
              color: CAR_COLORS[colIdx],
            });
          }
        }

        if (road.t === 'major' && crosswalkSpots.length < 45 && hash(px * 0.3, pz * 0.3) > 0.72) {
          crosswalkSpots.push({ x: px, y: py + 0.42, z: pz, angle, width: road.w * 0.88 });
        }

        if (road.t === 'major' && streetTrees.length < 220 && hash(px * 0.5, pz * 0.5) > 0.52) {
          const side = hash(pz + 9, px) > 0.5 ? 1 : -1;
          const tx = px + nx * side * (half + 1.9);
          const tz = pz + nz * side * (half + 1.9);
          if (claimPropSpot(tx, tz, 7)) {
            const ty = terrain.heightAt(tx, tz);
            streetTrees.push({ x: tx, y: ty, z: tz, palm: tz > 175 && ty < 7 });
          }
        }

        cursor += step;
      }
      accDist += len;
    }
  }

  // Rodalies R1 coastal railway bed + rails
  let longestRail: [number, number][] = [];
  for (const pts of rails) {
    if (pts.length > longestRail.length) longestRail = pts;
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.8) continue;
      const nx = dz / len;
      const nz = -dx / len;
      const y1 = terrain.heightAt(x1, z1) + 0.2;
      const y2 = terrain.heightAt(x2, z2) + 0.2;
      addRibbonSegment(railB, x1, y1, z1, x2, y2, z2, nx, nz, -2.4, 2.4, 0, 1, 6);
    }
  }

  // Road materials (real Poly Haven photographic PBR + reactive to After Rain wetness)
  const majorMat = new THREE.MeshStandardMaterial({
    map: pbr.asphaltMajor.map,
    normalMap: pbr.asphaltMajor.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr.asphaltMajor.roughnessMap,
    roughness: 0.86,
    metalness: 0.06,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    side: THREE.DoubleSide,
  });
  const streetMat = new THREE.MeshStandardMaterial({
    map: pbr.asphaltStreet.map,
    normalMap: pbr.asphaltStreet.normalMap,
    normalScale: new THREE.Vector2(0.55, 0.55),
    roughnessMap: pbr.asphaltStreet.roughnessMap,
    roughness: 0.88,
    metalness: 0.05,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const pedMat = new THREE.MeshStandardMaterial({
    map: pbr.pedestrian.map,
    normalMap: pbr.pedestrian.normalMap,
    normalScale: new THREE.Vector2(0.65, 0.65),
    roughnessMap: pbr.pedestrian.roughnessMap,
    roughness: 0.86,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    side: THREE.DoubleSide,
  });
  const sidewalkMat = new THREE.MeshStandardMaterial({
    map: pbr.sidewalk.map,
    normalMap: pbr.sidewalk.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: pbr.sidewalk.roughnessMap,
    roughness: 0.88,
    metalness: 0.04,
    polygonOffset: true,
    polygonOffsetFactor: 0,
    side: THREE.DoubleSide,
  });
  const railMat = new THREE.MeshStandardMaterial({
    color: 0x56524e,
    roughness: 0.92,
    metalness: 0.2,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });

  [
    finalizeRibbon(majorB, majorMat),
    finalizeRibbon(streetB, streetMat),
    finalizeRibbon(pedB, pedMat),
    finalizeRibbon(sidewalkB, sidewalkMat),
    finalizeRibbon(railB, railMat),
  ].forEach((m) => {
    if (m) roadsGroup.add(m);
  });

  // 3D textured beaches & green parks from OSM polygons
  function buildFlatPolygons(
    polys: [number, number][][],
    yOffset: number,
    uvScale: number,
    mat: THREE.MeshStandardMaterial,
  ) {
    const pos: number[] = [];
    const norm: number[] = [];
    const uv: number[] = [];
    for (const ring of polys) {
      if (ring.length < 3) continue;
      const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      for (const [a, bIdx, cIdx] of faces) {
        const pa = ring[a];
        const pb = ring[bIdx];
        const pc = ring[cIdx];
        pos.push(
          pa[0],
          terrain.heightAt(pa[0], pa[1]) + yOffset,
          pa[1],
          pb[0],
          terrain.heightAt(pb[0], pb[1]) + yOffset,
          pb[1],
          pc[0],
          terrain.heightAt(pc[0], pc[1]) + yOffset,
          pc[1],
        );
        for (let k = 0; k < 3; k++) norm.push(0, 1, 0);
        uv.push(pa[0] / uvScale, pa[1] / uvScale, pb[0] / uvScale, pb[1] / uvScale, pc[0] / uvScale, pc[1] / uvScale);
      }
    }
    if (pos.length === 0) return;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(norm, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    roadsGroup.add(mesh);
  }

  // Coastal Passeig Marítim promenade, palms & umbrellas along the real ICGC orthophoto beach
  // (derived directly from the real R1 coastal rail track, excluding Marina Port Premià harbor basin)
  const promB = makeRibbon();
  const umbrellaSpots: { x: number; y: number; z: number; color: number }[] = [];
  const UMBRELLA_COLORS = [0xd9534f, 0x3b82b6, 0xe8b84b, 0x3e8e68, 0xf2f0eb];

  for (const pts of rails) {
    for (let i = 0; i < pts.length - 1; i++) {
      let [x1, z1] = pts[i];
      let [x2, z2] = pts[i + 1];
      if (x2 < x1) {
        [x1, z1, x2, z2] = [x2, z2, x1, z1];
      }
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 2) continue;

      let nx = -dz / len;
      let nz = dx / len;
      if (nz < 0) {
        nx = -nx;
        nz = -nz;
      }

      const midX = (x1 + x2) * 0.5;
      if (midX > 625 && midX < 1055) continue;

      const py1 = terrain.heightAt(x1 + nx * 9, z1 + nz * 9) + 0.42;
      const py2 = terrain.heightAt(x2 + nx * 9, z2 + nz * 9) + 0.42;
      // Passeig Marítim stone promenade (+5m to +13m seaward of R1)
      addRibbonSegment(promB, x1, py1, z1, x2, py2, z2, nx, nz, 5, 13, 0, 1.5, 8);

      // Coastal palm trees along Passeig Marítim & beach umbrellas on the real light-sand orthophoto beach
      const steps = Math.max(1, Math.floor(len / 28));
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        const px = x1 + dx * t;
        const pz = z1 + dz * t;
        if (px < -1200 || px > 1450) continue;
        const palmX = px + nx * 10;
        const palmZ = pz + nz * 10;
        streetTrees.push({ x: palmX, y: terrain.heightAt(palmX, palmZ) + 0.35, z: palmZ, palm: true });

        if (umbrellaSpots.length < 110 && hash(px, pz) > 0.35) {
          const dist = 20 + hash(pz, px) * 26;
          const ux = px + nx * dist;
          const uz = pz + nz * dist;
          umbrellaSpots.push({
            x: ux,
            y: terrain.heightAt(ux, uz) + 0.12,
            z: uz,
            color: UMBRELLA_COLORS[Math.floor(hash(px + 3, pz + 7) * UMBRELLA_COLORS.length)],
          });
        }
      }
    }
  }

  const promMesh = finalizeRibbon(promB, pedMat);
  if (promMesh) roadsGroup.add(promMesh);

  // Riera de Premià: wide Catalan rambla/riera (~22m total) with sandy central promenade, wide stone sidewalks,
  // double rows of plane trees (plàtans) and streetlamps from the coast/N-II up to Gran Via
  const RIERA_AXIS: [number, number][] = [
    [-229.4, 350.4],
    [-243.0, 313.4],
    [-256.5, 274.8],
    [-267.3, 240.6],
    [-289.2, 178.8],
    [-297.9, 150.1],
    [-316.2, 86.8],
    [-333.8, 35.2],
    [-348.6, -22.4],
  ];
  const rieraCenterB = makeRibbon();
  const rieraSideB = makeRibbon();
  for (let i = 0; i < RIERA_AXIS.length - 1; i++) {
    const [x1, z1] = RIERA_AXIS[i];
    const [x2, z2] = RIERA_AXIS[i + 1];
    const dx = x2 - x1;
    const dz = z2 - z1;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const y1 = terrain.heightAt(x1, z1);
    const y2 = terrain.heightAt(x2, z2);

    // Central sandy/sauló riera promenade (12m wide) + flanking paved sidewalks (4.5m each side)
    addRibbonSegment(rieraCenterB, x1, y1 + 0.34, z1, x2, y2 + 0.34, z2, nx, nz, -6, 6, 0, 2, 10);
    addRibbonSegment(rieraSideB, x1, y1 + 0.42, z1, x2, y2 + 0.42, z2, nx, nz, -10.5, -6, 0, 1, 6);
    addRibbonSegment(rieraSideB, x1, y1 + 0.42, z1, x2, y2 + 0.42, z2, nx, nz, 6, 10.5, 0, 1, 6);

    const treeCount = Math.max(1, Math.floor(len / 16));
    const rieraAngle = Math.atan2(dx, dz);
    for (let k = 1; k <= treeCount; k++) {
      const t = k / (treeCount + 1);
      const px = x1 + dx * t;
      const pz = z1 + dz * t;
      for (const side of [-1, 1]) {
        const tx = px + nx * side * 7.2;
        const tz = pz + nz * side * 7.2;
        const ty = terrain.heightAt(tx, tz);
        streetTrees.push({ x: tx, y: ty, z: tz, palm: false });
        if (k % 2 === 0 && lampSpots.length < 560) {
          lampSpots.push({ x: px + nx * side * 6.2, y: ty, z: pz + nz * side * 6.2 });
        }
        if (k % 2 === 1 && benchSpots.length < 90) {
          benchSpots.push({
            x: px + nx * side * 5.6,
            y: ty + 0.36,
            z: pz + nz * side * 5.6,
            angle: rieraAngle + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
          });
        }
      }
    }
  }
  const rieraSauloMat = new THREE.MeshStandardMaterial({
    map: pbr.sand.map,
    normalMap: pbr.sand.normalMap,
    normalScale: new THREE.Vector2(0.45, 0.45),
    color: 0xe6dcc8,
    roughness: 0.92,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
  const rieraCenterMesh = finalizeRibbon(rieraCenterB, rieraSauloMat);
  if (rieraCenterMesh) roadsGroup.add(rieraCenterMesh);
  const rieraSideMesh = finalizeRibbon(rieraSideB, pedMat);
  if (rieraSideMesh) roadsGroup.add(rieraSideMesh);

  if (umbrellaSpots.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.05, 0.05, 2.3, 5);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0xe6e2da, roughness: 0.6 });
    const topGeo = new THREE.ConeGeometry(1.55, 0.55, 8);
    const topMat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, umbrellaSpots.length);
    const tops = new THREE.InstancedMesh(topGeo, topMat, umbrellaSpots.length);
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    umbrellaSpots.forEach((u, i) => {
      dummy.position.set(u.x, u.y + 1.15, u.z);
      dummy.rotation.set(0, hash(u.x, u.z) * Math.PI, 0.06);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(u.x, u.y + 2.25, u.z);
      dummy.updateMatrix();
      tops.setMatrixAt(i, dummy.matrix);
      col.setHex(u.color);
      tops.setColorAt(i, col);
    });
    detailsGroup.add(poles, tops);
  }

  // White zebra crosswalks (passos de vianants) on major roads
  if (crosswalkSpots.length > 0) {
    const stripeGeo = new THREE.PlaneGeometry(0.55, 3.2);
    stripeGeo.rotateX(-Math.PI / 2);
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xecece6,
      roughness: 0.85,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const stripesPerWalk = 6;
    const stripes = new THREE.InstancedMesh(stripeGeo, stripeMat, crosswalkSpots.length * stripesPerWalk);
    const dummy = new THREE.Object3D();
    crosswalkSpots.forEach((cw, idx) => {
      const cosA = Math.cos(cw.angle);
      const sinA = Math.sin(cw.angle);
      for (let s = 0; s < stripesPerWalk; s++) {
        const off = ((s / (stripesPerWalk - 1)) - 0.5) * (cw.width - 1.2);
        dummy.position.set(cw.x + cosA * off, cw.y, cw.z - sinA * off);
        dummy.rotation.set(0, cw.angle, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        stripes.setMatrixAt(idx * stripesPerWalk + s, dummy.matrix);
      }
    });
    roadsGroup.add(stripes);
  }

  // Catalan street benches (bancs) along Riera de Premià & central plazas
  const plazaCenters: [number, number][] = [
    [-80.1, 173.1], // Plaça de l'Ajuntament
    [28.8, -126.8], // Plaça dels Països Catalans
  ];
  for (const [px, pz] of plazaCenters) {
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3 + 0.3;
      const bx = px + Math.cos(a) * 14;
      const bz = pz + Math.sin(a) * 14;
      benchSpots.push({ x: bx, y: terrain.heightAt(bx, bz) + 0.3, z: bz, angle: -a });
    }
  }
  if (benchSpots.length > 0) {
    const seatGeo = new THREE.BoxGeometry(1.9, 0.14, 0.55);
    const backGeo = new THREE.BoxGeometry(1.9, 0.42, 0.1);
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x8a6142, roughness: 0.88 });
    const seats = new THREE.InstancedMesh(seatGeo, woodMat, benchSpots.length);
    const backs = new THREE.InstancedMesh(backGeo, woodMat, benchSpots.length);
    seats.castShadow = true;
    const dummy = new THREE.Object3D();
    benchSpots.forEach((b, i) => {
      dummy.position.set(b.x, b.y + 0.46, b.z);
      dummy.rotation.set(0, b.angle, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      seats.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x - Math.sin(b.angle) * 0.24, b.y + 0.72, b.z - Math.cos(b.angle) * 0.24);
      dummy.updateMatrix();
      backs.setMatrixAt(i, dummy.matrix);
    });
    detailsGroup.add(seats, backs);
  }

  // Outdoor Catalan café terraces (terrasses with tables & cream parasols) in Plaça de l'Ajuntament, Riera & Països Catalans
  const cafeZones: [number, number][] = [
    [-72, 184],
    [-88, 188],
    [-286, 174],
    [-308, 112],
    [22, -120],
    [36, -134],
  ];
  const tableGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.08, 10);
  const legGeo = new THREE.CylinderGeometry(0.06, 0.18, 0.75, 6);
  const canopyGeo = new THREE.ConeGeometry(1.45, 0.45, 8);
  const tableMat = new THREE.MeshStandardMaterial({ color: 0xeae6de, roughness: 0.6 });
  const ironMat = new THREE.MeshStandardMaterial({ color: 0x2f353b, roughness: 0.5, metalness: 0.6 });
  const canopyMat = new THREE.MeshStandardMaterial({ color: 0xf0eadc, roughness: 0.85 });

  const totalTables = cafeZones.length * 4;
  const tables = new THREE.InstancedMesh(tableGeo, tableMat, totalTables);
  const legs = new THREE.InstancedMesh(legGeo, ironMat, totalTables);
  const canopies = new THREE.InstancedMesh(canopyGeo, canopyMat, totalTables);
  canopies.castShadow = true;
  const tDummy = new THREE.Object3D();
  let tIdx = 0;
  for (const [cx, cz] of cafeZones) {
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const tx = cx + (c - 0.5) * 3.4;
        const tz = cz + (r - 0.5) * 3.4;
        const ty = terrain.heightAt(tx, tz) + 0.32;
        tDummy.position.set(tx, ty + 0.76, tz);
        tDummy.rotation.set(0, 0, 0);
        tDummy.scale.setScalar(1);
        tDummy.updateMatrix();
        tables.setMatrixAt(tIdx, tDummy.matrix);

        tDummy.position.set(tx, ty + 0.38, tz);
        tDummy.updateMatrix();
        legs.setMatrixAt(tIdx, tDummy.matrix);

        tDummy.position.set(tx, ty + 2.35, tz);
        tDummy.updateMatrix();
        canopies.setMatrixAt(tIdx, tDummy.matrix);
        tIdx++;
      }
    }
  }
  detailsGroup.add(tables, legs, canopies);

  buildFlatPolygons(
    beaches,
    0.22,
    14,
    new THREE.MeshStandardMaterial({
      map: pbr.sand.map,
      normalMap: pbr.sand.normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.94,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      side: THREE.DoubleSide,
    }),
  );

  buildFlatPolygons(
    greens,
    0.24,
    12,
    new THREE.MeshStandardMaterial({
      map: pbr.grass.map,
      roughness: 0.92,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      side: THREE.DoubleSide,
    }),
  );

  // Instanced Streetlamps
  const lampBulbMaterial = new THREE.MeshStandardMaterial({
    color: 0xfff0cc,
    emissive: new THREE.Color(0xffbe55),
    emissiveIntensity: 0.2,
    roughness: 0.2,
  });
  if (lampSpots.length > 0) {
    const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 6.2, 6);
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a3137, roughness: 0.5, metalness: 0.7 });
    const bulbGeo = new THREE.SphereGeometry(0.32, 8, 8);
    const poles = new THREE.InstancedMesh(poleGeo, poleMat, lampSpots.length);
    const bulbs = new THREE.InstancedMesh(bulbGeo, lampBulbMaterial, lampSpots.length);
    const dummy = new THREE.Object3D();

    lampSpots.forEach((s, i) => {
      dummy.position.set(s.x, s.y + 3.1, s.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.x, s.y + 6.3, s.z);
      dummy.updateMatrix();
      bulbs.setMatrixAt(i, dummy.matrix);
    });
    detailsGroup.add(poles, bulbs);
  }

  // Instanced Parked Cars
  if (carSpots.length > 0) {
    const bodyGeo = new THREE.BoxGeometry(1.75, 0.72, 4.1);
    const bodyMat = new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0.45 });
    const cabinGeo = new THREE.BoxGeometry(1.48, 0.56, 2.0);
    const cabinMat = new THREE.MeshStandardMaterial({ color: 0x24303a, roughness: 0.18, metalness: 0.3 });

    const bodies = new THREE.InstancedMesh(bodyGeo, bodyMat, carSpots.length);
    const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, carSpots.length);
    bodies.castShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    carSpots.forEach((c, i) => {
      dummy.position.set(c.x, c.y + 0.46, c.z);
      dummy.rotation.set(0, c.angle, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bodies.setMatrixAt(i, dummy.matrix);
      col.setHex(c.color);
      bodies.setColorAt(i, col);

      dummy.position.set(c.x, c.y + 1.05, c.z);
      dummy.updateMatrix();
      cabins.setMatrixAt(i, dummy.matrix);
    });
    detailsGroup.add(bodies, cabins);
  }

  // Instanced Trees (Mediterranean pines/plane trees + coastal palm trees)
  const regularTrees: { x: number; y: number; z: number }[] = [];
  const palmTrees: { x: number; y: number; z: number }[] = [];

  for (const [x, z] of osmTrees) {
    const y = terrain.heightAt(x, z);
    if (z > 190 && y < 7) palmTrees.push({ x, y, z });
    else regularTrees.push({ x, y, z });
  }
  for (const t of streetTrees) {
    if (t.palm) palmTrees.push(t);
    else regularTrees.push(t);
  }

  if (regularTrees.length > 0) {
    // Botanical alpha-tested crossed foliage cards (3 angled leaf clusters per tree — soft, organic & photographic)
    const trunkGeo = new THREE.CylinderGeometry(0.18, 0.34, 4.0, 6);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4a3a, roughness: 0.94 });
    const cardGeo = new THREE.PlaneGeometry(6.8, 6.4);
    const foliageMat = new THREE.MeshStandardMaterial({
      map: pbr.foliage,
      alphaTest: 0.42,
      side: THREE.DoubleSide,
      roughness: 0.92,
      metalness: 0.0,
    });

    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, regularTrees.length);
    const crowns = new THREE.InstancedMesh(cardGeo, foliageMat, regularTrees.length * 3);
    crowns.castShadow = true;
    crowns.receiveShadow = true;

    const dummy = new THREE.Object3D();
    const col = new THREE.Color();

    regularTrees.forEach((t, i) => {
      const s = 0.72 + hash(t.x, t.z) * 0.72;
      const rot = hash(t.z, t.x) * Math.PI * 2;
      dummy.position.set(t.x, t.y + 2.0 * s, t.z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(s, s, s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      // Two crossed vertical cards + one gently tilted canopy crown card
      for (let k = 0; k < 3; k++) {
        if (k < 2) {
          dummy.position.set(t.x, t.y + 5.1 * s, t.z);
          dummy.rotation.set(0, rot + (k * Math.PI) / 2, 0);
          dummy.scale.set(s, s, s);
        } else {
          dummy.position.set(t.x, t.y + 5.9 * s, t.z);
          dummy.rotation.set(Math.PI / 2 - 0.18, rot + 0.6, 0, 'YXZ');
          dummy.scale.set(s * 0.96, s * 0.96, s * 0.96);
        }
        dummy.updateMatrix();
        crowns.setMatrixAt(i * 3 + k, dummy.matrix);

        // Natural Mediterranean pine / olive / plane-tree tint variation
        col.setHSL(
          0.24 + hash(t.x + k, t.z) * 0.08,
          0.16 + hash(t.z, t.x + k) * 0.14,
          0.74 + hash(t.x, t.z + k) * 0.22,
        );
        crowns.setColorAt(i * 3 + k, col);
      }
    });
    detailsGroup.add(trunks, crowns);
  }

  if (palmTrees.length > 0) {
    // Realistic Mediterranean coastal palms with 7 serrated alpha-tested arching fronds
    const pTrunkGeo = new THREE.CylinderGeometry(0.16, 0.3, 7.6, 7);
    const pTrunkMat = new THREE.MeshStandardMaterial({ color: 0x7b634b, roughness: 0.92 });
    const frondGeo = new THREE.PlaneGeometry(1.9, 4.2);
    frondGeo.rotateX(-Math.PI / 2);
    frondGeo.translate(0, 0, 1.9);
    const frondMat = new THREE.MeshStandardMaterial({
      map: pbr.palmFrond,
      alphaTest: 0.35,
      side: THREE.DoubleSide,
      roughness: 0.86,
    });

    const trunks = new THREE.InstancedMesh(pTrunkGeo, pTrunkMat, palmTrees.length);
    const fronds = new THREE.InstancedMesh(frondGeo, frondMat, palmTrees.length * 7);
    fronds.castShadow = true;

    const dummy = new THREE.Object3D();
    palmTrees.forEach((p, i) => {
      const s = 0.85 + hash(p.x, p.z) * 0.4;
      const baseRot = hash(p.z, p.x) * Math.PI * 2;
      dummy.position.set(p.x, p.y + 3.8 * s, p.z);
      dummy.rotation.set(0.05, baseRot, 0.04);
      dummy.scale.setScalar(s);
      dummy.updateMatrix();
      trunks.setMatrixAt(i, dummy.matrix);

      for (let f = 0; f < 7; f++) {
        const yaw = baseRot + (f * Math.PI * 2) / 7;
        dummy.position.set(p.x, p.y + 7.5 * s, p.z);
        dummy.rotation.set(0.3 + (f % 2) * 0.16, yaw, 0, 'YXZ');
        dummy.scale.setScalar(s);
        dummy.updateMatrix();
        fronds.setMatrixAt(i * 7 + f, dummy.matrix);
      }
    });
    detailsGroup.add(trunks, fronds);
  }

  // Animated Rodalies R1 commuter train gliding along the coastal railway
  const trainGroup = new THREE.Group();
  const carMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f4, roughness: 0.3, metalness: 0.25 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xe86b1a, roughness: 0.4 });
  for (let c = -2; c <= 2; c++) {
    const coach = new THREE.Mesh(new THREE.BoxGeometry(2.9, 3.4, 15.5), carMat);
    coach.position.set(0, 2.0, c * 16.5);
    coach.castShadow = true;
    trainGroup.add(coach);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.98, 0.55, 15.5), stripeMat);
    stripe.position.set(0, 1.3, c * 16.5);
    trainGroup.add(stripe);
  }
  if (longestRail.length >= 2) detailsGroup.add(trainGroup);

  // Precompute cumulative distances along longest rail for smooth train motion
  const railCum: number[] = [0];
  for (let i = 1; i < longestRail.length; i++) {
    const [x1, z1] = longestRail[i - 1];
    const [x2, z2] = longestRail[i];
    railCum.push(railCum[i - 1] + Math.hypot(x2 - x1, z2 - z1));
  }
  const railTotal = railCum[railCum.length - 1] || 1;

  function updateTraffic(elapsed: number) {
    if (longestRail.length < 2) return;
    // Ping-pong along the R1 coastal line at ~18 m/s
    const cycle = (elapsed * 18) % (railTotal * 2);
    const dist = cycle <= railTotal ? cycle : railTotal * 2 - cycle;
    let idx = 0;
    while (idx < railCum.length - 2 && railCum[idx + 1] < dist) idx++;
    const segLen = Math.max(0.001, railCum[idx + 1] - railCum[idx]);
    const t = (dist - railCum[idx]) / segLen;
    const [x1, z1] = longestRail[idx];
    const [x2, z2] = longestRail[idx + 1];
    const x = x1 + (x2 - x1) * t;
    const z = z1 + (z2 - z1) * t;
    trainGroup.position.set(x, terrain.heightAt(x, z) + 0.25, z);
    trainGroup.rotation.y = Math.atan2(x2 - x1, z2 - z1);
  }

  return {
    roadsGroup,
    detailsGroup,
    roadMaterials: [majorMat, streetMat, pedMat, sidewalkMat],
    lampBulbMaterial,
    updateTraffic,
  };
}
