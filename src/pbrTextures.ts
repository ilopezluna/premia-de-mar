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
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

export interface SurfacePbrSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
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

function toTex(canvas: HTMLCanvasElement, srgb: boolean, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addGrain(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, size: number, amount = 12) {
  for (let i = 0; i < size * 20; i++) {
    const x = Math.floor(hash(i, 1.3) * size);
    const y = Math.floor(hash(i, 7.9) * size);
    const w = 1 + Math.floor(hash(i, 3.1) * 3);
    const alpha = (hash(i, 9.7) - 0.5) * (amount / 255);
    ctx.fillStyle = alpha > 0 ? `rgba(255,250,242,${alpha})` : `rgba(30,24,18,${-alpha})`;
    ctx.fillRect(x, y, w, w);
    const bv = 128 + Math.round((hash(i, 5.5) - 0.5) * 44);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, w, w);
  }
}

function drawBrickCourses(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, size: number) {
  // Catalan exposed brick (obra vista)
  ctx.fillStyle = '#c9bdb2'; // mortar
  ctx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#484848';
  bctx.fillRect(0, 0, size, size);

  const bh = 8;
  const bw = 24;
  for (let y = 0; y < size; y += bh) {
    const offset = ((y / bh) % 2) * (bw / 2);
    for (let x = -bw; x < size + bw; x += bw) {
      const n = (hash(x + offset, y) - 0.5) * 26;
      const r = Math.min(255, Math.max(0, Math.round(182 + n)));
      const g = Math.min(255, Math.max(0, Math.round(108 + n * 0.65)));
      const b = Math.min(255, Math.max(0, Math.round(78 + n * 0.5)));
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x + offset + 1, y + 1, bw - 2, bh - 2);
      bctx.fillStyle = '#c4c4c4';
      bctx.fillRect(x + offset + 1, y + 1, bw - 2, bh - 2);
    }
  }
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

function createFacadeSet(style: FacadeStyle): FacadePbrSet {
  const S = 512;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  const [cEm, ectx] = makeCanvas(S);

  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);

  if (style === 'obraVista') {
    drawBrickCourses(ctx, bctx, S);
  } else {
    const baseHex: Record<Exclude<FacadeStyle, 'obraVista'>, string> = {
      casaDeCos: '#f4efe6',
      eixampleStucco: '#efe5d6',
      coastalWhite: '#f6f7f5',
      modernGray: '#dad7d2',
      industrial: '#d8dce0',
    };
    ctx.fillStyle = baseHex[style];
    ctx.fillRect(0, 0, S, S);
    bctx.fillStyle = '#808080';
    bctx.fillRect(0, 0, S, S);
    addGrain(ctx, bctx, S, style === 'industrial' ? 18 : 11);
  }

  // Horizontal panel seams for industrial / modernGray
  if (style === 'industrial' || style === 'modernGray') {
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = 'rgba(40,46,52,0.12)';
      ctx.fillRect(0, y, S, 2);
      bctx.fillStyle = '#5a5a5a';
      bctx.fillRect(0, y, S, 2);
    }
  }

  const cols = style === 'coastalWhite' || style === 'modernGray' ? 3 : 4;
  const rows = style === 'casaDeCos' ? 3 : 4;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    const isGround = r === rows - 1;

    // Horizontal concrete floor slabs / cornices
    if (style === 'coastalWhite' || style === 'modernGray' || style === 'obraVista') {
      ctx.fillStyle = style === 'modernGray' ? '#9e9b95' : '#e6e2da';
      ctx.fillRect(0, y0, S, 9);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, y0 + 9, S, 3);
      bctx.fillStyle = '#d8d8d8';
      bctx.fillRect(0, y0, S, 9);
    } else {
      ctx.fillStyle = 'rgba(70,58,45,0.18)';
      ctx.fillRect(0, y0, S, 4);
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(0, y0, S, 4);
    }

    // Ground floor plinth / commercial base
    if (isGround) {
      ctx.fillStyle =
        style === 'casaDeCos'
          ? '#d6cec2'
          : style === 'obraVista'
            ? '#8c8882'
            : style === 'modernGray'
              ? '#787b7f'
              : '#c2bab0';
      ctx.fillRect(0, y0 + 6, S, rh - 6);
      bctx.fillStyle = '#8c8c8c';
      bctx.fillRect(0, y0 + 6, S, rh - 6);
    }

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const seed = hash(c * 17.3 + r * 7.1, style.length * 5.7);

      // Ground-floor Catalan shopfronts on apartment blocks
      if (isGround && (style === 'obraVista' || style === 'eixampleStucco' || style === 'coastalWhite')) {
        const sx = x0 + 9;
        const sy = y0 + 24;
        const sw = cw - 18;
        const sh = rh - 26;

        ctx.fillStyle = '#1e272e';
        ctx.fillRect(sx, sy, sw, sh);
        rctx.fillStyle = '#1a1a1a';
        rctx.fillRect(sx, sy, sw, sh);
        bctx.fillStyle = '#242424';
        bctx.fillRect(sx, sy, sw, sh);

        // Signage header + striped awning
        const awnColor = seed > 0.65 ? '#265c47' : seed > 0.35 ? '#a2412c' : '#2a4d74';
        drawStripedAwning(ctx, bctx, sx - 3, sy - 10, sw + 6, 13, awnColor, '#f4efe6');

        // Warm lit shopfront interior at dusk/blue hour
        ectx.fillStyle = seed > 0.5 ? '#ffd480' : '#ffe3ad';
        ectx.fillRect(sx + 4, sy + 6, sw - 8, sh - 10);
        continue;
      }

      // Traditional wooden front door on Maresme casa de cos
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

      // Industrial high clerestory windows
      if (style === 'industrial') {
        const wx = x0 + 12;
        const wy = y0 + 26;
        const ww = cw - 24;
        const wh = 38;
        ctx.fillStyle = '#2c3942';
        ctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#202020';
        rctx.fillRect(wx, wy, ww, wh);
        bctx.fillStyle = '#262626';
        bctx.fillRect(wx, wy, ww, wh);
        if (seed > 0.6) {
          ectx.fillStyle = '#ffdca0';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
        continue;
      }

      // Upper floor windows & Mediterranean balconies
      const padX = style === 'coastalWhite' || style === 'modernGray' ? 14 : 24;
      const wx = x0 + padX;
      const wy = y0 + 20;
      const ww = cw - padX * 2;
      const wh = rh - 38;

      // Recessed reflective window glass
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

      // Half-rolled Mediterranean roller shutter (persiana enrotllable) on apartments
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

      // Traditional louvered Maresme shutters (persianas mallorquinas) on casa de cos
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

      // Balcony railings or white coastal terrace parapets
      if (style === 'coastalWhite') {
        ctx.fillStyle = '#eef0ed';
        ctx.fillRect(wx - 8, wy + wh - 24, ww + 16, 26);
        ctx.fillStyle = 'rgba(0,0,0,0.14)';
        ctx.fillRect(wx - 8, wy + wh - 26, ww + 16, 2);
        bctx.fillStyle = '#e6e6e6';
        bctx.fillRect(wx - 8, wy + wh - 24, ww + 16, 26);
        // Occasional Mediterranean blue/white terrace awning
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

        // Occasional green/white balcony awning on Maresme apartments
        if ((style === 'obraVista' || style === 'eixampleStucco') && seed > 0.78) {
          drawStripedAwning(ctx, bctx, wx - 4, wy - 3, ww + 8, 11, '#2b6147', '#f3eee6');
        }
      }

      // Warm lit interior window at dusk / blue hour (~45% lit)
      if (seed > 0.54) {
        ectx.fillStyle = seed > 0.8 ? '#ffbc5e' : '#ffe0a6';
        ectx.fillRect(wx + 4, wy + 12, ww - 8, wh - 20);
      }
    }
  }

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
    emissiveMap: toTex(cEm, true),
  };
}

function createTerracottaRoofSet(): SurfacePbrSet {
  const S = 512;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = '#b45e3e';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#cccccc';
  rctx.fillRect(0, 0, S, S);

  const cols = 16;
  const rows = 12;
  const tw = S / cols;
  const th = S / rows;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const x = c * tw;
      const y = r * th;
      const v = hash(c * 3.1, r * 7.7);
      const tone = 166 + Math.round((v - 0.5) * 38);
      const g = Math.round(tone * 0.53);
      const b = Math.round(tone * 0.35);

      const grad = ctx.createLinearGradient(x, y, x + tw, y);
      grad.addColorStop(0, `rgb(${tone - 34},${g - 18},${b - 12})`);
      grad.addColorStop(0.5, `rgb(${tone + 16},${g + 8},${b + 6})`);
      grad.addColorStop(1, `rgb(${tone - 38},${g - 22},${b - 14})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, tw, th - 2);

      ctx.fillStyle = 'rgba(42, 18, 10, 0.44)';
      ctx.fillRect(x, y + th - 4, tw, 4);

      const bgrad = bctx.createLinearGradient(x, y, x + tw, y);
      bgrad.addColorStop(0, '#363636');
      bgrad.addColorStop(0.5, '#eaeaea');
      bgrad.addColorStop(1, '#2e2e2e');
      bctx.fillStyle = bgrad;
      bctx.fillRect(x, y, tw, th - 2);
    }
  }

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

function createFlatRoofSet(): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = '#b48a72';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d8d8d8';
  rctx.fillRect(0, 0, S, S);

  // Classic Catalan flat-terrace terracotta pavers
  const step = 32;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const n = (hash(x, y) - 0.5) * 20;
      ctx.fillStyle = `rgb(${176 + n}, ${130 + n * 0.8}, ${106 + n * 0.7})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  addGrain(ctx, bctx, S, 14);

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

function createAsphaltSet(withCenterline: boolean): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = '#383d42';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(hash(i, 2.1) * S);
    const y = Math.floor(hash(i, 8.3) * S);
    const v = 44 + Math.floor(hash(i, 4.7) * 32);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 96 + Math.floor(hash(i, 6.1) * 64);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  ctx.fillStyle = 'rgba(225, 228, 232, 0.34)';
  ctx.fillRect(4, 0, 4, S);
  ctx.fillRect(S - 8, 0, 4, S);

  if (withCenterline) {
    ctx.fillStyle = 'rgba(245, 245, 242, 0.8)';
    for (let y = 16; y < S; y += 64) {
      ctx.fillRect(S / 2 - 4, y, 8, 34);
    }
  }

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

function createCobbleSet(baseRgb: [number, number, number], tileSize: number): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = `rgb(${baseRgb[0] - 26},${baseRgb[1] - 26},${baseRgb[2] - 26})`;
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#cccccc';
  rctx.fillRect(0, 0, S, S);

  for (let y = 0; y < S; y += tileSize) {
    const offset = ((y / tileSize) % 2) * (tileSize / 2);
    for (let x = -tileSize; x < S + tileSize; x += tileSize) {
      const n = (hash(x + offset, y) - 0.5) * 20;
      ctx.fillStyle = `rgb(${baseRgb[0] + n},${baseRgb[1] + n},${baseRgb[2] + n})`;
      ctx.fillRect(x + offset + 2, y + 2, tileSize - 4, tileSize - 4);
      bctx.fillStyle = '#c4c4c4';
      bctx.fillRect(x + offset + 2, y + 2, tileSize - 4, tileSize - 4);
    }
  }

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

function createNaturalSurface(baseHex: string, grainRgb: [number, number, number]): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#e8e8e8';
  rctx.fillRect(0, 0, S, S);

  for (let i = 0; i < 7000; i++) {
    const x = Math.floor(hash(i, 3.7) * S);
    const y = Math.floor(hash(i, 9.1) * S);
    const delta = (hash(i, 5.3) - 0.5) * 28;
    ctx.fillStyle = `rgb(${Math.round(grainRgb[0] + delta)},${Math.round(grainRgb[1] + delta)},${Math.round(grainRgb[2] + delta)})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 100 + Math.floor(hash(i, 1.9) * 56);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  return {
    map: toTex(cCol, true),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
  };
}

export function createPbrLibrary(): PbrLibrary {
  return {
    facades: {
      casaDeCos: createFacadeSet('casaDeCos'),
      obraVista: createFacadeSet('obraVista'),
      eixampleStucco: createFacadeSet('eixampleStucco'),
      coastalWhite: createFacadeSet('coastalWhite'),
      modernGray: createFacadeSet('modernGray'),
      industrial: createFacadeSet('industrial'),
    },
    terracottaRoof: createTerracottaRoofSet(),
    flatRoof: createFlatRoofSet(),
    asphaltMajor: createAsphaltSet(true),
    asphaltStreet: createAsphaltSet(false),
    pedestrian: createCobbleSet([176, 168, 156], 24),
    sidewalk: createCobbleSet([196, 192, 184], 32),
    sand: createNaturalSurface('#dfd0b0', [218, 200, 164]),
    grass: createNaturalSurface('#5c7e48', [94, 128, 72]),
  };
}
