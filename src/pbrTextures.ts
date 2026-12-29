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

function toTex(canvas: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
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
  ctx.fillStyle = 'rgba(0,0,0,0.22)';
  ctx.fillRect(x, y + h, w, 4);
  bctx.fillStyle = '#f0f0f0';
  bctx.fillRect(x, y, w, h);
}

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

  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  // Paint real Poly Haven photographic masonry / plaster base tiled 2x2 for crisp scale
  if (basePhoto) {
    for (let ty = 0; ty < 2; ty++) {
      for (let tx = 0; tx < 2; tx++) {
        ctx.drawImage(basePhoto, tx * 256, ty * 256, 256, 256);
      }
    }
    // Gentle architectural tinting over the real photographic plaster/brick
    const tintOverlay: Record<FacadeStyle, string | null> = {
      obraVista: 'rgba(180, 92, 62, 0.14)',
      casaDeCos: 'rgba(252, 248, 240, 0.42)',
      eixampleStucco: 'rgba(242, 224, 198, 0.25)',
      coastalWhite: 'rgba(255, 255, 252, 0.68)',
      modernGray: 'rgba(165, 168, 172, 0.42)',
      industrial: 'rgba(192, 198, 204, 0.48)',
    };
    const tint = tintOverlay[style];
    if (tint) {
      ctx.fillStyle = tint;
      ctx.fillRect(0, 0, S, S);
    }
  } else {
    ctx.fillStyle = '#ebe3d6';
    ctx.fillRect(0, 0, S, S);
  }

  const cols = style === 'coastalWhite' || style === 'modernGray' ? 3 : 4;
  const rows = style === 'casaDeCos' ? 3 : 4;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    const isGround = r === rows - 1;

    if (style === 'coastalWhite' || style === 'modernGray' || style === 'obraVista') {
      ctx.fillStyle = style === 'modernGray' ? 'rgba(130,130,128,0.85)' : 'rgba(232,226,216,0.88)';
      ctx.fillRect(0, y0, S, 9);
      ctx.fillStyle = 'rgba(0,0,0,0.2)';
      ctx.fillRect(0, y0 + 9, S, 3);
      bctx.fillStyle = '#d8d8d8';
      bctx.fillRect(0, y0, S, 9);
    } else {
      ctx.fillStyle = 'rgba(70,58,45,0.2)';
      ctx.fillRect(0, y0, S, 4);
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(0, y0, S, 4);
    }

    if (isGround) {
      ctx.fillStyle =
        style === 'casaDeCos'
          ? 'rgba(210,202,190,0.75)'
          : style === 'obraVista'
            ? 'rgba(130,126,120,0.82)'
            : 'rgba(182,176,168,0.78)';
      ctx.fillRect(0, y0 + 6, S, rh - 6);
    }

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const seed = hash(c * 17.3 + r * 7.1, style.length * 5.7);

      if (isGround && (style === 'obraVista' || style === 'eixampleStucco' || style === 'coastalWhite')) {
        const sx = x0 + 9;
        const sy = y0 + 24;
        const sw = cw - 18;
        const sh = rh - 26;

        ctx.fillStyle = '#1d262d';
        ctx.fillRect(sx, sy, sw, sh);
        rctx.fillStyle = '#181818';
        rctx.fillRect(sx, sy, sw, sh);
        bctx.fillStyle = '#242424';
        bctx.fillRect(sx, sy, sw, sh);

        const awnColor = seed > 0.65 ? '#265c47' : seed > 0.35 ? '#a2412c' : '#2a4d74';
        drawStripedAwning(ctx, bctx, sx - 3, sy - 10, sw + 6, 13, awnColor, '#f4efe6');

        ectx.fillStyle = seed > 0.5 ? '#ffd480' : '#ffe3ad';
        ectx.fillRect(sx + 4, sy + 6, sw - 8, sh - 10);
        continue;
      }

      if (isGround && style === 'casaDeCos' && c === 1) {
        const dx = x0 + cw * 0.22;
        const dy = y0 + 26;
        const dw = cw * 0.56;
        const dh = rh - 26;
        ctx.fillStyle = '#5c3c28';
        ctx.fillRect(dx, dy, dw, dh);
        ctx.strokeStyle = '#3b2416';
        ctx.lineWidth = 4;
        ctx.strokeRect(dx + 5, dy + 5, dw - 10, dh - 10);
        bctx.fillStyle = '#3c3c3c';
        bctx.fillRect(dx, dy, dw, dh);
        continue;
      }

      if (style === 'industrial') {
        const wx = x0 + 12;
        const wy = y0 + 26;
        const ww = cw - 24;
        const wh = 38;
        ctx.fillStyle = '#2c3942';
        ctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#202020';
        rctx.fillRect(wx, wy, ww, wh);
        if (seed > 0.6) {
          ectx.fillStyle = '#ffdca0';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
        continue;
      }

      const padX = style === 'coastalWhite' || style === 'modernGray' ? 14 : 24;
      const wx = x0 + padX;
      const wy = y0 + 20;
      const ww = cw - padX * 2;
      const wh = rh - 38;

      ctx.fillStyle = '#222d36';
      ctx.fillRect(wx, wy, ww, wh);
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#627c8f');
      grad.addColorStop(0.5, '#304352');
      grad.addColorStop(1, '#1a242c');
      ctx.fillStyle = grad;
      ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);
      bctx.fillStyle = '#1e1e1e';
      bctx.fillRect(wx, wy, ww, wh);
      rctx.fillStyle = '#161616';
      rctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

      if (style === 'obraVista' || style === 'eixampleStucco' || style === 'modernGray') {
        const drop = seed > 0.55 ? wh * (0.28 + (seed - 0.55) * 0.7) : 10;
        ctx.fillStyle = style === 'modernGray' ? '#666b70' : seed > 0.75 ? '#8f887d' : '#c8c2b8';
        ctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
        for (let sy = wy + 6; sy < wy + drop; sy += 5) {
          ctx.fillStyle = 'rgba(0,0,0,0.16)';
          ctx.fillRect(wx + 2, sy, ww - 4, 1);
        }
        rctx.fillStyle = '#b0b0b0';
        rctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
      }

      if (style === 'casaDeCos') {
        const shutterCol = seed > 0.4 ? '#2f5a41' : '#6b4730';
        const sw = 16;
        ctx.fillStyle = shutterCol;
        ctx.fillRect(wx - sw - 2, wy, sw, wh);
        ctx.fillRect(wx + ww + 2, wy, sw, wh);
        for (let sy = wy + 4; sy < wy + wh; sy += 6) {
          ctx.fillStyle = 'rgba(0,0,0,0.22)';
          ctx.fillRect(wx - sw - 1, sy, sw - 2, 2);
          ctx.fillRect(wx + ww + 3, sy, sw - 2, 2);
        }
        bctx.fillStyle = '#bebebe';
        bctx.fillRect(wx - sw - 2, wy, sw, wh);
        bctx.fillRect(wx + ww + 2, wy, sw, wh);
      }

      if (style === 'coastalWhite') {
        ctx.fillStyle = '#eef0ed';
        ctx.fillRect(wx - 8, wy + wh - 24, ww + 16, 26);
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(wx - 8, wy + wh - 26, ww + 16, 2);
        bctx.fillStyle = '#e6e6e6';
        bctx.fillRect(wx - 8, wy + wh - 24, ww + 16, 26);
        if (seed > 0.72) {
          drawStripedAwning(ctx, bctx, wx - 4, wy - 4, ww + 8, 12, '#28608f', '#f4f6f8');
        }
      } else {
        const railY = wy + wh - 22;
        ctx.fillStyle = style === 'modernGray' ? 'rgba(180,200,215,0.45)' : 'rgba(28,32,36,0.85)';
        ctx.fillRect(wx - 6, railY, ww + 12, 3);
        if (style !== 'modernGray') {
          for (let bx = wx - 4; bx <= wx + ww + 4; bx += 7) {
            ctx.fillRect(bx, railY, 2, 22);
          }
        }
        ctx.fillStyle = '#cbc3b6';
        ctx.fillRect(wx - 8, wy + wh, ww + 16, 6);
        bctx.fillStyle = '#e2e2e2';
        bctx.fillRect(wx - 8, wy + wh, ww + 16, 6);

        if ((style === 'obraVista' || style === 'eixampleStucco') && seed > 0.78) {
          drawStripedAwning(ctx, bctx, wx - 4, wy - 3, ww + 8, 11, '#2b6147', '#f3eee6');
        }
      }

      if (seed > 0.54) {
        ectx.fillStyle = seed > 0.8 ? '#ffbc5e' : '#ffe0a6';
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

function createMajorAsphaltCanvas(baseAsphalt: HTMLImageElement | null): THREE.CanvasTexture {
  const S = 512;
  const [c, ctx] = makeCanvas(S);
  if (baseAsphalt) {
    ctx.drawImage(baseAsphalt, 0, 0, S, S);
  } else {
    ctx.fillStyle = '#383d42';
    ctx.fillRect(0, 0, S, S);
  }
  // Edge curb lines + crisp white dashed centerline
  ctx.fillStyle = 'rgba(235, 238, 242, 0.42)';
  ctx.fillRect(8, 0, 7, S);
  ctx.fillRect(S - 15, 0, 7, S);
  ctx.fillStyle = 'rgba(248, 248, 244, 0.82)';
  for (let y = 24; y < S; y += 128) {
    ctx.fillRect(S / 2 - 7, y, 14, 68);
  }
  return toTex(c, true);
}

function createFlatTerratSet(plasterImg: HTMLImageElement | null): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  if (plasterImg) {
    ctx.drawImage(plasterImg, 0, 0, S, S);
    ctx.fillStyle = 'rgba(176, 126, 98, 0.52)';
    ctx.fillRect(0, 0, S, S);
  } else {
    ctx.fillStyle = '#b48a72';
    ctx.fillRect(0, 0, S, S);
  }
  ctx.strokeStyle = 'rgba(80, 52, 38, 0.25)';
  ctx.lineWidth = 1;
  for (let i = 0; i < S; i += 32) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, S);
    ctx.moveTo(0, i);
    ctx.lineTo(S, i);
    ctx.stroke();
  }
  rctx.fillStyle = '#d8d8d8';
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
    ctx.fillStyle = '#6c9952';
    ctx.fillRect(0, 0, S, S);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    ctx.fillStyle = '#5c7e48';
    ctx.fillRect(0, 0, S, S);
  }
  rctx.fillStyle = '#e8e8e8';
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
    landmarkPhotos,
  };
}
