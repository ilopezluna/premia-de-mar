import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { Building, WorldMeta } from './types';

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

// Snap exact Catastro building height to integer floor count (4 floors per UV tile -> 0.25 V per floor)
export function floorsForHeight(height: number): number {
  if (height <= 4.6) return 1;
  return Math.max(1, Math.round((height - 0.8) / 3.1));
}

// Snap facade wall length to exact integer window bays (~3.4m per bay, 4 bays per UV tile)
export function windowBaysForLength(len: number): number {
  return Math.max(1, Math.round(len / 3.4));
}

function pushQuad(
  bucket: MeshBucket,
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  p4: [number, number, number],
  n: [number, number, number],
  cBottom: [number, number, number],
  cTop: [number, number, number],
) {
  bucket.pos.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
  for (let i = 0; i < 6; i++) bucket.norm.push(...n);
  bucket.col.push(...cBottom, ...cBottom, ...cTop, ...cBottom, ...cTop, ...cTop);
}

function finalizeBucket(
  bucket: MeshBucket,
  mat: THREE.MeshStandardMaterial,
  withUv: boolean,
  withColor: boolean,
): THREE.Mesh {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(bucket.pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(bucket.norm, 3));
  if (withUv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(bucket.uv, 2));
  if (withColor) geo.setAttribute('color', new THREE.Float32BufferAttribute(bucket.col, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Pure real-data buildings: Catastro footprints + PNOA-LiDAR heights + ICGC orthophoto roofs + OSM finishes
export function buildArchitecture(
  buildings: Building[],
  terrain: TerrainSampler,
  meta: WorldMeta,
  orthoTexture: THREE.Texture,
  excludeIndices?: Set<number>,
): BuiltBuildings {
  const group = new THREE.Group();
  const wallBucket = makeBucket();
  const roofBucket = makeBucket();

  const defaultWallBot: [number, number, number] = [0.80, 0.79, 0.77];
  const defaultWallTop: [number, number, number] = [0.95, 0.94, 0.92];
  const tmpColor = new THREE.Color();

  for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
    if (excludeIndices?.has(bIdx)) continue;
    const b = buildings[bIdx];
    const ring = b.p;
    if (ring.length < 3) continue;

    let cx = 0;
    let cz = 0;
    for (const [x, z] of ring) {
      cx += x;
      cz += z;
    }
    cx /= ring.length;
    cz /= ring.length;

    const baseElev = terrain.heightAt(cx, cz);
    const foundationY = baseElev - 2.6;
    const roofY = baseElev + b.h;

    let wallBot = defaultWallBot;
    let wallTop = defaultWallTop;
    if (b.wc) {
      tmpColor.set(b.wc);
      wallTop = [tmpColor.r, tmpColor.g, tmpColor.b];
      wallBot = [tmpColor.r * 0.82, tmpColor.g * 0.82, tmpColor.b * 0.82];
    }

    let area2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
    }
    const pts = area2 > 0 ? [...ring].reverse() : ring;

    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;

      const nx = -dz / len;
      const nz = dx / len;

      pushQuad(
        wallBucket,
        [x1, foundationY, z1],
        [x2, foundationY, z2],
        [x2, roofY, z2],
        [x1, roofY, z1],
        [nx, 0, nz],
        wallBot,
        wallTop,
      );
    }

    // Project real ICGC aerial orthophoto directly onto every roof using aligned world-space UVs
    const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    for (const [a, bIdx2, cIdx] of faces) {
      const pa = pts[a];
      const pb = pts[bIdx2];
      const pc = pts[cIdx];
      roofBucket.pos.push(pa[0], roofY, pa[1], pb[0], roofY, pb[1], pc[0], roofY, pc[1]);
      for (let k = 0; k < 3; k++) roofBucket.norm.push(0, 1, 0);
      roofBucket.uv.push(
        (pa[0] - terrain.offsetX) / meta.widthM + 0.5,
        0.5 - (pa[1] - terrain.offsetZ) / meta.heightM,
        (pb[0] - terrain.offsetX) / meta.widthM + 0.5,
        0.5 - (pb[1] - terrain.offsetZ) / meta.heightM,
        (pc[0] - terrain.offsetX) / meta.widthM + 0.5,
        0.5 - (pc[1] - terrain.offsetZ) / meta.heightM,
      );
    }
  }

  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.9,
    metalness: 0.02,
    vertexColors: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: orthoTexture,
    color: 0xffffff,
    roughness: 0.88,
    metalness: 0.03,
    side: THREE.DoubleSide,
  });

  if (wallBucket.pos.length > 0) group.add(finalizeBucket(wallBucket, wallMat, false, true));
  if (roofBucket.pos.length > 0) group.add(finalizeBucket(roofBucket, roofMat, true, false));

  return { group, wallMaterials: [wallMat], roofMaterials: [roofMat] };
}
