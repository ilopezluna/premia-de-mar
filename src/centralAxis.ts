import * as THREE from 'three';
import type { TerrainSampler } from './terrain';
import type { BusStopEntry, Road, ShopEntry } from './types';

export interface BuiltCentralAxis {
  group: THREE.Group;
  pharmacyCrossMat: THREE.MeshStandardMaterial;
  signMaterials: THREE.MeshStandardMaterial[];
}

const CATEGORY_STYLE: Record<ShopEntry['c'], { bg: string; fg: string; awning: number }> = {
  pharmacy: { bg: '#f4f8f5', fg: '#167a44', awning: 0x1d7a46 },
  bakery: { bg: '#4a3122', fg: '#f8e6c8', awning: 0x9c6b42 },
  cafe: { bg: '#6e2f24', fg: '#faf0e0', awning: 0x8f392a },
  market: { bg: '#1e5c3b', fg: '#ffffff', awning: 0x246b45 },
  bank: { bg: '#1f3654', fg: '#f4d37e', awning: 0x264266 },
  shop: { bg: '#2c3d4d', fg: '#f4f2ec', awning: 0x3b596e },
};

function createSignTexture(name: string, category: ShopEntry['c']): THREE.CanvasTexture {
  const W = 256;
  const H = 64;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const st = CATEGORY_STYLE[category];

  ctx.fillStyle = st.bg;
  ctx.fillRect(0, 0, W, H);

  // Subtle top/bottom brass or cream trim border
  ctx.strokeStyle = st.fg;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, W - 8, H - 8);
  ctx.globalAlpha = 1;

  // Truncate cleanly if long
  const label = name.length > 24 ? `${name.slice(0, 22)}…` : name;
  ctx.fillStyle = st.fg;
  ctx.font = '700 20px Inter, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, W / 2, H / 2 + 1, W - 20);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function nearestRoadAngle(x: number, z: number, roads: Road[]): { angle: number; nx: number; nz: number } {
  let bestD2 = Infinity;
  let bestAngle = 0.39; // default Maresme coastal grid
  let bestNx = Math.sin(0.39);
  let bestNz = Math.cos(0.39);

  for (const road of roads) {
    for (let i = 0; i < road.p.length - 1; i++) {
      const [x1, z1] = road.p[i];
      const [x2, z2] = road.p[i + 1];
      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;
      const d2 = (mx - x) * (mx - x) + (mz - z) * (mz - z);
      if (d2 < bestD2) {
        bestD2 = d2;
        const dx = x2 - x1;
        const dz = z2 - z1;
        const len = Math.hypot(dx, dz) || 1;
        // Normal pointing from shop toward road midpoint
        let nx = dz / len;
        let nz = -dx / len;
        if (nx * (mx - x) + nz * (mz - z) < 0) {
          nx = -nx;
          nz = -nz;
        }
        bestNx = nx;
        bestNz = nz;
        bestAngle = Math.atan2(nx, nz);
      }
    }
  }
  return { angle: bestAngle, nx: bestNx, nz: bestNz };
}

export function buildCentralAxisDetails(
  shops: ShopEntry[] = [],
  busStops: BusStopEntry[] = [],
  roads: Road[],
  terrain: TerrainSampler,
): BuiltCentralAxis {
  const group = new THREE.Group();
  const signMaterials: THREE.MeshStandardMaterial[] = [];

  const pharmacyCrossMat = new THREE.MeshStandardMaterial({
    color: 0x1ee374,
    emissive: new THREE.Color(0x14d668),
    emissiveIntensity: 0.9,
    roughness: 0.25,
  });

  const awningGeo = new THREE.BoxGeometry(5.2, 0.16, 1.5);
  const signGeo = new THREE.BoxGeometry(5.0, 0.95, 0.22);
  const crossArmH = new THREE.BoxGeometry(0.95, 0.28, 0.18);
  const crossArmV = new THREE.BoxGeometry(0.28, 0.95, 0.18);

  const cafeTerraceSpots: { x: number; y: number; z: number }[] = [];

  for (const shop of shops) {
    const { angle, nx, nz } = nearestRoadAngle(shop.x, shop.z, roads);
    const y = terrain.heightAt(shop.x, shop.z);
    const st = CATEGORY_STYLE[shop.c];

    const shopGroup = new THREE.Group();
    shopGroup.position.set(shop.x, y, shop.z);
    shopGroup.rotation.y = angle;

    // Real-name fascia signboard at ground-floor cornice height (3.55m)
    const signTex = createSignTexture(shop.n, shop.c);
    const signMat = new THREE.MeshStandardMaterial({
      map: signTex,
      emissiveMap: signTex,
      emissive: new THREE.Color(0xfff0d4),
      emissiveIntensity: 0.12,
      roughness: 0.55,
    });
    signMaterials.push(signMat);

    const sign = new THREE.Mesh(signGeo, signMat);
    sign.position.set(0, 3.6, 0.55);
    sign.castShadow = true;
    shopGroup.add(sign);

    // Projecting 3D tilted shopfront awning
    const awningMat = new THREE.MeshStandardMaterial({ color: st.awning, roughness: 0.85 });
    const awning = new THREE.Mesh(awningGeo, awningMat);
    awning.position.set(0, 2.85, 1.15);
    awning.rotation.x = 0.28;
    awning.castShadow = true;
    shopGroup.add(awning);

    // Iconic glowing 3D green LED pharmacy cross mounted perpendicular to facade
    if (shop.c === 'pharmacy') {
      const crossGroup = new THREE.Group();
      crossGroup.position.set(2.7, 3.5, 1.25);
      crossGroup.rotation.y = Math.PI / 2;
      crossGroup.add(new THREE.Mesh(crossArmH, pharmacyCrossMat), new THREE.Mesh(crossArmV, pharmacyCrossMat));
      shopGroup.add(crossGroup);
    }

    if (shop.c === 'cafe') {
      cafeTerraceSpots.push({ x: shop.x + nx * 2.8, y, z: shop.z + nz * 2.8 });
    }

    group.add(shopGroup);
  }

  // Real outdoor café tables & parasols directly in front of OSM cafés/bars/restaurants
  if (cafeTerraceSpots.length > 0) {
    const tableGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.08, 10);
    const legGeo = new THREE.CylinderGeometry(0.05, 0.16, 0.75, 6);
    const paraGeo = new THREE.ConeGeometry(1.3, 0.42, 8);
    const tableMat = new THREE.MeshStandardMaterial({ color: 0xf0ece4, roughness: 0.6 });
    const ironMat = new THREE.MeshStandardMaterial({ color: 0x2a3036, roughness: 0.5, metalness: 0.6 });
    const paraMat = new THREE.MeshStandardMaterial({ color: 0xf2e8d5, roughness: 0.86 });

    const count = cafeTerraceSpots.length * 2;
    const tables = new THREE.InstancedMesh(tableGeo, tableMat, count);
    const legs = new THREE.InstancedMesh(legGeo, ironMat, count);
    const paras = new THREE.InstancedMesh(paraGeo, paraMat, count);
    paras.castShadow = true;

    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const c of cafeTerraceSpots) {
      for (const offset of [-1.4, 1.4]) {
        const tx = c.x + offset;
        const tz = c.z;
        const ty = terrain.heightAt(tx, tz) + 0.3;
        dummy.position.set(tx, ty + 0.76, tz);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(1);
        dummy.updateMatrix();
        tables.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tx, ty + 0.38, tz);
        dummy.updateMatrix();
        legs.setMatrixAt(idx, dummy.matrix);

        dummy.position.set(tx, ty + 2.3, tz);
        dummy.updateMatrix();
        paras.setMatrixAt(idx, dummy.matrix);
        idx++;
      }
    }
    group.add(tables, legs, paras);
  }

  // Real 3D Catalan bus shelters (parades de bus) at all OSM bus stop coordinates
  if (busStops.length > 0) {
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x2d353c, roughness: 0.45, metalness: 0.65 });
    const glassMat = new THREE.MeshStandardMaterial({
      color: 0x9ec0d4,
      transparent: true,
      opacity: 0.45,
      roughness: 0.15,
      metalness: 0.2,
    });
    const signBlueMat = new THREE.MeshStandardMaterial({ color: 0x1e60a8, roughness: 0.4 });

    const roofGeo = new THREE.BoxGeometry(3.8, 0.12, 1.5);
    const backGeo = new THREE.BoxGeometry(3.6, 2.2, 0.08);
    const postGeo = new THREE.BoxGeometry(0.12, 2.4, 0.12);
    const busSignGeo = new THREE.BoxGeometry(0.55, 0.75, 0.08);

    for (const bs of busStops) {
      const { angle } = nearestRoadAngle(bs.x, bs.z, roads);
      const y = terrain.heightAt(bs.x, bs.z) + 0.25;
      const shelter = new THREE.Group();
      shelter.position.set(bs.x, y, bs.z);
      shelter.rotation.y = angle;

      const roof = new THREE.Mesh(roofGeo, frameMat);
      roof.position.set(0, 2.45, 0);
      roof.castShadow = true;
      shelter.add(roof);

      const back = new THREE.Mesh(backGeo, glassMat);
      back.position.set(0, 1.25, -0.62);
      shelter.add(back);

      for (const px of [-1.7, 1.7]) {
        const post = new THREE.Mesh(postGeo, frameMat);
        post.position.set(px, 1.2, -0.62);
        shelter.add(post);
      }

      const pole = new THREE.Mesh(postGeo, frameMat);
      pole.position.set(2.2, 1.4, 0);
      shelter.add(pole);
      const busSign = new THREE.Mesh(busSignGeo, signBlueMat);
      busSign.position.set(2.2, 2.55, 0);
      shelter.add(busSign);

      group.add(shelter);
    }
  }

  return { group, pharmacyCrossMat, signMaterials };
}
