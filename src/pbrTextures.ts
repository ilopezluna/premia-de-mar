import * as THREE from 'three';

export type FacadeStyle =
  | 'casaDeCos'
  | 'obraVista'
  | 'eixampleStucco'
  | 'coastalWhite'
  | 'modernGray'
  | 'industrial';

export interface FacadePbrSet {
  map: THREE.CanvasTexture;
  normalMap?: THREE.Texture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface SurfacePbrSet {
  map: THREE.Texture;
  normalMap?: THREE.Texture;
  bumpMap?: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export interface PbrLibrary {
  facades: Record<FacadeStyle, FacadePbrSet>;
  terracottaRoof: SurfacePbrSet;
  flatRoof: SurfacePbrSet;
  asphaltMajor: SurfacePbrSet;
  asphaltStreet: SurfacePbrSet;
  pedestrian: SurfacePbrSet;
  sidewalk: SurfacePbrSet;
  sand: SurfacePbrSet;
  grass: SurfacePbrSet;
  foliage: THREE.CanvasTexture;
  palmFrond: THREE.CanvasTexture;
  landmarkPhotos: Record<string, THREE.Texture>;
}

function hash(a: number, b: number): number {
  const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  return [c, c.getContext('2d')!];
}

function toTex(canvas: HTMLCanvasElement, srgb: boolean, clamp = false): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.wrapT = clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadTiledTex(url: string, srgb: boolean): Promise<THREE.Texture | null> {
  const img = await loadImage(url);
  if (!img) return null;
  const tex = new THREE.Texture(img);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function drawStripedAwning(
  ctx: CanvasRenderingContext2D,
  bctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  colorA: string,
  colorB: string,
) {
  const stripes = 7;
  const sw = w / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? colorA : colorB;
    ctx.fillRect(x + i * sw, y, sw + 0.5, h);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.16)';
  ctx.fillRect(x, y + h, w, 3);
  bctx.fillStyle = '#e8e8e8';
  bctx.fillRect(x, y, w, h);
}

// Soft, natural film-grade facade compositing over real Poly Haven brick & plaster photos
function createFacadeSet(
  style: FacadeStyle,
  basePhoto: HTMLImageElement | null,
  baseNormal: THREE.Texture | null,
): FacadePbrSet {
  const S = 512;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  const [cEm, ectx] = makeCanvas(S);

  rctx.fillStyle = '#e0e0e0';
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  if (basePhoto) {
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        ctx.drawImage(basePhoto, tx * 256, ty * 256, 256, 256);
      }
    }
    // Bright, luminous Mediterranean coastal tones (avoid dark muddy browns)
    const tintOverlay: Record<FacadeStyle, string | null> = {
      obraVista: 'rgba(244, 206, 182, 0.44)',
      casaDeCos: 'rgba(252, 249, 243, 0.74)',
      eixampleStucco: 'rgba(248, 240, 226, 0.64)',
      coastalWhite: 'rgba(254, 253, 250, 0.86)',
      modernGray: 'rgba(220, 222, 222, 0.68)',
      industrial: 'rgba(226, 228, 228, 0.72)',
    };
    const tint = tintOverlay[style];
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, S, S);
    }
  } else {
    ctx.fillStyle = '#e6dfd3';
    ctx.fillRect(0, 0, S, S);
  }

  // Subtle top-eave shadow & bottom weathering gradient baked right into the facade
  const topAO = ctx.createLinearGradient(0, 0, 0, 26);
  topAO.addColorStop(0, 'rgba(32,26,20,0.22)');
  topAO.addColorStop(1, 'rgba(32,26,20,0)');
  ctx.fillStyle = topAO;
  ctx.fillRect(0, 0, S, 26);

  const cols = style === 'coastalWhite' || style === 'modernGray' ? 3 : 4;
  const rows = style === 'casaDeCos' ? 3 : 4;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    const isGround = r === rows - 1;

    // Soft architectural slab lines (subtle, never harsh stripes)
    if (style === 'coastalWhite' || style === 'modernGray' || style === 'obraVista') {
      ctx.fillStyle = style === 'modernGray' ? 'rgba(142,140,136,0.62)' : 'rgba(224,218,208,0.68)';
      ctx.fillRect(0, y0, S, 7);
      ctx.fillStyle = 'rgba(28,24,20,0.14)';
      ctx.fillRect(0, y0 + 7, S, 3);
      bctx.fillStyle = '#c8c8c8';
      bctx.fillRect(0, y0, S, 7);
    } else {
      ctx.fillStyle = 'rgba(65,55,44,0.12)';
      ctx.fillRect(0, y0, S, 3);
    }

    if (isGround) {
      ctx.fillStyle =
        style === 'casaDeCos'
          ? 'rgba(202,195,184,0.65)'
          : style === 'obraVista'
            ? 'rgba(145,138,130,0.72)'
            : 'rgba(186,180,170,0.68)';
      ctx.fillRect(0, y0 + 5, S, rh - 5);
    }

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const seed = hash(c * 17.3 + r * 7.1, style.length * 5.7);

      if (isGround && (style === 'obraVista' || style === 'eixampleStucco' || style === 'coastalWhite')) {
        const sx = x0 + 10;
        const sy = y0 + 24;
        const sw = cw - 20;
        const sh = rh - 26;

        ctx.fillStyle = '#2a333a';
        ctx.fillRect(sx, sy, sw, sh);
        rctx.fillStyle = '#1e1e1e';
        rctx.fillRect(sx, sy, sw, sh);
        bctx.fillStyle = '#2c2c2c';
        bctx.fillRect(sx, sy, sw, sh);

        const awnColor = seed > 0.65 ? '#3b5e4d' : seed > 0.35 ? '#96513e' : '#3c5873';
        drawStripedAwning(ctx, bctx, sx - 2, sy - 9, sw + 4, 11, awnColor, '#ece7de');

        ectx.fillStyle = seed > 0.5 ? '#ffd485' : '#ffe3b2';
        ectx.fillRect(sx + 4, sy + 6, sw - 8, sh - 10);
        continue;
      }

      if (isGround && style === 'casaDeCos' && c === 1) {
        const dx = x0 + cw * 0.24;
        const dy = y0 + 28;
        const dw = cw * 0.52;
        const dh = rh - 28;
        ctx.fillStyle = '#634836';
        ctx.fillRect(dx, dy, dw, dh);
        ctx.strokeStyle = '#422e20';
        ctx.lineWidth = 3;
        ctx.strokeRect(dx + 4, dy + 4, dw - 8, dh - 8);
        bctx.fillStyle = '#404040';
        bctx.fillRect(dx, dy, dw, dh);
        continue;
      }

      if (style === 'industrial') {
        const wx = x0 + 14;
        const wy = y0 + 28;
        const ww = cw - 28;
        const wh = 34;
        ctx.fillStyle = '#384650';
        ctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#242424';
        rctx.fillRect(wx, wy, ww, wh);
        if (seed > 0.62) {
          ectx.fillStyle = '#ffdca0';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
        continue;
      }

      const padX = style === 'coastalWhite' || style === 'modernGray' ? 16 : 26;
      const wx = x0 + padX;
      const wy = y0 + 20;
      const ww = cw - padX * 2;
      const wh = rh - 40;

      // Soft sky-reflecting recessed glass (lower contrast, more photographic!)
      ctx.fillStyle = '#394650';
      ctx.fillRect(wx, wy, ww, wh);
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#788f9e');
      grad.addColorStop(0.48, '#4a5c68');
      grad.addColorStop(1, '#2f3b44');
      ctx.fillStyle = grad;
      ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      // Soft window lintel shadow
      ctx.fillStyle = 'rgba(20, 18, 16, 0.25)';
      ctx.fillRect(wx, wy, ww, 5);

      bctx.fillStyle = '#242424';
      bctx.fillRect(wx, wy, ww, wh);
      rctx.fillStyle = '#181818';
      rctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

      // Subtle half-rolled roller shutters
      if (style === 'obraVista' || style === 'eixampleStucco' || style === 'modernGray') {
        const drop = seed > 0.52 ? wh * (0.24 + (seed - 0.52) * 0.65) : 9;
        ctx.fillStyle = style === 'modernGray' ? '#7a7e82' : seed > 0.72 ? '#9c9589' : '#c6bfb4';
        ctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
        rctx.fillStyle = '#b4b4b4';
        rctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
      }

      // Muted olive/chestnut wooden Maresme shutters on casa de cos
      if (style === 'casaDeCos') {
        const shutterCol = seed > 0.42 ? '#425e4a' : '#735744';
        const sw = 14;
        ctx.fillStyle = shutterCol;
        ctx.fillRect(wx - sw - 2, wy, sw, wh);
        ctx.fillRect(wx + ww + 2, wy, sw, wh);
        bctx.fillStyle = '#bababa';
        bctx.fillRect(wx - sw - 2, wy, sw, wh);
        bctx.fillRect(wx + ww + 2, wy, sw, wh);
      }

      // Subtle balcony parapet or wrought-iron railing
      if (style === 'coastalWhite') {
        ctx.fillStyle = '#e8e7e2';
        ctx.fillRect(wx - 7, wy + wh - 22, ww + 14, 24);
        ctx.fillStyle = 'rgba(0,0,0,0.1)';
        ctx.fillRect(wx - 7, wy + wh - 24, ww + 14, 2);
        if (seed > 0.76) {
          drawStripedAwning(ctx, bctx, wx - 3, wy - 3, ww + 6, 10, '#416b8c', '#efede8');
        }
      } else {
        const railY = wy + wh - 20;
        ctx.fillStyle = style === 'modernGray' ? 'rgba(180,196,208,0.42)' : 'rgba(42,46,50,0.72)';
        ctx.fillRect(wx - 5, railY, ww + 10, 2);
        if (style !== 'modernGray') {
          for (let bx = wx - 4; bx <= wx + ww + 4; bx += 7) {
            ctx.fillRect(bx, railY, 1.5, 20);
          }
        }
        ctx.fillStyle = '#c8c0b4';
        ctx.fillRect(wx - 7, wy + wh, ww + 14, 5);

        if ((style === 'obraVista' || style === 'eixampleStucco') && seed > 0.8) {
          drawStripedAwning(ctx, bctx, wx - 3, wy - 2, ww + 6, 10, '#3e624e', '#eee9e0');
        }
      }

      if (seed > 0.56) {
        ectx.fillStyle = seed > 0.8 ? '#ffbe66' : '#ffe1aa';
        ectx.fillRect(wx + 4, wy + 12, ww - 8, wh - 20);
      }
    }
  }

  return {
    map: toTex(cCol, true),
    normalMap: baseNormal ?? undefined,
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
    emissiveMap: toTex(cEm, true),
  };
}

// Botanical alpha-tested leaf cluster texture for soft, photographic Mediterranean trees
function createFoliageTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  ctx.clearRect(0, 0, S, S);

  const cx = S / 2;
  const cy = S / 2;

  // Draw ~260 overlapping organic Mediterranean leaf daubs (darker core, sunlit rim)
  for (let i = 0; i < 260; i++) {
    const a = hash(i, 1.7) * Math.PI * 2;
    const rad = Math.sqrt(hash(i, 4.3)) * (S * 0.41);
    const x = cx + Math.cos(a) * rad;
    const y = cy + Math.sin(a) * rad * 0.92;
    const rx = 8 + hash(i, 7.1) * 12;
    const ry = 5 + hash(i, 9.3) * 8;
    const rot = hash(i, 2.9) * Math.PI;

    // Height-based self-shadowing: upper leaves warm sunlit olive-green, lower leaves deep shade
    const light = Math.max(0, Math.min(1, 0.72 - (y - cy) / (S * 0.75) + (hash(i, 5.5) - 0.5) * 0.25));
    const r = Math.round(52 + light * 62);
    const g = Math.round(78 + light * 74);
    const b = Math.round(42 + light * 32);

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  return toTex(c, true, true);
}

// Serrated arching Mediterranean palm frond alpha texture
function createPalmFrondTexture(): THREE.CanvasTexture {
  const S = 256;
  const [c, ctx] = makeCanvas(S);
  ctx.clearRect(0, 0, S, S);

  // Central stem
  ctx.strokeStyle = '#6a7c45';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(S / 2, S - 8);
  ctx.lineTo(S / 2, 12);
  ctx.stroke();

  // Paired leaflets fanning outward
  for (let y = 22; y < S - 24; y += 9) {
    const t = (y - 22) / (S - 46);
    const span = Math.sin(t * Math.PI) * 102 + 12;
    for (const side of [-1, 1]) {
      ctx.strokeStyle = y < S * 0.45 ? '#6d8f4b' : '#4d6f38';
      ctx.lineWidth = 3.2;
      ctx.beginPath();
      ctx.moveTo(S / 2, y);
      ctx.quadraticCurveTo(S / 2 + side * span * 0.55, y - 6, S / 2 + side * span, y + 14);
      ctx.stroke();
    }
  }

  return toTex(c, true, true);
}

function createMajorAsphaltCanvas(baseAsphalt: HTMLImageElement | null): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  if (baseAsphalt) {
    ctx.drawImage(baseAsphalt, 0, 0, S, S);
  } else {
    ctx.fillStyle = '#3d4247';
    ctx.fillRect(0, 0, S, S);
  }
  ctx.fillStyle = 'rgba(225, 228, 232, 0.34)';
  ctx.fillRect(8, 0, 6, S);
  ctx.fillRect(S - 14, 0, 6, S);
  ctx.fillStyle = 'rgba(238, 238, 234, 0.72)';
  for (let y = 24; y < S; y += 128) {
    ctx.fillRect(S / 2 - 6, y, 12, 64);
  }
  return toTex(c, true);
}

function createFlatTerratSet(plasterImg: HTMLImageElement | null): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  // Neutral bright base so multiplying by each building's real ICGC orthophoto roof color stays accurate
  if (plasterImg) {
    ctx.drawImage(plasterImg, 0, 0, S, S);
    ctx.fillStyle = 'rgba(242, 240, 236, 0.72)';
    ctx.fillRect(0, 0, S, S);
  } else {
    ctx.fillStyle = '#e4e0da';
    ctx.fillRect(0, 0, S, S);
  }
  ctx.strokeStyle = 'rgba(90, 84, 78, 0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < S; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.stroke();
  }
  rctx.fillStyle = '#dedede';
  rctx.fillRect(0, 0, S, S);
  return { map: toTex(cCol, true), roughnessMap: toTex(cRough, false) };
}

function createGrassSet(sandImg: HTMLImageElement | null): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  if (sandImg) {
    ctx.drawImage(sandImg, 0, 0, S, S);
    ctx.globalCompositeOperation = 'multiply';
    ctx.fillStyle = '#75915b';
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = '#637c4d';
    ctx.fillRect(0, 0, S, S);
  }
  rctx.fillStyle = '#eaeaea';
  rctx.fillRect(0, 0, S, S);
  return { map: toTex(cCol, true), roughnessMap: toTex(cRough, false) };
}

export async function loadPbrLibrary(): Promise<PbrLibrary> {
  const [
    brickImg,
    brickNor,
    plasterImg,
    plasterNor,
    terraDiff,
    terraNor,
    terraRough,
    asphaltImg,
    asphaltDiff,
    asphaltNor,
    asphaltRough,
    cobbleDiff,
    cobbleNor,
    cobbleRough,
    sandImg,
    sandDiff,
    sandNor,
    sandRough,
    ...landmarkLoaded
  ] = await Promise.all([
    loadImage('./textures/brick_diff.jpg'),
    loadTiledTex('./textures/brick_nor.jpg', false),
    loadImage('./textures/plaster_diff.jpg'),
    loadTiledTex('./textures/plaster_nor.jpg', false),
    loadTiledTex('./textures/terracotta_diff.jpg', true),
    loadTiledTex('./textures/terracotta_nor.jpg', false),
    loadTiledTex('./textures/terracotta_rough.jpg', false),
    loadImage('./textures/asphalt_diff.jpg'),
    loadTiledTex('./textures/asphalt_diff.jpg', true),
    loadTiledTex('./textures/asphalt_nor.jpg', false),
    loadTiledTex('./textures/asphalt_rough.jpg', false),
    loadTiledTex('./textures/cobble_diff.jpg', true),
    loadTiledTex('./textures/cobble_nor.jpg', false),
    loadTiledTex('./textures/cobble_rough.jpg', false),
    loadImage('./textures/sand_diff.jpg'),
    loadTiledTex('./textures/sand_diff.jpg', true),
    loadTiledTex('./textures/sand_nor.jpg', false),
    loadTiledTex('./textures/sand_rough.jpg', false),
    loadTiledTex('./textures/landmarks/sant-cristofol.jpg', true),
    loadTiledTex('./textures/landmarks/can-manent.jpg', true),
    loadTiledTex('./textures/landmarks/fabrica-del-gas.jpg', true),
    loadTiledTex('./textures/landmarks/masia-ribas.jpg', true),
    loadTiledTex('./textures/landmarks/estacio.jpg', true),
  ]);

  const fallbackRough = (() => {
    const [c, ctx] = makeCanvas(8);
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, 8, 8);
    return toTex(c, false);
  })();

  const landmarkKeys = ['sant-cristofol', 'can-manent', 'fabrica-del-gas', 'masia-ribas', 'estacio'];
  const landmarkPhotos: Record<string, THREE.Texture> = {};
  landmarkKeys.forEach((k, idx) => {
    const tex = landmarkLoaded[idx];
    if (tex) {
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      landmarkPhotos[k] = tex;
    }
  });

  const flatRoof = createFlatTerratSet(plasterImg);

  return {
    facades: {
      obraVista: createFacadeSet('obraVista', brickImg, brickNor),
      casaDeCos: createFacadeSet('casaDeCos', plasterImg, plasterNor),
      eixampleStucco: createFacadeSet('eixampleStucco', plasterImg, plasterNor),
      coastalWhite: createFacadeSet('coastalWhite', plasterImg, plasterNor),
      modernGray: createFacadeSet('modernGray', plasterImg, plasterNor),
      industrial: createFacadeSet('industrial', plasterImg, plasterNor),
    },
    terracottaRoof: {
      map: terraDiff ?? flatRoof.map,
      normalMap: terraNor ?? undefined,
      roughnessMap: terraRough ?? fallbackRough,
    },
    flatRoof,
    asphaltMajor: {
      map: createMajorAsphaltCanvas(asphaltImg),
      normalMap: asphaltNor ?? undefined,
      roughnessMap: asphaltRough ?? fallbackRough,
    },
    asphaltStreet: {
      map: asphaltDiff ?? createMajorAsphaltCanvas(asphaltImg),
      normalMap: asphaltNor ?? undefined,
      roughnessMap: asphaltRough ?? fallbackRough,
    },
    pedestrian: {
      map: cobbleDiff ?? flatRoof.map,
      normalMap: cobbleNor ?? undefined,
      roughnessMap: cobbleRough ?? fallbackRough,
    },
    sidewalk: {
      map: cobbleDiff ?? flatRoof.map,
      normalMap: cobbleNor ?? undefined,
      roughnessMap: cobbleRough ?? fallbackRough,
    },
    sand: {
      map: sandDiff ?? flatRoof.map,
      normalMap: sandNor ?? undefined,
      roughnessMap: sandRough ?? fallbackRough,
    },
    grass: createGrassSet(sandImg),
    foliage: createFoliageTexture(),
    palmFrond: createPalmFrondTexture(),
    landmarkPhotos,
  };
}
