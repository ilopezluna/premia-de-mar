import * as THREE from 'three';
import type { PbrLibrary } from './pbrTextures';
import { LANDMARKS } from './places';
import type { TerrainSampler } from './terrain';

export interface BuiltLandmarks {
  group: THREE.Group;
  stainedGlassMat: THREE.MeshStandardMaterial;
  updateBoats: (elapsed: number) => void;
}

function buildSantCristofol(pbr: PbrLibrary, stainedGlassMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();

  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xd4be98,
    bumpMap: pbr.facades.civic.bumpMap,
    bumpScale: 0.28,
    roughness: 0.88,
    metalness: 0.03,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xbba47d,
    roughness: 0.84,
  });
  const darkArchMat = new THREE.MeshStandardMaterial({
    color: 0x26221e,
    roughness: 0.95,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    map: pbr.terracottaRoof.map,
    bumpMap: pbr.terracottaRoof.bumpMap,
    bumpScale: 0.35,
    color: 0xb66c4e,
    roughness: 0.84,
  });
  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x2a2f34,
    roughness: 0.45,
    metalness: 0.78,
  });

  // Main nave
  const nave = new THREE.Mesh(new THREE.BoxGeometry(16, 15, 32), stoneMat);
  nave.position.set(0, 7.5, 0);
  nave.castShadow = true;
  nave.receiveShadow = true;
  g.add(nave);

  // Side aisles / chapels
  const aisles = new THREE.Mesh(new THREE.BoxGeometry(22, 9.5, 24), stoneMat);
  aisles.position.set(0, 4.75, 1);
  aisles.castShadow = true;
  aisles.receiveShadow = true;
  g.add(aisles);

  // Buttresses along the nave
  for (let i = -2; i <= 2; i++) {
    for (const side of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13.5, 1.4), trimMat);
      b.position.set(side * 8.4, 6.75, i * 5.6);
      b.castShadow = true;
      g.add(b);
    }
  }

  // Pitched nave roof (prism)
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-8.8, 0);
  roofShape.lineTo(0, 5.2);
  roofShape.lineTo(8.8, 0);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 33, bevelEnabled: false });
  roofGeo.translate(0, 15, -16.5);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.castShadow = true;
  roof.receiveShadow = true;
  g.add(roof);

  // Rounded apse at north end
  const apse = new THREE.Mesh(new THREE.CylinderGeometry(7.2, 7.2, 14, 16), stoneMat);
  apse.position.set(0, 7, -16);
  apse.castShadow = true;
  g.add(apse);
  const apseDome = new THREE.Mesh(new THREE.ConeGeometry(7.8, 4.2, 16), roofMat);
  apseDome.position.set(0, 16.1, -16);
  apseDome.castShadow = true;
  g.add(apseDome);

  // Front baroque portal + rose window
  const portal = new THREE.Mesh(new THREE.BoxGeometry(4.4, 6.2, 0.9), trimMat);
  portal.position.set(0, 3.1, 16.0);
  g.add(portal);
  const door = new THREE.Mesh(new THREE.BoxGeometry(3.0, 4.8, 0.4), darkArchMat);
  door.position.set(0, 2.4, 16.35);
  g.add(door);

  const roseRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.35, 10, 24), trimMat);
  roseRing.position.set(0, 12.2, 16.1);
  g.add(roseRing);
  const roseGlass = new THREE.Mesh(new THREE.CircleGeometry(2.2, 24), stainedGlassMat);
  roseGlass.position.set(0, 12.2, 16.08);
  g.add(roseGlass);

  // Arched stained-glass side windows
  for (let i = -2; i <= 2; i++) {
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 4.2), stainedGlassMat);
      win.position.set(side * 8.05, 11.4, i * 5.6 + 2.6);
      win.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(win);
    }
  }

  // Iconic square Catalan Bell Tower (Campanar)
  const towerX = 9.5;
  const towerZ = 12.5;
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(6.8, 28, 6.8), stoneMat);
  towerBase.position.set(towerX, 14, towerZ);
  towerBase.castShadow = true;
  towerBase.receiveShadow = true;
  g.add(towerBase);

  // Cornices on the bell tower
  for (const cy of [15, 22, 28.2]) {
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(7.5, 0.65, 7.5), trimMat);
    cornice.position.set(towerX, cy, towerZ);
    cornice.castShadow = true;
    g.add(cornice);
  }

  // Belfry arches + clock face
  const clockMat = new THREE.MeshStandardMaterial({ color: 0xf5f0e2, roughness: 0.4 });
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.45, 20), clockMat);
  clock.position.set(towerX, 20.2, towerZ + 3.45);
  g.add(clock);

  const belfryTop = new THREE.Mesh(new THREE.BoxGeometry(6.2, 5.2, 6.2), trimMat);
  belfryTop.position.set(towerX, 30.8, towerZ);
  belfryTop.castShadow = true;
  g.add(belfryTop);

  // Dark arched belfry openings on all 4 sides of the campanar
  for (const [ox, oz, ry] of [
    [0, 3.14, 0],
    [0, -3.14, Math.PI],
    [3.14, 0, Math.PI / 2],
    [-3.14, 0, -Math.PI / 2],
  ]) {
    const opening = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 3.2), darkArchMat);
    opening.position.set(towerX + ox, 30.6, towerZ + oz);
    opening.rotation.y = ry;
    g.add(opening);
  }

  // Wrought-iron Catalan bell-frame crown (campanar de ferro)
  const crown = new THREE.Mesh(new THREE.TorusGeometry(1.8, 0.14, 8, 16, Math.PI), ironMat);
  crown.position.set(towerX, 33.4, towerZ);
  g.add(crown);
  const crown2 = crown.clone();
  crown2.rotation.y = Math.PI / 2;
  g.add(crown2);

  // Align slightly with Premià de Mar's coastal grid (~22 deg)
  g.rotation.y = -0.34;
  return g;
}

function buildFabricaDelGas(): THREE.Group {
  const g = new THREE.Group();
  const brickMat = new THREE.MeshStandardMaterial({
    color: 0xa7553b,
    roughness: 0.88,
  });
  // Iconic tall tapered brick chimney (Xemeneia de la Fàbrica del Gas)
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(3.2, 4, 3.2), brickMat);
  plinth.position.y = 2;
  plinth.castShadow = true;
  g.add(plinth);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.45, 24, 14), brickMat);
  shaft.position.y = 16;
  shaft.castShadow = true;
  g.add(shaft);

  const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.15, 0.9, 1.2, 14), brickMat);
  crown.position.y = 28.2;
  g.add(crown);
  return g;
}

function buildMarinaBoats(
  piers: [number, number][][],
): { group: THREE.Group; updateBoats: (elapsed: number) => void } {
  const group = new THREE.Group();
  const marina = LANDMARKS.find((l) => l.id === 'marina-port')!;

  // Build floating pontoons + moored sailboats along real OSM piers
  const pierMat = new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.8 });
  const hullPositions: { x: number; z: number; angle: number; scale: number }[] = [];

  for (const pts of piers) {
    for (let i = 0; i < pts.length - 1; i++) {
      const [x1, z1] = pts[i];
      const [x2, z2] = pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      if (len < 6) continue;
      const angle = Math.atan2(x2 - x1, z2 - z1);

      const deck = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.7, len), pierMat);
      deck.position.set((x1 + x2) / 2, 0.35, (z1 + z2) / 2);
      deck.rotation.y = angle;
      deck.receiveShadow = true;
      group.add(deck);

      // Place sailboats perpendicular along both sides of marina piers
      if (Math.hypot((x1 + x2) / 2 - marina.x, (z1 + z2) / 2 - marina.z) < 280) {
        const count = Math.min(14, Math.floor(len / 11));
        for (let k = 1; k < count; k++) {
          const t = k / count;
          const bx = x1 + (x2 - x1) * t;
          const bz = z1 + (z2 - z1) * t;
          const nx = (z2 - z1) / len;
          const nz = -(x2 - x1) / len;
          for (const side of [-1, 1]) {
            hullPositions.push({
              x: bx + nx * side * 7.2,
              z: bz + nz * side * 7.2,
              angle: angle + (side > 0 ? Math.PI / 2 : -Math.PI / 2),
              scale: 0.85 + ((k * 37) % 10) * 0.04,
            });
          }
        }
      }
    }
  }

  // Fallback moorings inside Marina basin if OSM piers are short
  if (hullPositions.length < 30) {
    for (let row = 0; row < 4; row++) {
      for (let col = 0; col < 12; col++) {
        hullPositions.push({
          x: marina.x - 65 + col * 13,
          z: marina.z - 25 + row * 24,
          angle: -0.35 + (row % 2 === 0 ? 0 : Math.PI),
          scale: 0.85 + ((row * 13 + col * 7) % 9) * 0.045,
        });
      }
    }
  }

  const hullGeo = new THREE.BoxGeometry(2.6, 1.1, 8.2);
  const hullMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.3, metalness: 0.1 });
  const cabinGeo = new THREE.BoxGeometry(1.8, 0.85, 3.6);
  const cabinMat = new THREE.MeshStandardMaterial({ color: 0x2a4558, roughness: 0.25, metalness: 0.2 });
  const mastGeo = new THREE.CylinderGeometry(0.06, 0.09, 9.5, 5);
  const mastMat = new THREE.MeshStandardMaterial({ color: 0xd8dee4, roughness: 0.35, metalness: 0.8 });

  const hulls = new THREE.InstancedMesh(hullGeo, hullMat, hullPositions.length);
  const cabins = new THREE.InstancedMesh(cabinGeo, cabinMat, hullPositions.length);
  const masts = new THREE.InstancedMesh(mastGeo, mastMat, hullPositions.length);
  hulls.castShadow = true;

  const dummy = new THREE.Object3D();
  function updateBoats(elapsed: number) {
    for (let i = 0; i < hullPositions.length; i++) {
      const b = hullPositions[i];
      const bob = Math.sin(elapsed * 1.4 + i * 0.7) * 0.08;
      const roll = Math.sin(elapsed * 1.1 + i * 1.3) * 0.03;

      dummy.position.set(b.x, 0.35 + bob, b.z);
      dummy.rotation.set(0, b.angle, roll);
      dummy.scale.setScalar(b.scale);
      dummy.updateMatrix();
      hulls.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, 1.15 * b.scale + bob, b.z);
      dummy.updateMatrix();
      cabins.setMatrixAt(i, dummy.matrix);

      dummy.position.set(b.x, 5.1 * b.scale + bob, b.z);
      dummy.updateMatrix();
      masts.setMatrixAt(i, dummy.matrix);
    }
    hulls.instanceMatrix.needsUpdate = true;
    cabins.instanceMatrix.needsUpdate = true;
    masts.instanceMatrix.needsUpdate = true;
  }

  updateBoats(0);
  group.add(hulls, cabins, masts);
  return { group, updateBoats };
}

export function buildHeroLandmarks(
  terrain: TerrainSampler,
  pbr: PbrLibrary,
  piers: [number, number][][] = [],
): BuiltLandmarks {
  const group = new THREE.Group();

  const stainedGlassMat = new THREE.MeshStandardMaterial({
    color: 0x3b4d63,
    emissive: new THREE.Color(0xffb85c),
    emissiveIntensity: 0.25,
    roughness: 0.2,
    metalness: 0.15,
  });

  // 1. Església de Sant Cristòfol
  const churchLm = LANDMARKS[0];
  const church = buildSantCristofol(pbr, stainedGlassMat);
  church.position.set(churchLm.x, terrain.heightAt(churchLm.x, churchLm.z) - 0.5, churchLm.z);
  group.add(church);

  // 2. Museu de l'Estampació / Antiga Fàbrica del Gas chimney
  const gasLm = LANDMARKS.find((l) => l.id === 'museu-estampacio')!;
  const gas = buildFabricaDelGas();
  gas.position.set(gasLm.x + 14, terrain.heightAt(gasLm.x + 14, gasLm.z) - 0.4, gasLm.z - 6);
  group.add(gas);

  // 3. Marina Port Premià piers & sailboats
  const marina = buildMarinaBoats(piers);
  group.add(marina.group);

  return { group, stainedGlassMat, updateBoats: marina.updateBoats };
}
