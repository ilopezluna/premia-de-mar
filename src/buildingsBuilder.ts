import * as THREE from 'three';
import { classifyFromOrthoRgb, type OrthoColorSampler } from './orthoSampler';
import type { FacadeStyle, PbrLibrary } from './pbrTextures';
import { LANDMARKS } from './places';
import type { TerrainSampler } from './terrain';
import type { Building } from './types';

export interface BuiltBuildings {
  group: THREE.Group;
  wallMaterials: THREE.MeshStandardMaterial[];
  roofMaterials: THREE.MeshStandardMaterial[];
}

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

function effectiveHeight(b: Building): number {
  return b.h;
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
  orthoSampler: OrthoColorSampler,
): BuiltBuildings {
  const group = new THREE.Group();
  const heroExclusion = [
    { lm: LANDMARKS.find((l) => l.id === 'sant-cristofol')!, r: 22 },
    { lm: LANDMARKS.find((l) => l.id === 'can-manent')!, r: 21 },
    { lm: LANDMARKS.find((l) => l.id === 'museu-estampacio')!, r: 24 },
    { lm: LANDMARKS.find((l) => l.id === 'masia-ribas')!, r: 20 },
    { lm: LANDMARKS.find((l) => l.id === 'estacio-rodalies')!, r: 19 },
  ];

  const wallBuckets: Record<FacadeStyle, MeshBucket> = {
    casaDeCos: makeBucket(),
    obraVista: makeBucket(),
    eixampleStucco: makeBucket(),
    coastalWhite: makeBucket(),
    modernGray: makeBucket(),
    industrial: makeBucket(),
  };
  const pitchedRoofBucket = makeBucket();
  const flatRoofBucket = makeBucket();

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  for (const b of buildings) {
    const ring = b.p;
    if (ring.length < 3) continue;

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

    // Skip generic OSM footprints where handcrafted photo-textured hero landmarks sit
    if (heroExclusion.some((h) => Math.hypot(cx - h.lm.x, cz - h.lm.z) < h.r)) continue;

    const spanW = maxX - minX;
    const spanD = maxZ - minZ;
    const spanMin = Math.min(spanW, spanD);
    const seed = hash2(cx, cz);
    const height = effectiveHeight(b);

    // Sample the real ICGC orthophoto pixel at this building's centroid
    const [or, og, ob] = orthoSampler.sampleRgb(cx, cz);
    const profile = classifyFromOrthoRgb(or, og, ob, b.k, height, seed);
    const style = profile.style;

    const baseElev = terrain.heightAt(cx, cz);
    const foundationY = baseElev - 2.6;
    const roofY = baseElev + height;
    const bucket = wallBuckets[style];

    const [wr, wg, wb] = profile.wallColor;
    // Gentle contact ambient occlusion at street base (keeps Mediterranean walls bright and luminous)
    const cBot: [number, number, number] = [wr * 0.72, wg * 0.71, wb * 0.7];
    const cTop: [number, number, number] = [wr, wg, wb];

    // Ensure CCW winding (viewed from +Y above) so exterior walls & normals point outward
    let area2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
    }
    const pts = area2 > 0 ? [...ring].reverse() : ring;

    // Pitched clay-tile roof only where OSM specifies or real orthophoto shows terracotta tiles on low houses
    const isPitched =
      b.r === 'gabled' ||
      b.r === 'hipped' ||
      (profile.isTerracottaRoof && height <= 10.5 && spanW < 24 && spanD < 24 && pts.length <= 10);

    const parapetH = isPitched ? 0 : 0.9;
    const wallTopY = roofY + parapetH;

    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;

      const nx = -dz / len;
      const nz = dx / len;
      const uSpan = Math.max(0.5, Math.round(len / 9.5));
      const vTop = Math.max(1, Math.round((wallTopY - baseElev) / 11));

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
      const ridgeH = Math.min(3.0, Math.max(1.2, spanMin * 0.21));
      const apexY = roofY + ridgeH;
      const rc: [number, number, number] = profile.roofColor;
      const rcEave: [number, number, number] = [rc[0] * 0.85, rc[1] * 0.85, rc[2] * 0.85];

      for (let i = 0; i < pts.length; i++) {
        const [x1, z1] = pts[i];
        const [x2, z2] = pts[(i + 1) % pts.length];
        tmpA.set(x2 - x1, 0, z2 - z1);
        tmpB.set(cx - x1, ridgeH, cz - z1);
        tmpN.crossVectors(tmpB, tmpA).normalize();
        if (tmpN.y < 0) tmpN.negate();

        const edgeLen = Math.hypot(x2 - x1, z2 - z1);
        const slopeLen = Math.hypot((x1 + x2) / 2 - cx, (z1 + z2) / 2 - cz, ridgeH);

        pitchedRoofBucket.pos.push(x1, roofY, z1, x2, roofY, z2, cx, apexY, cz);
        for (let k = 0; k < 3; k++) pitchedRoofBucket.norm.push(tmpN.x, tmpN.y, tmpN.z);
        pitchedRoofBucket.uv.push(0, 0, edgeLen / 5, 0, edgeLen / 10, slopeLen / 5);
        pitchedRoofBucket.col.push(...rcEave, ...rcEave, ...rc);
      }
    } else {
      // Flat Catalan terrat tinted directly with the building's real ICGC aerial roof color
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      const rc: [number, number, number] = profile.roofColor;

      for (const [a, bIdx, cIdx] of faces) {
        const pa = pts[a];
        const pb = pts[bIdx];
        const pc = pts[cIdx];
        flatRoofBucket.pos.push(pa[0], roofY, pa[1], pb[0], roofY, pb[1], pc[0], roofY, pc[1]);
        for (let k = 0; k < 3; k++) {
          flatRoofBucket.norm.push(0, 1, 0);
          flatRoofBucket.col.push(...rc);
        }
        flatRoofBucket.uv.push(pa[0] / 8, pa[1] / 8, pb[0] / 8, pb[1] / 8, pc[0] / 8, pc[1] / 8);
      }

      // Rooftop stairwell penthouse (casetó) on most flat Catalan apartment blocks
      if (spanW > 10 && spanD > 10 && seed > 0.25) {
        const pw = Math.min(5.2, spanW * 0.26);
        const pd = Math.min(4.4, spanD * 0.26);
        const ph = 2.3 + seed * 1.1;
        const x1 = cx - pw / 2;
        const x2 = cx + pw / 2;
        const z1 = cz - pd / 2;
        const z2 = cz + pd / 2;
        const cP: [number, number, number] = [0.88, 0.86, 0.82];
        const cPTop: [number, number, number] = [0.96, 0.94, 0.9];

        pushQuad(flatRoofBucket, [x1, roofY, z2], [x2, roofY, z2], [x2, roofY + ph, z2], [x1, roofY + ph, z2], [0, 0, 1], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z1], [x1, roofY, z1], [x1, roofY + ph, z1], [x2, roofY + ph, z1], [0, 0, -1], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z2], [x2, roofY, z1], [x2, roofY + ph, z1], [x2, roofY + ph, z2], [1, 0, 0], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY, z1], [x1, roofY, z2], [x1, roofY + ph, z2], [x1, roofY + ph, z1], [-1, 0, 0], 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY + ph, z2], [x2, roofY + ph, z2], [x2, roofY + ph, z1], [x1, roofY + ph, z1], [0, 1, 0], 1, 0, 1, cPTop, cPTop);
      }
    }
  }

  const wallMaterials: THREE.MeshStandardMaterial[] = [];
  (['casaDeCos', 'obraVista', 'eixampleStucco', 'coastalWhite', 'modernGray', 'industrial'] as FacadeStyle[]).forEach(
    (style) => {
      const bucket = wallBuckets[style];
      if (bucket.pos.length === 0) return;
      const set = pbr.facades[style];
      const mat = new THREE.MeshStandardMaterial({
        map: set.map,
        bumpMap: set.bumpMap,
        bumpScale: style === 'obraVista' ? 0.34 : 0.24,
        roughnessMap: set.roughnessMap,
        roughness: 0.9,
        metalness: style === 'modernGray' ? 0.14 : 0.06,
        emissiveMap: set.emissiveMap,
        emissive: new THREE.Color(0xffc974),
        emissiveIntensity: 0.15,
        vertexColors: true,
      });
      wallMaterials.push(mat);
      group.add(finalizeBucket(bucket, mat));
    },
  );

  const roofMaterials: THREE.MeshStandardMaterial[] = [];
  if (pitchedRoofBucket.pos.length > 0) {
    const mat = new THREE.MeshStandardMaterial({
      map: pbr.terracottaRoof.map,
      normalMap: pbr.terracottaRoof.normalMap,
      normalScale: new THREE.Vector2(0.85, 0.85),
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
      bumpScale: 0.22,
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
