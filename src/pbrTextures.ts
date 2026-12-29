import * as THREE from 'three';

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
  facades: Record<'townhouse' | 'apartments' | 'coastal' | 'civic', FacadePbrSet>;
  terracottaRoof: SurfacePbrSet;
  flatRoof: SurfacePbrSet;
  asphaltMajor: SurfacePbrSet;
  asphaltStreet: SurfacePbrSet;
  pedestrian: SurfacePbrSet;
  sidewalk: SurfacePbrSet;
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

function addPlasterGrain(ctx: CanvasRenderingContext2D, bctx: CanvasRenderingContext2D, size: number, amount = 10) {
  for (let i = 0; i < size * 18; i++) {
    const x = Math.floor(hash(i, 1.3) * size);
    const y = Math.floor(hash(i, 7.9) * size);
    const w = 1 + Math.floor(hash(i, 3.1) * 3);
    const alpha = (hash(i, 9.7) - 0.5) * (amount / 255);
    ctx.fillStyle = alpha > 0 ? `rgba(255,250,240,${alpha})` : `rgba(40,30,20,${-alpha})`;
    ctx.fillRect(x, y, w, w);
    const bv = 128 + Math.round((hash(i, 5.5) - 0.5) * 40);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, w, w);
  }
}

function createFacadeSet(style: 'townhouse' | 'apartments' | 'coastal' | 'civic'): FacadePbrSet {
  const S = 512;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);
  const [cEm, ectx] = makeCanvas(S);

  // Neutral bright base so per-building vertex color tints naturally
  const baseHex =
    style === 'coastal' ? '#f4f2ee' : style === 'civic' ? '#e6dfd3' : style === 'townhouse' ? '#efe7da' : '#eae3d7';
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d8d8d8'; // matte plaster
  rctx.fillRect(0, 0, S, S);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, S, S);

  addPlasterGrain(ctx, bctx, S, style === 'civic' ? 18 : 11);

  // Subtle masonry courses for civic/historic buildings
  if (style === 'civic') {
    for (let y = 0; y < S; y += 32) {
      ctx.fillStyle = 'rgba(70,58,45,0.14)';
      ctx.fillRect(0, y, S, 2);
      bctx.fillStyle = '#555555';
      bctx.fillRect(0, y, S, 2);
    }
  }

  const cols = style === 'coastal' ? 3 : 4;
  const rows = 4;
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;
    // Floor cornice / slab molding
    ctx.fillStyle = 'rgba(85, 70, 55, 0.22)';
    ctx.fillRect(0, y0, S, 5);
    ctx.fillStyle = 'rgba(255, 252, 245, 0.35)';
    ctx.fillRect(0, y0 + 5, S, 3);
    bctx.fillStyle = '#c8c8c8';
    bctx.fillRect(0, y0, S, 6);

    const isGround = r === rows - 1;

    // Ground floor stone plinth + shopfront / wooden doors
    if (isGround) {
      ctx.fillStyle = style === 'civic' ? '#c8bfb0' : '#c9c1b5';
      ctx.fillRect(0, y0 + 4, S, rh - 4);
      bctx.fillStyle = '#909090';
      bctx.fillRect(0, y0 + 4, S, rh - 4);
    }

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const seed = hash(c * 13.7 + r * 5.3, style.length * 3.1);

      if (isGround && style === 'apartments') {
        // Catalan ground-floor shopfront + striped awning + lit vitrine
        const sx = x0 + 10;
        const sy = y0 + 22;
        const sw = cw - 20;
        const sh = rh - 24;

        ctx.fillStyle = '#2a353d';
        ctx.fillRect(sx, sy, sw, sh);
        rctx.fillStyle = '#222222'; // reflective glass
        rctx.fillRect(sx, sy, sw, sh);
        bctx.fillStyle = '#2c2c2c';
        bctx.fillRect(sx, sy, sw, sh);

        // Awning stripe above shop
        ctx.fillStyle = seed > 0.5 ? '#8f3f30' : '#2d5746';
        ctx.fillRect(sx - 4, sy - 10, sw + 8, 12);
        bctx.fillStyle = '#ececec';
        bctx.fillRect(sx - 4, sy - 10, sw + 8, 12);

        // Warm lit shop window at dusk/night
        ectx.fillStyle = '#ffd58a';
        ectx.fillRect(sx + 4, sy + 6, sw - 8, sh - 10);
        continue;
      }

      if (isGround && style === 'townhouse' && c === 1) {
        // Traditional wooden Catalan entrance door
        const dx = x0 + cw * 0.24;
        const dy = y0 + 24;
        const dw = cw * 0.52;
        const dh = rh - 24;
        ctx.fillStyle = '#6c4932';
        ctx.fillRect(dx, dy, dw, dh);
        ctx.strokeStyle = '#472f1f';
        ctx.lineWidth = 4;
        ctx.strokeRect(dx + 4, dy + 4, dw - 8, dh - 8);
        bctx.fillStyle = '#404040';
        bctx.fillRect(dx, dy, dw, dh);
        continue;
      }

      // Upper floor windows
      const padX = style === 'coastal' ? 18 : 26;
      const wx = x0 + padX;
      const wy = y0 + 20;
      const ww = cw - padX * 2;
      const wh = style === 'townhouse' ? rh - 36 : rh - 42;

      // Recessed dark window shadow + reflective sky-tinted glass
      ctx.fillStyle = '#25323c';
      ctx.fillRect(wx, wy, ww, wh);
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#5d7382');
      grad.addColorStop(0.45, '#31424e');
      grad.addColorStop(1, '#1d2830');
      ctx.fillStyle = grad;
      ctx.fillRect(wx + 3, wy + 3, ww - 6, wh - 6);

      // Mullions
      ctx.fillStyle = style === 'coastal' ? '#3a4147' : '#e6dfd3';
      ctx.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      ctx.fillRect(wx, wy + wh * 0.45, ww, 3);

      // Window recess in bump & glossy glass in roughness
      bctx.fillStyle = '#202020';
      bctx.fillRect(wx, wy, ww, wh);
      rctx.fillStyle = '#181818';
      rctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

      // Traditional Maresme louvered shutters (persianas mallorquinas) on townhouses
      if (style === 'townhouse') {
        const shutterCol = seed > 0.45 ? '#3e5e4a' : '#73533d';
        const sw = 15;
        ctx.fillStyle = shutterCol;
        ctx.fillRect(wx - sw - 2, wy, sw, wh);
        ctx.fillRect(wx + ww + 2, wy, sw, wh);
        bctx.fillStyle = '#b4b4b4';
        bctx.fillRect(wx - sw - 2, wy, sw, wh);
        bctx.fillRect(wx + ww + 2, wy, sw, wh);
      }

      // Balcony slab & dark wrought-iron railing
      if (style === 'apartments' || style === 'townhouse' || style === 'coastal') {
        const railY = wy + wh - 24;
        ctx.fillStyle = style === 'coastal' ? 'rgba(210,225,235,0.45)' : 'rgba(32,36,40,0.82)';
        ctx.fillRect(wx - 6, railY, ww + 12, 3);
        if (style !== 'coastal') {
          for (let bx = wx - 4; bx <= wx + ww + 4; bx += 7) {
            ctx.fillRect(bx, railY, 2, 24);
          }
        }
        // Concrete balcony sill
        ctx.fillStyle = '#cfc6b8';
        ctx.fillRect(wx - 8, wy + wh, ww + 16, 7);
        bctx.fillStyle = '#e0e0e0';
        bctx.fillRect(wx - 8, wy + wh, ww + 16, 7);
      }

      // Warm interior light at dusk/blue hour (~48% of windows lit)
      if (seed > 0.52) {
        ectx.fillStyle = seed > 0.78 ? '#ffbe66' : '#ffe0a8';
        ectx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);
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

  ctx.fillStyle = '#b66242';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#c8c8c8';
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
      const tone = 168 + Math.round((v - 0.5) * 34);
      const g = Math.round(tone * 0.54);
      const b = Math.round(tone * 0.36);

      const grad = ctx.createLinearGradient(x, y, x + tw, y);
      grad.addColorStop(0, `rgb(${tone - 32},${g - 18},${b - 12})`);
      grad.addColorStop(0.5, `rgb(${tone + 14},${g + 8},${b + 6})`);
      grad.addColorStop(1, `rgb(${tone - 38},${g - 22},${b - 14})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x, y, tw, th - 2);

      // Tile overlap shadow line
      ctx.fillStyle = 'rgba(42, 18, 10, 0.42)';
      ctx.fillRect(x, y + th - 4, tw, 4);

      const bgrad = bctx.createLinearGradient(x, y, x + tw, y);
      bgrad.addColorStop(0, '#383838');
      bgrad.addColorStop(0.5, '#e8e8e8');
      bgrad.addColorStop(1, '#303030');
      bctx.fillStyle = bgrad;
      bctx.fillRect(x, y, tw, th - 2);
    }
  }

  return {
    map: toTex(cCol, true, 1, 1),
    bumpMap: toTex(cBump, false, 1, 1),
    roughnessMap: toTex(cRough, false, 1, 1),
  };
}

function createFlatRoofSet(): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = '#b49e8a';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#dcdcdc';
  rctx.fillRect(0, 0, S, S);

  // Catalan square terracotta roof tiles (rajola catalana)
  const step = 32;
  for (let y = 0; y < S; y += step) {
    for (let x = 0; x < S; x += step) {
      const n = (hash(x, y) - 0.5) * 18;
      ctx.fillStyle = `rgb(${175 + n}, ${146 + n * 0.8}, ${124 + n * 0.7})`;
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }
  addPlasterGrain(ctx, bctx, S, 14);

  return {
    map: toTex(cCol, true, 1, 1),
    bumpMap: toTex(cBump, false, 1, 1),
    roughnessMap: toTex(cRough, false, 1, 1),
  };
}

function createAsphaltSet(withCenterline: boolean): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = '#363b40';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#d4d4d4';
  rctx.fillRect(0, 0, S, S);

  // Asphalt aggregate speckle
  for (let i = 0; i < 6500; i++) {
    const x = Math.floor(hash(i, 2.1) * S);
    const y = Math.floor(hash(i, 8.3) * S);
    const v = 42 + Math.floor(hash(i, 4.7) * 32);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 96 + Math.floor(hash(i, 6.1) * 64);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Edge curb lines
  ctx.fillStyle = 'rgba(220, 224, 228, 0.32)';
  ctx.fillRect(4, 0, 4, S);
  ctx.fillRect(S - 8, 0, 4, S);

  if (withCenterline) {
    ctx.fillStyle = 'rgba(244, 244, 240, 0.78)';
    for (let y = 16; y < S; y += 64) {
      ctx.fillRect(S / 2 - 4, y, 8, 34);
    }
  }

  return {
    map: toTex(cCol, true, 1, 1),
    bumpMap: toTex(cBump, false, 1, 1),
    roughnessMap: toTex(cRough, false, 1, 1),
  };
}

function createCobbleSet(baseRgb: [number, number, number], tileSize: number): SurfacePbrSet {
  const S = 256;
  const [cCol, ctx] = makeCanvas(S);
  const [cBump, bctx] = makeCanvas(S);
  const [cRough, rctx] = makeCanvas(S);

  ctx.fillStyle = `rgb(${baseRgb[0] - 25},${baseRgb[1] - 25},${baseRgb[2] - 25})`;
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
      bctx.fillStyle = '#c0c0c0';
      bctx.fillRect(x + offset + 2, y + 2, tileSize - 4, tileSize - 4);
    }
  }

  return {
    map: toTex(cCol, true, 1, 1),
    bumpMap: toTex(cBump, false, 1, 1),
    roughnessMap: toTex(cRough, false, 1, 1),
  };
}

export function createPbrLibrary(): PbrLibrary {
  return {
    facades: {
      townhouse: createFacadeSet('townhouse'),
      apartments: createFacadeSet('apartments'),
      coastal: createFacadeSet('coastal'),
      civic: createFacadeSet('civic'),
    },
    terracottaRoof: createTerracottaRoofSet(),
    flatRoof: createFlatRoofSet(),
    asphaltMajor: createAsphaltSet(true),
    asphaltStreet: createAsphaltSet(false),
    pedestrian: createCobbleSet([176, 166, 152], 24),
    sidewalk: createCobbleSet([192, 188, 180], 32),
  };
}
