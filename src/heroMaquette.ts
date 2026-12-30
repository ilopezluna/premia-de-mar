import * as THREE from 'three';
import type { TerrainSampler } from './terrain';

// Exact Catastro-verified landmark orientations (radians CCW around +Y; +Z faces SE toward the sea)
const CHURCH_YAW = 0.42; // 24.1 deg exact Catastro 4161..4165
const GAS_YAW = 0.31; // 17.8 deg exact Catastro 1798..1800
const CAN_MANENT_YAW = 0.30; // 17.0 deg exact Catastro 4046..4049
const MASIA_YAW = 0.49; // 28.0 deg exact Catastro 5677..5682

export interface BuiltHeroMaquette {
  group: THREE.Group;
  excludeIndices: Set<number>;
  update: (elapsed: number) => void;
}

function makeMat(hex: number, roughness = 0.88, metalness = 0.03): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color: hex, roughness, metalness });
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function addGableRoof(
  parent: THREE.Object3D,
  w: number,
  ridgeH: number,
  len: number,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
) {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(0, ridgeH);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  geo.translate(0, 0, -len / 2);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Architecturally faithful maquette sculptures for Premià de Mar's 5 iconic heritage landmarks
export function buildHeroMaquette(
  terrain: TerrainSampler,
  excludeIndices: Set<number>,
): BuiltHeroMaquette {
  const group = new THREE.Group();

  // Restrained architectural museum-model materials (zero cartoon/glossy textures)
  const stoneMain = makeMat(0xf4efe6, 0.88);
  const stoneTrim = makeMat(0xe5dccb, 0.86);
  const recessMat = makeMat(0x5b554d, 0.92);
  const roofTerra = makeMat(0xc48a6b, 0.86);
  const brickWarm = makeMat(0xc7896a, 0.88);
  const domeRoof = makeMat(0xb67b5e, 0.82);
  const sailWhite = makeMat(0xfaf8f3, 0.72);

  // 1. Església de Sant Cristòfol (exact Catastro center (-96.4, 172.4), yaw 0.42 rad, 20.6m x 37.4m footprint)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-96.4, 172.4);
    g.position.set(-96.4, gy - 0.8, 172.4);
    g.rotation.y = CHURCH_YAW;

    // Main vaulted nave (z: -18.7..+18.7) + side aisles & rear apse matching Catastro 4161/4162/4164
    addBox(g, 14.4, 15.0, 36.8, 0, 7.5, 0, stoneMain);
    addGableRoof(g, 15.0, 4.0, 37.0, 0, 15.0, 0, roofTerra);
    addBox(g, 20.6, 11.8, 36.6, 0, 5.9, 0, stoneMain);
    addBox(g, 21.0, 0.5, 37.0, 0, 11.9, 0, stoneTrim);

    // Baroque front facade (facing +Z toward the sea at z = +18.3)
    addBox(g, 15.6, 17.2, 1.2, 0, 8.6, 18.1, stoneMain);
    addGableRoof(g, 15.6, 4.4, 1.2, 0, 17.2, 18.1, stoneMain);
    addBox(g, 16.2, 0.6, 1.6, 0, 15.0, 18.2, stoneTrim);

    const rose = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.0, 0.6, 20), recessMat);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(0, 12.2, 18.6);
    g.add(rose);

    const portal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 5.2, 0.8), recessMat);
    portal.position.set(0, 3.0, 18.5);
    g.add(portal);
    addBox(g, 4.6, 0.6, 1.1, 0, 5.9, 18.5, stoneTrim);

    // Crossing octagonal drum + ribbed dome + lantern centered on Catastro 4163 (x = 0, z = -6.5)
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.6, 5.2, 8), stoneMain);
    drum.position.set(0, 17.4, -6.5);
    drum.castShadow = true;
    drum.receiveShadow = true;
    g.add(drum);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(5.3, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeRoof,
    );
    dome.position.set(0, 19.8, -6.5);
    dome.castShadow = true;
    dome.receiveShadow = true;
    g.add(dome);

    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.5, 3.0, 8), stoneMain);
    lantern.position.set(0, 26.0, -6.5);
    lantern.castShadow = true;
    g.add(lantern);

    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(1.55, 2.0, 8), domeRoof);
    lanternCap.position.set(0, 28.5, -6.5);
    lanternCap.castShadow = true;
    g.add(lanternCap);

    // Iconic 35m Baroque octagonal bell tower at exact Catastro 4165 front-west corner (x = -7.6, z = +15.8)
    addBox(g, 5.2, 20.0, 5.2, -7.6, 10.0, 15.8, stoneMain);
    addBox(g, 5.7, 0.6, 5.7, -7.6, 20.1, 15.8, stoneTrim);
    const belfry = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 9.5, 8), stoneMain);
    belfry.position.set(-7.6, 25.0, 15.8);
    belfry.castShadow = true;
    belfry.receiveShadow = true;
    g.add(belfry);
    // Belfry sound-arch recesses
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const arch = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.5, 0.5), recessMat);
      arch.position.set(-7.6 + Math.sin(a) * 2.55, 25.2, 15.8 + Math.cos(a) * 2.55);
      arch.rotation.y = a;
      g.add(arch);
    }
    const belfryCornice = new THREE.Mesh(new THREE.CylinderGeometry(2.9, 2.7, 0.6, 8), stoneTrim);
    belfryCornice.position.set(-7.6, 29.9, 15.8);
    g.add(belfryCornice);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.4, 5.2, 8), domeRoof);
    spire.position.set(-7.6, 32.8, 15.8);
    spire.castShadow = true;
    g.add(spire);

    group.add(g);
  }

  // 2. Museu de l'Estampació / Antiga Fàbrica del Gas + iconic 24m tapered brick chimney
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-411.3, 296.0);
    g.position.set(-411.3, gy - 0.8, 296.0);
    g.rotation.y = GAS_YAW;

    // Two parallel modernist industrial nave halls with gabled roofs
    addBox(g, 28.0, 7.2, 11.5, 0, 3.6, -5.5, stoneMain);
    addGableRoof(g, 12.0, 3.2, 28.4, 0, 7.2, -5.5, roofTerra).rotation.y = Math.PI / 2;
    addBox(g, 22.0, 6.2, 9.5, -3.0, 3.1, 6.5, stoneMain);
    addGableRoof(g, 10.0, 2.7, 22.4, -3.0, 6.2, 6.5, roofTerra).rotation.y = Math.PI / 2;

    // Iconic 24m tapered octagonal brick chimney with pedestal & crown ring
    addBox(g, 3.4, 4.5, 3.4, 15.5, 2.25, 5.5, brickWarm);
    addBox(g, 3.8, 0.5, 3.8, 15.5, 4.6, 5.5, stoneTrim);
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 1.55, 18.8, 8), brickWarm);
    shaft.position.set(15.5, 14.0, 5.5);
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    g.add(shaft);
    const crown = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 0.92, 1.0, 8), stoneTrim);
    crown.position.set(15.5, 23.6, 5.5);
    crown.castShadow = true;
    g.add(crown);

    group.add(g);
  }

  // 3. Can Manent (Camí Ral, exact Catastro center (-55.3, 262.5), yaw 0.30 rad)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-55.3, 262.5);
    g.position.set(-55.3, gy - 0.8, 262.5);
    g.rotation.y = CAN_MANENT_YAW;

    addBox(g, 19.0, 9.2, 12.5, 0, 4.6, 0, stoneMain);
    addGableRoof(g, 13.0, 2.9, 19.6, 0, 9.2, 0, roofTerra).rotation.y = Math.PI / 2;
    addBox(g, 19.6, 0.5, 13.0, 0, 9.2, 0, stoneTrim);
    // 3 recessed arched gallery openings facing Camí Ral & the sea
    for (const ox of [-5.2, 0, 5.2]) {
      addBox(g, 2.6, 3.8, 0.6, ox, 2.5, 6.2, recessMat);
      addBox(g, 2.1, 2.6, 0.5, ox, 6.6, 6.2, recessMat);
    }
    group.add(g);
  }

  // 4. Masia Ribas (historic Catalan masia, exact Catastro center (-10.5, -83.5), yaw 0.49 rad)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-10.5, -83.5);
    g.position.set(-10.5, gy - 0.8, -83.5);
    g.rotation.y = MASIA_YAW;

    addBox(g, 16.5, 10.2, 13.5, 0, 5.1, 0, stoneMain);
    addGableRoof(g, 17.2, 3.6, 14.0, 0, 10.2, 0, roofTerra);
    addBox(g, 2.8, 3.8, 0.6, 0, 2.3, 6.7, recessMat);
    // Square stone masia tower at north-west corner
    addBox(g, 5.2, 14.8, 5.2, -6.4, 7.4, -4.6, stoneMain);
    addBox(g, 5.6, 0.5, 5.6, -6.4, 14.9, -4.6, stoneTrim);
    const towerCap = new THREE.Mesh(new THREE.ConeGeometry(3.8, 2.1, 4), roofTerra);
    towerCap.rotation.y = Math.PI / 4;
    towerCap.position.set(-6.4, 16.1, -4.6);
    towerCap.castShadow = true;
    g.add(towerCap);

    group.add(g);
  }

  // 5. Marina Port Premià — harbor entrance lighthouse + minimalist white maquette sailboats
  const boats: { mesh: THREE.Group; phase: number; baseY: number }[] = [];
  {
    // Harbor entrance lighthouse beacon
    const lh = new THREE.Group();
    lh.position.set(940, 1.0, 325);
    const tower = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.6, 9.5, 12), stoneMain);
    tower.position.y = 4.75;
    tower.castShadow = true;
    lh.add(tower);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(1.35, 1.35, 1.2, 12), brickWarm);
    cap.position.y = 10.0;
    lh.add(cap);
    group.add(lh);

    // Clean minimalist white architectural sailboats in Marina slips
    const boatCoords: [number, number, number][] = [
      [800, 235, 0.54],
      [825, 222, 0.54],
      [855, 208, 0.54],
      [882, 195, 0.54],
      [818, 268, 0.54],
      [848, 255, 0.54],
      [878, 242, 0.54],
      [905, 230, 0.54],
      [765, 252, 0.54],
      [790, 282, 0.54],
    ];
    for (let i = 0; i < boatCoords.length; i++) {
      const [bx, bz, yaw] = boatCoords[i];
      const b = new THREE.Group();
      b.position.set(bx, 0.25, bz);
      b.rotation.y = yaw;
      const hull = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.85, 8.2), sailWhite);
      hull.castShadow = true;
      b.add(hull);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 8.5, 5), stoneTrim);
      mast.position.y = 4.4;
      b.add(mast);
      group.add(b);
      boats.push({ mesh: b, phase: i * 0.9, baseY: 0.25 });
    }
  }

  return {
    group,
    excludeIndices,
    update(elapsed: number) {
      for (const b of boats) {
        b.mesh.position.y = b.baseY + Math.sin(elapsed * 1.4 + b.phase) * 0.08;
        b.mesh.rotation.z = Math.sin(elapsed * 1.1 + b.phase) * 0.025;
      }
    },
  };
}
