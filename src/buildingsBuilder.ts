import * as THREE from 'three';
import type { PbrLibrary } from './pbrTextures';
import { LANDMARKS } from './places';
import type { TerrainSampler } from './terrain';
import type { Building } from './types';

export interface BuiltBuildings {
  group: THREE.Group;
  wallMaterials: THREE.MeshStandardMaterial[];
  roofMaterials: THREE.MeshStandardMaterial[];
}

type FacadeStyle = 'townhouse' | 'apartments' | 'coastal' | 'civic';

interface MeshBucket {
  pos: number[];
  norm: number[];
  uv: number[];
  col: number[];
}

function makeBucket(): MeshBucket {
  return { pos: [], norm: [], uv: [], col: [] };
}

function hash2(x: number, z: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233) * 43758.5453;
  return s - Math.floor(s);
}

const STYLE_TINTS: Record<FacadeStyle, number[]> = {
  townhouse: [0xf7e7cf, 0xf0d5b5, 0xead0b8, 0xf5ece0, 0xe8c4a0, 0xe4d5c3],
  apartments: [0xeee2d1, 0xe3cfba, 0xdccbb8, 0xf2e9dc, 0xd9c2ad],
  coastal: [0xf8f6f2, 0xf2ede4, 0xede6da, 0xf6f0e6],
  civic: [0xe6dac4, 0xdacbb0, 0xd6d2ca, 0xe0d0b8],
};

function chooseStyle(b: Building, cz: number, seed: number): FacadeStyle {
  if (b.k === 'church' || b.k === 'civic' || b.k === 'industrial') return 'civic';
  if (b.k === 'house' || b.h <= 8.5) return 'townhouse';
  // Closer to the coast (+Z > 150) has more bright coastal whitewashed blocks
  if (cz > 140 && seed > 0.35) return 'coastal';
  return seed > 0.72 ? 'coastal' : 'apartments';
}

function pushQuad(
  bucket: MeshBucket,
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  p4: [number, number, number],
  n: [number, number, number],
  uSpan: number,
  vBottom: number,
  vTop: number,
  cBottom: [number, number, number],
  cTop: [number, number, number],
) {
  bucket.pos.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
  for (let i = 0; i < 6; i++) bucket.norm.push(...n);
  bucket.uv.push(0, vBottom, uSpan, vBottom, uSpan, vTop, 0, vBottom, uSpan, vTop, 0, vTop);
  bucket.col.push(...cBottom, ...cBottom, ...cTop, ...cBottom, ...cTop, ...cTop);
}

function finalizeBucket(bucket: MeshBucket, mat: THREE.MeshStandardMaterial): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.norm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(bucket.col, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

export function buildArchitecture(
  buildings: Building[],
  terrain: TerrainSampler,
  pbr: PbrLibrary,
): BuiltBuildings {
  const group = new THREE.Group();
  const church = LANDMARKS[0]; // Església de Sant Cristòfol (custom hero model)

  const wallBuckets: Record<FacadeStyle, MeshBucket> = {
    townhouse: makeBucket(),
    apartments: makeBucket(),
    coastal: makeBucket(),
    civic: makeBucket(),
  };
  const pitchedRoofBucket = makeBucket();
  const flatRoofBucket = makeBucket();

  const color = new THREE.Color();
  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  for (const b of buildings) {
    const ring = b.p;
    if (ring.length < 3) continue;

    // Centroid + bounding radius
    let cx = 0;
    let cz = 0;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of ring) {
      cx += x;
      cz += z;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    cx /= ring.length;
    cz /= ring.length;

    // Skip the generic OSM footprint right where our detailed Sant Cristòfol hero model sits
    if (Math.hypot(cx - church.x, cz - church.z) < 20) continue;

    const baseElev = terrain.heightAt(cx, cz);
    const foundationY = baseElev - 2.6; // sunk into hills so buildings never float
    const roofY = baseElev + b.h;
    const seed = hash2(cx, cz);
    const style = chooseStyle(b, cz, seed);
    const bucket = wallBuckets[style];

    const pal = STYLE_TINTS[style];
    color.setHex(pal[Math.floor(seed * pal.length) % pal.length]);
    const wr = color.r;
    const wg = color.g;
    const wb = color.b;
    // Contact Ambient Occlusion at street base (0.58) -> full brightness at upper facade
    const cBot: [number, number, number] = [wr * 0.6, wg * 0.59, wb * 0.58];
    const cTop: [number, number, number] = [wr, wg, wb];

    // Ensure CCW winding (viewed from +Y above) so exterior wall faces & normals point OUTWARD
    let area2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
    }
    const pts = area2 > 0 ? [...ring].reverse() : ring;

    const spanW = maxX - minX;
    const spanD = maxZ - minZ;
    const isPitched =
      b.r === 'gabled' ||
      b.r === 'hipped' ||
      ((b.k === 'house' || b.h <= 10.5) && spanW < 34 && spanD < 34 && pts.length <= 10 && seed > 0.25);

    const parapetH = isPitched ? 0 : 0.75;
    const wallTopY = roofY + parapetH;

    // Exterior walls with AO gradient
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;

      const nx = -dz / len;
      const nz = dx / len;
      const uSpan = Math.max(0.5, Math.round(len / 10));
      const vTop = Math.max(1, Math.round((wallTopY - baseElev) / 11.5));

      pushQuad(
        bucket,
        [x1, foundationY, z1],
        [x2, foundationY, z2],
        [x2, wallTopY, z2],
        [x1, wallTopY, z1],
        [nx, 0, nz],
        uSpan,
        0,
        vTop,
        cBot,
        cTop,
      );
    }

    if (isPitched) {
      // Hipped/pyramidal Mediterranean terracotta clay roof rising to ridge apex
      const ridgeH = Math.min(3.8, Math.max(1.5, Math.min(spanW, spanD) * 0.24));
      const apexY = roofY + ridgeH;
      const tint = 0.86 + seed * 0.26;
      const rc: [number, number, number] = [tint, tint * 0.96, tint * 0.92];
      const rcEave: [number, number, number] = [rc[0] * 0.82, rc[1] * 0.82, rc[2] * 0.82];

      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[(i + 1) % pts.length];
        // Triangle (x1, roofY, z1) -> (x2, roofY, z2) -> (cx, apexY, cz)
        tmpA.set(x2 - x1, 0, z2 - z1);
        tmpB.set(cx - x1, ridgeH, cz - z1);
        tmpN.crossVectors(tmpB, tmpA).normalize();
        if (tmpN.y < 0) tmpN.negate();

        const edgeLen = Math.hypot(x2 - x1, z2 - z1);
        const slopeLen = Math.hypot((x1 + x2) / 2 - cx, (z1 + z2) / 2 - cz, ridgeH);

        // CCW viewed from outside/above: (p1, p2, apex)
        pitchedRoofBucket.pos.push(x1, roofY, z1, x2, roofY, z2, cx, apexY, cz);
        for (let k = 0; k < 3; k++) pitchedRoofBucket.norm.push(tmpN.x, tmpN.y, tmpN.z);
        pitchedRoofBucket.uv.push(0, 0, edgeLen / 5, 0, edgeLen / 10, slopeLen / 5);
        pitchedRoofBucket.col.push(...rcEave, ...rcEave, ...rc);
      }
    } else {
      // Flat Mediterranean terrat with subtle rooftop penthouse (casetó)
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      const rTone = 0.88 + seed * 0.2;
      const rc: [number, number, number] = [rTone, rTone * 0.98, rTone * 0.95];

      for (const [a, bIdx, cIdx] of faces) {
        const pa = pts[a];
        const pb = pts[bIdx];
        const pc = pts[cIdx];
        // Upward-facing winding (+Y)
        flatRoofBucket.pos.push(pa[0], roofY, pa[1], pb[0], roofY, pb[1], pc[0], roofY, pc[1]);
        for (let k = 0; k < 3; k++) {
          flatRoofBucket.norm.push(0, 1, 0);
          flatRoofBucket.col.push(...rc);
        }
        flatRoofBucket.uv.push(pa[0] / 8, pa[1] / 8, pb[0] / 8, pb[1] / 8, pc[0] / 8, pc[1] / 8);
      }

      // Add a rooftop stairwell penthouse / utility box on larger flat-roof buildings
      if (spanW > 11 && spanD > 11 && seed > 0.35) {
        const pw = Math.min(4.8, spanW * 0.26);
        const pd = Math.min(4.2, spanD * 0.26);
        const ph = 2.2 + (seed - 0.35) * 1.4;
        const x1 = cx - pw / 2;
        const x2 = cx + pw / 2;
        const z1 = cz - pd / 2;
        const z2 = cz + pd / 2;
        const cP: [number, number, number] = [0.85, 0.83, 0.8];
        const cPTop: [number, number, number] = [0.95, 0.93, 0.9];

        // 4 sides + top into flatRoofBucket so it's 0 extra draw calls
        pushQuad(flatRoofBucket, [x1, roofY, z2], [x2, roofY, z2], [x2, roofY + ph, z2], [x1, roofY + ph, z2], [0, 0, 1], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z1], [x1, roofY, z1], [x1, roofY + ph, z1], [x2, roofY + ph, z1], [0, 0, -1], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z2], [x2, roofY, z1], [x2, roofY + ph, z1], [x2, roofY + ph, z2], [1, 0, 0], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY, z1], [x1, roofY, z2], [x1, roofY + ph, z2], [x1, roofY + ph, z1], [-1, 0, 0], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY + ph, z2], [x2, roofY + ph, z2], [x2, roofY + ph, z1], [x1, roofY + ph, z1], [0, 1, 0], 1, 0, 1, cPTop, cPTop);
      }
    }
  }

  const wallMaterials: THREE.MeshStandardMaterial[] = [];
  (['townhouse', 'apartments', 'coastal', 'civic'] as FacadeStyle[]).forEach((style) => {
    const bucket = wallBuckets[style];
    if (bucket.pos.length === 0) return;
    const set = pbr.facades[style];
    const mat = new THREE.MeshStandardMaterial({
      map: set.map,
      bumpMap: set.bumpMap,
      bumpScale: 0.25,
      roughnessMap: set.roughnessMap,
      roughness: 0.9,
      metalness: 0.08,
      emissiveMap: set.emissiveMap,
      emissive: new THREE.Color(0xffc974),
      emissiveIntensity: 0.15,
      vertexColors: true,
    });
    wallMaterials.push(mat);
    group.add(finalizeBucket(bucket, mat));
  });

  const roofMaterials: THREE.MeshStandardMaterial[] = [];
  if (pitchedRoofBucket.pos.length > 0) {
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.terracottaRoof.map,
      bumpMap: pbr.terracottaRoof.bumpMap,
      bumpScale: 0.38,
      roughnessMap: pbr.terracottaRoof.roughnessMap,
      roughness: 0.85,
      metalness: 0.04,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    roofMaterials.push(mat);
    group.add(finalizeBucket(pitchedRoofBucket, mat));
  }

  if (flatRoofBucket.pos.length > 0) {
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.flatRoof.map,
      bumpMap: pbr.flatRoof.bumpMap,
      bumpScale: 0.2,
      roughnessMap: pbr.flatRoof.roughnessMap,
      roughness: 0.88,
      metalness: 0.05,
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    roofMaterials.push(mat);
    group.add(finalizeBucket(flatRoofBucket, mat));
  }

  return { group, wallMaterials, roofMaterials };
}
