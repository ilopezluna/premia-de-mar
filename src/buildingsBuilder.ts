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
  uStart: number,
  uEnd: number,
  vBottom: number,
  vTop: number,
  cBottom: [number, number, number],
  cTop: [number, number, number],
) {
  bucket.pos.push(...p1, ...p2, ...p3, ...p1, ...p3, ...p4);
  for (let i = 0; i < 6; i++) bucket.norm.push(...n);
  bucket.uv.push(uStart, vBottom, uEnd, vBottom, uEnd, vTop, uStart, vBottom, uEnd, vTop, uStart, vTop);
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

interface BBox {
  idx: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export function buildArchitecture(
  buildings: Building[],
  terrain: TerrainSampler,
  pbr: PbrLibrary,
  orthoSampler: OrthoColorSampler,
): BuiltBuildings {
  const group = new THREE.Group();
  const ajuntLm = LANDMARKS.find((l) => l.id === 'ajuntament')!;
  const heroExclusion = [
    { x: LANDMARKS[0].x, z: LANDMARKS[0].z, r: 22 },
    { x: LANDMARKS.find((l) => l.id === 'can-manent')!.x, z: LANDMARKS.find((l) => l.id === 'can-manent')!.z, r: 21 },
    { x: LANDMARKS.find((l) => l.id === 'museu-estampacio')!.x, z: LANDMARKS.find((l) => l.id === 'museu-estampacio')!.z, r: 24 },
    { x: LANDMARKS.find((l) => l.id === 'masia-ribas')!.x, z: LANDMARKS.find((l) => l.id === 'masia-ribas')!.z, r: 20 },
    { x: LANDMARKS.find((l) => l.id === 'estacio-rodalies')!.x, z: LANDMARKS.find((l) => l.id === 'estacio-rodalies')!.z, r: 19 },
    { x: ajuntLm.x - 1.5, z: ajuntLm.z - 21, r: 18 },
    { x: LANDMARKS.find((l) => l.id === 'biblioteca')!.x, z: LANDMARKS.find((l) => l.id === 'biblioteca')!.z, r: 24 },
    { x: LANDMARKS.find((l) => l.id === 'pavello-municipal')!.x, z: LANDMARKS.find((l) => l.id === 'pavello-municipal')!.z, r: 28 },
    { x: 696.6, z: 218.2, r: 18 },
  ];

  // Build spatial grid of building bounding boxes to detect blind party walls (parets mitgeres)
  const CELL = 16;
  const grid = new Map<string, BBox[]>();
  const boxes: (BBox | null)[] = buildings.map((b, idx) => {
    if (b.p.length < 3) return null;
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const [x, z] of b.p) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    const box: BBox = { idx, minX, maxX, minZ, maxZ };
    const gx0 = Math.floor(minX / CELL);
    const gx1 = Math.floor(maxX / CELL);
    const gz0 = Math.floor(minZ / CELL);
    const gz1 = Math.floor(maxZ / CELL);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gz = gz0; gz <= gz1; gz++) {
        const key = `${gx},${gz}`;
        let arr = grid.get(key);
        if (!arr) {
          arr = [];
          grid.set(key, arr);
        }
        arr.push(box);
      }
    }
    return box;
  });

  function pointInRing(px: number, pz: number, ring: [number, number][]): boolean {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, zi] = ring[i];
      const [xj, zj] = ring[j];
      if ((zi > pz) !== (zj > pz) && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi) {
        inside = !inside;
      }
    }
    return inside;
  }

  function isPartyWall(ownerIdx: number, px: number, pz: number): boolean {
    const arr = grid.get(`${Math.floor(px / CELL)},${Math.floor(pz / CELL)}`);
    if (!arr) return false;
    for (const box of arr) {
      if (box.idx === ownerIdx) continue;
      if (px >= box.minX && px <= box.maxX && pz >= box.minZ && pz <= box.maxZ) {
        if (pointInRing(px, pz, buildings[box.idx].p)) return true;
      }
    }
    return false;
  }

  const wallBuckets: Record<FacadeStyle, MeshBucket> = {
    casaDeCos: makeBucket(),
    obraVista: makeBucket(),
    eixampleStucco: makeBucket(),
    coastalWhite: makeBucket(),
    modernGray: makeBucket(),
    industrial: makeBucket(),
  };
  const groundFloorBucket = makeBucket();
  const partyWallBucket = makeBucket();
  const pitchedRoofBucket = makeBucket();
  const flatRoofBucket = makeBucket();

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const tmpN = new THREE.Vector3();

  for (let bIdx = 0; bIdx < buildings.length; bIdx++) {
    const b = buildings[bIdx];
    const box = boxes[bIdx];
    const ring = b.p;
    if (!box || ring.length < 3) continue;

    let cx = 0;
    let cz = 0;
    for (const [x, z] of ring) {
      cx += x;
      cz += z;
    }
    cx /= ring.length;
    cz /= ring.length;

    if (heroExclusion.some((h) => Math.hypot(cx - h.x, cz - h.z) < h.r)) continue;

    const spanW = box.maxX - box.minX;
    const spanD = box.maxZ - box.minZ;
    const spanMin = Math.min(spanW, spanD);
    const seed = hash2(cx, cz);
    const height = b.h;
    const floors = floorsForHeight(height);

    const [or, og, ob] = orthoSampler.sampleRgb(cx, cz);
    const profile = classifyFromOrthoRgb(or, og, ob, b.k, height, seed);
    const style = profile.style;

    const baseElev = terrain.heightAt(cx, cz);
    const foundationY = baseElev - 2.6;
    const roofY = baseElev + height;
    const bucket = wallBuckets[style];

    const [wr, wg, wb] = profile.wallColor;
    const cBot: [number, number, number] = [wr * 0.74, wg * 0.73, wb * 0.72];
    const cTop: [number, number, number] = [wr, wg, wb];

    let area2 = 0;
    for (let i = 0; i < ring.length; i++) {
      const [x1, z1] = ring[i];
      const [x2, z2] = ring[(i + 1) % ring.length];
      area2 += x1 * z2 - x2 * z1;
    }
    const pts = area2 > 0 ? [...ring].reverse() : ring;

    const isPitched =
      b.r === 'gabled' ||
      b.r === 'hipped' ||
      (profile.isTerracottaRoof && height <= 10.5 && spanW < 24 && spanD < 24 && pts.length <= 10);

    const parapetH = isPitched ? 0 : 0.85;
    const wallTopY = roofY + parapetH;
    // Exact 1-row-per-floor V coordinate (4 floors = 1.0 V) anchored cleanly at ground level!
    const vTop = floors * 0.25;

    let uCursor = 0;
    for (let i = 0; i < pts.length; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[(i + 1) % pts.length];
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.08) continue;

      const nx = -dz / len;
      const nz = dx / len;
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;

      // Detect smooth curved facades (consecutive short chords turning < 35 deg) so curved roundabout corners keep seamless windows!
      const [px0, pz0] = pts[(i - 1 + pts.length) % pts.length];
      const [nx0, nz0] = pts[(i + 2) % pts.length];
      const pdx = x1 - px0;
      const pdz = z1 - pz0;
      const plen = Math.hypot(pdx, pdz) || 1;
      const ndx = nx0 - x2;
      const ndz = nz0 - z2;
      const nlen = Math.hypot(ndx, ndz) || 1;
      const prevDot = (pdx * dx + pdz * dz) / (plen * len);
      const nextDot = (dx * ndx + dz * ndz) / (len * nlen);
      const isCurved = prevDot > 0.82 || nextDot > 0.82;

      // Blind party walls (true mitgeres touching neighbor's polygon), sharp narrow returns (<2.6m), or 1-floor sheds
      const blind =
        (!isCurved && len < 2.6) ||
        (floors === 1 && len < 5.0) ||
        isPartyWall(bIdx, mx + nx * 1.1, mz + nz * 1.1);

      if (blind) {
        uCursor = 0;
        pushQuad(
          partyWallBucket,
          [x1, foundationY, z1],
          [x2, foundationY, z2],
          [x2, wallTopY, z2],
          [x1, wallTopY, z1],
          [nx, 0, nz],
          0,
          len / 6,
          0,
          (wallTopY - foundationY) / 6,
          cBot,
          cTop,
        );
      } else {
        // Underground skirt (blind masonry below baseElev so ground-floor windows NEVER sink underground!)
        pushQuad(
          partyWallBucket,
          [x1, foundationY, z1],
          [x2, foundationY, z2],
          [x2, baseElev, z2],
          [x1, baseElev, z1],
          [nx, 0, nz],
          0,
          len / 6,
          0,
          0.4,
          cBot,
          cBot,
        );
        // Above-ground windowed facade: continuous U along curved chords, snapped integer bays on straight walls
        const u0 = isCurved ? uCursor : 0;
        const u1 = isCurved ? uCursor + len / 13.6 : windowBaysForLength(len) * 0.25;
        uCursor = isCurved ? u1 : 0;

        const hasCommercialGround = floors >= 2 && style !== 'industrial' && (isCurved || len >= 4.2) && height >= 6.5;

        if (hasCommercialGround) {
          const gfTopY = baseElev + 3.4;
          const upperVTop = Math.max(1, floors - 1) * 0.25;
          pushQuad(
            groundFloorBucket,
            [x1, baseElev, z1],
            [x2, baseElev, z2],
            [x2, gfTopY, z2],
            [x1, gfTopY, z1],
            [nx, 0, nz],
            u0,
            u1,
            0,
            1,
            cBot,
            cTop,
          );
          pushQuad(
            bucket,
            [x1, gfTopY, z1],
            [x2, gfTopY, z2],
            [x2, roofY, z2],
            [x1, roofY, z1],
            [nx, 0, nz],
            u0,
            u1,
            0,
            upperVTop,
            cTop,
            cTop,
          );
        } else {
          pushQuad(
            bucket,
            [x1, baseElev, z1],
            [x2, baseElev, z2],
            [x2, roofY, z2],
            [x1, roofY, z1],
            [nx, 0, nz],
            u0,
            u1,
            0,
            vTop,
            cBot,
            cTop,
          );
        }
        // Clean blind parapet rim above roofY (never cuts a half-window at the top!)
        if (parapetH > 0) {
          pushQuad(
            partyWallBucket,
            [x1, roofY, z1],
            [x2, roofY, z2],
            [x2, wallTopY, z2],
            [x1, wallTopY, z1],
            [nx, 0, nz],
            0,
            len / 6,
            0,
            0.15,
            cTop,
            cTop,
          );
        }
      }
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
      const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
      const faces = THREE.ShapeUtils.triangulateShape(contour, []);
      const rc: [number, number, number] = profile.roofColor;

      for (const [a, bIdx2, cIdx] of faces) {
        const pa = pts[a];
        const pb = pts[bIdx2];
        const pc = pts[cIdx];
        flatRoofBucket.pos.push(pa[0], roofY, pa[1], pb[0], roofY, pb[1], pc[0], roofY, pc[1]);
        for (let k = 0; k < 3; k++) {
          flatRoofBucket.norm.push(0, 1, 0);
          flatRoofBucket.col.push(...rc);
        }
        flatRoofBucket.uv.push(pa[0] / 8, pa[1] / 8, pb[0] / 8, pb[1] / 8, pc[0] / 8, pc[1] / 8);
      }

      if (spanW > 11 && spanD > 11 && height >= 10 && seed > 0.35) {
        const pw = Math.min(4.8, spanW * 0.25);
        const pd = Math.min(4.2, spanD * 0.25);
        const ph = 2.2 + seed * 0.9;
        const x1 = cx - pw / 2;
        const x2 = cx + pw / 2;
        const z1 = cz - pd / 2;
        const z2 = cz + pd / 2;
        const cP: [number, number, number] = [0.88, 0.86, 0.82];
        const cPTop: [number, number, number] = [0.95, 0.93, 0.9];

        pushQuad(flatRoofBucket, [x1, roofY, z2], [x2, roofY, z2], [x2, roofY + ph, z2], [x1, roofY + ph, z2], [0, 0, 1], 0, 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z1], [x1, roofY, z1], [x1, roofY + ph, z1], [x2, roofY + ph, z1], [0, 0, -1], 0, 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x2, roofY, z2], [x2, roofY, z1], [x2, roofY + ph, z1], [x2, roofY + ph, z2], [1, 0, 0], 0, 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY, z1], [x1, roofY, z2], [x1, roofY + ph, z2], [x1, roofY + ph, z1], [-1, 0, 0], 0, 1, 0, 0.5, cP, cPTop);
        pushQuad(flatRoofBucket, [x1, roofY + ph, z2], [x2, roofY + ph, z2], [x2, roofY + ph, z1], [x1, roofY + ph, z1], [0, 1, 0], 0, 1, 0, 1, cPTop, cPTop);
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
        normalMap: set.normalMap,
        normalScale: new THREE.Vector2(1.15, 1.15),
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

  if (groundFloorBucket.pos.length > 0) {
    const gfMat = new THREE.MeshStandardMaterial({
      map: pbr.groundFloor.map,
      normalMap: pbr.groundFloor.normalMap,
      normalScale: new THREE.Vector2(1.1, 1.1),
      roughnessMap: pbr.groundFloor.roughnessMap,
      roughness: 0.88,
      metalness: 0.08,
      emissiveMap: pbr.groundFloor.emissiveMap,
      emissive: new THREE.Color(0xffcd78),
      emissiveIntensity: 0.2,
      vertexColors: true,
    });
    wallMaterials.push(gfMat);
    group.add(finalizeBucket(groundFloorBucket, gfMat));
  }

  if (partyWallBucket.pos.length > 0) {
    const partyMat = new THREE.MeshStandardMaterial({
      map: pbr.partyWall.map,
      normalMap: pbr.partyWall.normalMap,
      roughness: 0.92,
      metalness: 0.02,
      vertexColors: true,
    });
    group.add(finalizeBucket(partyWallBucket, partyMat));
  }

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
