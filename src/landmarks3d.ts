import * as THREE from 'three';
import type { PbrLibrary } from './pbrTextures';
import { LANDMARKS } from './places';
import type { TerrainSampler } from './terrain';

export interface BuiltLandmarks {
  group: THREE.Group;
  stainedGlassMat: THREE.MeshStandardMaterial;
  updateBoats: (elapsed: number) => void;
}

// Authentic Església de Sant Cristòfol de Premià de Mar:
// Whitewashed Baroque facade with undulating gable, grey granite portal,
// glazed terracotta crossing dome, and left-side square-to-octagonal brick bell tower.
function buildSantCristofol(pbr: PbrLibrary, stainedGlassMat: THREE.MeshStandardMaterial): THREE.Group {
  const g = new THREE.Group();

  // Weathered Catalan lime plaster (using real Poly Haven plaster diffuse + normal map, never flat plastic white)
  const whitePlasterMat = new THREE.MeshStandardMaterial({
    color: 0xeae4d8,
    map: pbr.partyWall.map,
    normalMap: pbr.partyWall.normalMap,
    normalScale: new THREE.Vector2(0.85, 0.85),
    roughness: 0.91,
    metalness: 0.02,
  });
  const graniteMat = new THREE.MeshStandardMaterial({
    color: 0x76787a,
    map: pbr.pedestrian.map,
    normalMap: pbr.pedestrian.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.82,
    metalness: 0.05,
  });
  const brickTowerMat = new THREE.MeshStandardMaterial({
    color: 0xca8464,
    map: pbr.terracottaRoof.map,
    normalMap: pbr.terracottaRoof.normalMap,
    normalScale: new THREE.Vector2(0.75, 0.75),
    roughness: 0.88,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0xd0c8ba,
    normalMap: pbr.partyWall.normalMap,
    roughness: 0.85,
  });
  const churchRoofTex = pbr.terracottaRoof.map.clone();
  churchRoofTex.needsUpdate = true;
  churchRoofTex.repeat.set(0.32, 0.32);
  const churchRoofNor = pbr.terracottaRoof.normalMap?.clone();
  if (churchRoofNor) {
    churchRoofNor.needsUpdate = true;
    churchRoofNor.repeat.set(0.32, 0.32);
  }
  const roofMat = new THREE.MeshStandardMaterial({
    map: churchRoofTex,
    normalMap: churchRoofNor,
    normalScale: new THREE.Vector2(1.0, 1.0),
    color: 0xc27656,
    roughness: 0.84,
  });
  const glazedDomeMat = new THREE.MeshStandardMaterial({
    map: pbr.terracottaRoof.map,
    normalMap: pbr.terracottaRoof.normalMap,
    color: 0xb45c3e,
    roughness: 0.42,
    metalness: 0.1,
  });
  const darkRecessMat = new THREE.MeshStandardMaterial({
    color: 0x1e1c1a,
    roughness: 0.96,
  });

  // Stone base plinth grounding the church to Plaça de l'Ajuntament
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(22.4, 1.4, 32.2), graniteMat);
  plinth.position.set(0, 0.7, 0.4);
  plinth.receiveShadow = true;
  g.add(plinth);

  // Main nave (whitewashed Catalan plaster)
  const nave = new THREE.Mesh(new THREE.BoxGeometry(15.5, 14.5, 31), whitePlasterMat);
  nave.position.set(0, 7.25, 0);
  nave.castShadow = true;
  nave.receiveShadow = true;
  g.add(nave);

  // Side aisles & transept arms (Latin cross plan)
  const aisles = new THREE.Mesh(new THREE.BoxGeometry(21.5, 9.2, 23), whitePlasterMat);
  aisles.position.set(0, 4.6, 0.5);
  aisles.castShadow = true;
  aisles.receiveShadow = true;
  g.add(aisles);

  const transept = new THREE.Mesh(new THREE.BoxGeometry(23.5, 13.5, 9.5), whitePlasterMat);
  transept.position.set(0, 6.75, -5.5);
  transept.castShadow = true;
  g.add(transept);

  // Pitched terracotta nave roof
  const roofShape = new THREE.Shape();
  roofShape.moveTo(-8.4, 0);
  roofShape.lineTo(0, 4.6);
  roofShape.lineTo(8.4, 0);
  roofShape.closePath();
  const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: 31.6, bevelEnabled: false });
  roofGeo.translate(0, 14.5, -15.8);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.castShadow = true;
  g.add(roof);

  // Octagonal crossing drum (cimbori) & glazed terracotta dome over the transept
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(5.2, 5.2, 4.2, 8), whitePlasterMat);
  drum.position.set(0, 16.4, -5.5);
  drum.castShadow = true;
  g.add(drum);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(5.0, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.5), glazedDomeMat);
  dome.position.set(0, 18.4, -5.5);
  dome.castShadow = true;
  g.add(dome);

  const lantern = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 2.4, 8), trimMat);
  lantern.position.set(0, 24.1, -5.5);
  g.add(lantern);

  // Undulating Baroque front facade gable (frontis ondulat)
  const gableShape = new THREE.Shape();
  gableShape.moveTo(-10.5, 0);
  gableShape.lineTo(-10.5, 11.5);
  gableShape.quadraticCurveTo(-7.2, 13.5, -5.2, 16.2);
  gableShape.quadraticCurveTo(0, 20.6, 5.2, 16.2);
  gableShape.quadraticCurveTo(7.2, 13.5, 10.5, 11.5);
  gableShape.lineTo(10.5, 0);
  gableShape.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gableShape, { depth: 1.2, bevelEnabled: false });
  gableGeo.translate(0, 0, 15.1);
  const facadeWall = new THREE.Mesh(gableGeo, whitePlasterMat);
  facadeWall.castShadow = true;
  facadeWall.receiveShadow = true;
  g.add(facadeWall);

  // Baroque pilasters & cornice molding on main facade for real sculptural depth
  for (const px of [-7.4, -4.2, 4.2, 7.4]) {
    const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.95, 11.8, 0.45), trimMat);
    pilaster.position.set(px, 6.2, 16.25);
    pilaster.castShadow = true;
    g.add(pilaster);
  }
  const facadeCornice = new THREE.Mesh(new THREE.BoxGeometry(21.4, 0.55, 0.75), trimMat);
  facadeCornice.position.set(0, 11.4, 16.3);
  facadeCornice.castShadow = true;
  g.add(facadeCornice);

  // Sculpted grey granite portal (portada de pedra de granit gris) + niche + circular oculus
  const portalFrame = new THREE.Mesh(new THREE.BoxGeometry(5.4, 7.2, 0.9), graniteMat);
  portalFrame.position.set(0, 3.6, 16.2);
  portalFrame.castShadow = true;
  g.add(portalFrame);

  const portalPediment = new THREE.Mesh(new THREE.BoxGeometry(6.2, 0.85, 1.15), graniteMat);
  portalPediment.position.set(0, 7.45, 16.25);
  g.add(portalPediment);

  const door = new THREE.Mesh(new THREE.BoxGeometry(3.2, 5.2, 0.4), darkRecessMat);
  door.position.set(0, 2.6, 16.55);
  g.add(door);

  // Niche above portal
  const niche = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.5), graniteMat);
  niche.position.set(0, 9.2, 16.35);
  g.add(niche);

  // Circular oculus with warm stained glass
  const oculusRing = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.32, 10, 24), graniteMat);
  oculusRing.position.set(0, 13.4, 16.36);
  g.add(oculusRing);
  const oculusGlass = new THREE.Mesh(new THREE.CircleGeometry(1.85, 24), stainedGlassMat);
  oculusGlass.position.set(0, 13.4, 16.35);
  g.add(oculusGlass);

  // Side stained-glass clerestory windows
  for (let i = -1; i <= 2; i++) {
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 3.2), stainedGlassMat);
      win.position.set(side * 7.82, 11.8, i * 5.2);
      win.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      g.add(win);
    }
  }

  // Iconic LEFT-SIDE Bell Tower (Campanar): square white base -> octagonal warm brick tower -> top turret
  const towerX = -9.8;
  const towerZ = 12.6;

  // Square lower base (18th-19th c., whitewashed plaster)
  const towerBase = new THREE.Mesh(new THREE.BoxGeometry(6.4, 17.5, 6.4), whitePlasterMat);
  towerBase.position.set(towerX, 8.75, towerZ);
  towerBase.castShadow = true;
  towerBase.receiveShadow = true;
  g.add(towerBase);

  const baseCornice = new THREE.Mesh(new THREE.BoxGeometry(7.0, 0.65, 7.0), trimMat);
  baseCornice.position.set(towerX, 17.6, towerZ);
  g.add(baseCornice);

  // Clock face on square section
  const clockMat = new THREE.MeshStandardMaterial({ color: 0xf8f5ec, roughness: 0.35 });
  const clock = new THREE.Mesh(new THREE.CircleGeometry(1.35, 20), clockMat);
  clock.position.set(towerX, 14.8, towerZ + 3.26);
  g.add(clock);

  // Upper OCTAGONAL tower (Lluís Bonet i Garí, exposed Catalan brick)
  const octShaft = new THREE.Mesh(new THREE.CylinderGeometry(3.15, 3.3, 11.5, 8), brickTowerMat);
  octShaft.position.set(towerX, 23.6, towerZ);
  octShaft.castShadow = true;
  g.add(octShaft);

  // Belfry arches on all 8 octagonal faces
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const arch = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 3.2), darkRecessMat);
    arch.position.set(towerX + Math.sin(a) * 3.12, 24.4, towerZ + Math.cos(a) * 3.12);
    arch.rotation.y = a;
    g.add(arch);
  }

  const octCornice = new THREE.Mesh(new THREE.CylinderGeometry(3.65, 3.4, 0.7, 8), trimMat);
  octCornice.position.set(towerX, 29.6, towerZ);
  g.add(octCornice);

  // Distinctive small octagonal top turret (torrella / minaret)
  const turret = new THREE.Mesh(new THREE.CylinderGeometry(1.55, 1.85, 5.2, 8), brickTowerMat);
  turret.position.set(towerX, 32.5, towerZ);
  turret.castShadow = true;
  g.add(turret);

  const turretCap = new THREE.Mesh(new THREE.ConeGeometry(1.85, 2.2, 8), glazedDomeMat);
  turretCap.position.set(towerX, 36.2, towerZ);
  turretCap.castShadow = true;
  g.add(turretCap);

  // Align with Premià de Mar coastal urban grid (facing SE toward the Mediterranean Sea)
  g.rotation.y = 0.39;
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

function buildPavedPlazas(terrain: TerrainSampler, pbr: PbrLibrary): THREE.Group {
  const g = new THREE.Group();
  const plazaMat = new THREE.MeshStandardMaterial({
    map: pbr.pedestrian.map,
    normalMap: pbr.pedestrian.normalMap,
    normalScale: new THREE.Vector2(0.6, 0.6),
    roughnessMap: pbr.pedestrian.roughnessMap,
    roughness: 0.86,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  // Crisp stone plazas around Plaça de l'Ajuntament / Sant Cristòfol and Plaça dels Països Catalans
  const ajuntament = LANDMARKS.find((l) => l.id === 'ajuntament')!;
  const paisos = LANDMARKS.find((l) => l.id === 'paisos-catalans')!;
  const plazas = [
    { x: ajuntament.x, z: ajuntament.z + 8, w: 58, d: 42, rot: 0.39 },
    { x: paisos.x, z: paisos.z, w: 64, d: 52, rot: 0.39 },
  ];
  for (const p of plazas) {
    const geo = new THREE.PlaneGeometry(p.w, p.d);
    geo.rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * (p.w / 7), uv.getY(i) * (p.d / 7));
    }
    const mesh = new THREE.Mesh(geo, plazaMat);
    mesh.position.set(p.x, terrain.heightAt(p.x, p.z) + 0.28, p.z);
    mesh.rotation.y = p.rot;
    mesh.receiveShadow = true;
    g.add(mesh);
  }
  return g;
}

function buildMarinaBoats(
  piers: [number, number][][],
): { group: THREE.Group; updateBoats: (elapsed: number) => void } {
  const group = new THREE.Group();
  const marina = LANDMARKS.find((l) => l.id === 'marina-port')!;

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

  // Build an architecturally detailed photo-textured Catalan landmark (stone plinth, corner quoins, side facade texture, overhanging clay roof eaves)
  function buildPhotoLandmark(
    photoKey: string,
    w: number,
    h: number,
    d: number,
    sideColor: number,
    pitchedRoof: boolean,
    rotY = 0.39,
  ): THREE.Group {
    const g = new THREE.Group();
    const photoTex = pbr.landmarkPhotos[photoKey];
    const frontMat = photoTex
      ? new THREE.MeshStandardMaterial({ map: photoTex, roughness: 0.86, metalness: 0.03 })
      : new THREE.MeshStandardMaterial({ color: sideColor, roughness: 0.88 });
    const sideMat = new THREE.MeshStandardMaterial({
      color: sideColor,
      map: pbr.facades.casaDeCos.map,
      normalMap: pbr.facades.casaDeCos.normalMap,
      roughness: 0.88,
    });
    const stoneTrimMat = new THREE.MeshStandardMaterial({
      color: 0xc8beae,
      normalMap: pbr.pedestrian.normalMap,
      roughness: 0.86,
    });
    const topMat = new THREE.MeshStandardMaterial({ map: pbr.flatRoof.map, roughness: 0.88 });

    // Ground stone plinth
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(w + 0.4, 0.9, d + 0.4), stoneTrimMat);
    plinth.position.y = 0.45;
    plinth.receiveShadow = true;
    g.add(plinth);

    // Main volume (+Z / -Z real Wikimedia photo facade, +X / -X textured Catalan shuttered walls)
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [
      sideMat,
      sideMat,
      topMat,
      sideMat,
      frontMat,
      frontMat,
    ]);
    body.position.y = h / 2;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    // 3D stone corner quoins & eaves cornice for real architectural depth
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const quoin = new THREE.Mesh(new THREE.BoxGeometry(0.55, h, 0.55), stoneTrimMat);
        quoin.position.set(sx * (w / 2), h / 2, sz * (d / 2));
        quoin.castShadow = true;
        g.add(quoin);
      }
    }
    const cornice = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.42, d + 0.9), stoneTrimMat);
    cornice.position.y = h + 0.1;
    cornice.castShadow = true;
    g.add(cornice);

    if (pitchedRoof) {
      const roofShape = new THREE.Shape();
      roofShape.moveTo(-w / 2 - 0.75, 0);
      roofShape.lineTo(0, Math.min(3.8, w * 0.19));
      roofShape.lineTo(w / 2 + 0.75, 0);
      roofShape.closePath();
      const roofGeo = new THREE.ExtrudeGeometry(roofShape, { depth: d + 1.4, bevelEnabled: false });
      roofGeo.translate(0, h + 0.2, -(d + 1.4) / 2);
      const roofMat = new THREE.MeshStandardMaterial({
        map: pbr.terracottaRoof.map,
        normalMap: pbr.terracottaRoof.normalMap,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.84,
      });
      const roof = new THREE.Mesh(roofGeo, roofMat);
      roof.castShadow = true;
      g.add(roof);
    }

    g.rotation.y = rotY;
    return g;
  }

  // 1. Església de Sant Cristòfol (authentic Premià de Mar architecture)
  const churchLm = LANDMARKS[0];
  const church = buildSantCristofol(pbr, stainedGlassMat);
  church.position.set(churchLm.x, terrain.heightAt(churchLm.x, churchLm.z) - 0.3, churchLm.z);
  group.add(church);

  // 2. Paved central Catalan plazas
  group.add(buildPavedPlazas(terrain, pbr));

  // 3. Can Manent (1616 historic masia, Camí Ral 54 — real Wikimedia Commons facade)
  const canManentLm = LANDMARKS.find((l) => l.id === 'can-manent')!;
  const canManent = buildPhotoLandmark('can-manent', 20, 9.5, 14, 0xe8d9be, true, 0.39);
  canManent.position.set(canManentLm.x, terrain.heightAt(canManentLm.x, canManentLm.z) - 0.4, canManentLm.z);
  group.add(canManent);

  // 4. Museu de l'Estampació / Antiga Fàbrica del Gas (real Wikimedia Commons brick facade + iconic chimney)
  const gasLm = LANDMARKS.find((l) => l.id === 'museu-estampacio')!;
  const gasHall = buildPhotoLandmark('fabrica-del-gas', 28, 10.5, 16, 0xb86646, true, 0.39);
  gasHall.position.set(gasLm.x, terrain.heightAt(gasLm.x, gasLm.z) - 0.4, gasLm.z);
  group.add(gasHall);
  const gasChimney = buildFabricaDelGas();
  gasChimney.position.set(gasLm.x + 17, terrain.heightAt(gasLm.x + 17, gasLm.z) - 0.4, gasLm.z - 6);
  group.add(gasChimney);

  // 5. Masia Ribas / Can Ribes (1881 eclectic masia — real Wikimedia Commons facade)
  const ribasLm = LANDMARKS.find((l) => l.id === 'masia-ribas')!;
  const ribas = buildPhotoLandmark('masia-ribas', 22, 11, 15, 0xe4d4bc, true, 0.45);
  ribas.position.set(ribasLm.x, terrain.heightAt(ribasLm.x, ribasLm.z) - 0.4, ribasLm.z);
  group.add(ribas);

  // 6. Estació de Premià de Mar (R1 coastal station — real Wikimedia Commons facade)
  const estacioLm = LANDMARKS.find((l) => l.id === 'estacio-rodalies')!;
  const estacio = buildPhotoLandmark('estacio', 24, 7.5, 11, 0xe8e2d8, true, 0.37);
  estacio.position.set(estacioLm.x, terrain.heightAt(estacioLm.x, estacioLm.z) - 0.4, estacioLm.z);
  group.add(estacio);

  // 7. Ajuntament de Premià de Mar (Plaça de l'Ajuntament — real Wikimedia Commons facade)
  const ajuntLm = LANDMARKS.find((l) => l.id === 'ajuntament')!;
  const ajunt = buildPhotoLandmark('ajuntament', 22, 11, 14, 0xeee8de, true, 0.4);
  ajunt.position.set(ajuntLm.x - 1.5, terrain.heightAt(ajuntLm.x, ajuntLm.z - 20) - 0.4, ajuntLm.z - 21);
  group.add(ajunt);

  // 8. Biblioteca Municipal Martí Rosselló i Lloveras (real Wikimedia Commons facade)
  const bibLm = LANDMARKS.find((l) => l.id === 'biblioteca')!;
  const bib = buildPhotoLandmark('biblioteca', 28, 10, 18, 0xe6e4e0, false, 0.39);
  bib.position.set(bibLm.x, terrain.heightAt(bibLm.x, bibLm.z) - 0.4, bibLm.z);
  group.add(bib);

  // 9. Pavelló Municipal / Poliesportiu (real Wikimedia Commons facade)
  const pavLm = LANDMARKS.find((l) => l.id === 'pavello-municipal')!;
  const pav = buildPhotoLandmark('pavello', 36, 11, 24, 0xe0e2e4, false, 0.39);
  pav.position.set(pavLm.x, terrain.heightAt(pavLm.x, pavLm.z) - 0.4, pavLm.z);
  group.add(pav);

  // 10. Club Nàutic / Capitania at Marina Port Premià (real Wikimedia Commons facade)
  const nautic = buildPhotoLandmark('club-nautic', 24, 8, 14, 0xf2f0ec, false, 0.39);
  nautic.position.set(696.6, terrain.heightAt(696.6, 218.2) - 0.3, 218.2);
  group.add(nautic);

  // 11. Marina Port Premià piers & sailboats
  const marina = buildMarinaBoats(piers);
  group.add(marina.group);

  return { group, stainedGlassMat, updateBoats: marina.updateBoats };
}
