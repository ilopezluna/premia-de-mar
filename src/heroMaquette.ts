import * as THREE from 'three';
import type { TerrainSampler } from './terrain';

// Premià de Mar coastal axis angle (~31 deg CCW so facades face SE toward the Mediterranean Sea)
const COAST_YAW = 0.54;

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

  // 1. Església de Sant Cristòfol (exact position beside Plaça de l'Ajuntament, facing SE toward the sea)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-98.5, 173.0);
    g.position.set(-98.5, gy - 0.8, 173.0);
    g.rotation.y = COAST_YAW;

    // Main vaulted nave + side chapels
    addBox(g, 15.5, 15.0, 29.0, 0, 7.5, 0, stoneMain);
    addGableRoof(g, 16.2, 4.2, 29.4, 0, 15.0, 0, roofTerra);
    addBox(g, 21.5, 10.5, 21.0, 0, 5.25, -1.5, stoneMain);
    addBox(g, 22.0, 0.6, 21.4, 0, 10.6, -1.5, stoneTrim);

    // Baroque front facade (facing +Z toward the sea) with stepped pediment, recessed rose window & arched portal
    addBox(g, 16.6, 17.5, 1.4, 0, 8.75, 14.5, stoneMain);
    addGableRoof(g, 16.6, 4.6, 1.4, 0, 17.5, 14.5, stoneMain);
    addBox(g, 17.2, 0.7, 1.8, 0, 15.0, 14.6, stoneTrim);

    const rose = new THREE.Mesh(new THREE.CylinderGeometry(2.1, 2.1, 0.6, 20), recessMat);
    rose.rotation.x = Math.PI / 2;
    rose.position.set(0, 12.2, 15.1);
    g.add(rose);

    const portal = new THREE.Mesh(new THREE.BoxGeometry(3.4, 5.2, 0.8), recessMat);
    portal.position.set(0, 3.0, 15.0);
    g.add(portal);
    addBox(g, 4.6, 0.6, 1.1, 0, 5.9, 15.0, stoneTrim);

    // Crossing octagonal drum + ribbed dome + lantern + cross
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(6.2, 6.4, 5.4, 8), stoneMain);
    drum.position.set(0, 17.5, -4.5);
    drum.castShadow = true;
    drum.receiveShadow = true;
    g.add(drum);

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(6.1, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.52),
      domeRoof,
    );
    dome.position.set(0, 20.0, -4.5);
    dome.castShadow = true;
    dome.receiveShadow = true;
    g.add(dome);

    const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 1.6, 3.2, 8), stoneMain);
    lantern.position.set(0, 26.8, -4.5);
    lantern.castShadow = true;
    g.add(lantern);

    const lanternCap = new THREE.Mesh(new THREE.ConeGeometry(1.65, 2.2, 8), domeRoof);
    lanternCap.position.set(0, 29.5, -4.5);
    lanternCap.castShadow = true;
    g.add(lanternCap);

    // Iconic 35m Baroque octagonal bell tower at front-east corner
    addBox(g, 6.4, 20.0, 6.4, 9.2, 10.0, 11.2, stoneMain);
    addBox(g, 6.9, 0.6, 6.9, 9.2, 20.1, 11.2, stoneTrim);
    const belfry = new THREE.Mesh(new THREE.CylinderGeometry(3.2, 3.4, 9.5, 8), stoneMain);
    belfry.position.set(9.2, 25.0, 11.2);
    belfry.castShadow = true;
    belfry.receiveShadow = true;
    g.add(belfry);
    // Belfry sound-arch recesses
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2;
      const arch = new THREE.Mesh(new THREE.BoxGeometry(1.3, 3.6, 0.5), recessMat);
      arch.position.set(9.2 + Math.sin(a) * 3.1, 25.2, 11.2 + Math.cos(a) * 3.1);
      arch.rotation.y = a;
      g.add(arch);
    }
    const belfryCornice = new THREE.Mesh(new THREE.CylinderGeometry(3.5, 3.3, 0.6, 8), stoneTrim);
    belfryCornice.position.set(9.2, 29.9, 11.2);
    g.add(belfryCornice);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(2.8, 5.2, 8), domeRoof);
    spire.position.set(9.2, 32.8, 11.2);
    spire.castShadow = true;
    g.add(spire);

    group.add(g);
  }

  // 2. Museu de l'Estampació / Antiga Fàbrica del Gas + iconic 24m tapered brick chimney
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-414.0, 295.0);
    g.position.set(-414.0, gy - 0.8, 295.0);
    g.rotation.y = COAST_YAW;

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

  // 3. Can Manent (Camí Ral, facing the sea)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-53.0, 265.5);
    g.position.set(-53.0, gy - 0.8, 265.5);
    g.rotation.y = COAST_YAW;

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

  // 4. Masia Ribas (historic Catalan masia with gabled roof & square watchtower)
  {
    const g = new THREE.Group();
    const gy = terrain.heightAt(-13.5, -85.0);
    g.position.set(-13.5, gy - 0.8, -85.0);
    g.rotation.y = COAST_YAW;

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
