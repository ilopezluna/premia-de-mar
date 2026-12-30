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
  groundFloor: FacadePbrSet;
  partyWall: SurfacePbrSet;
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

function heightCanvasToNormalTex(src: HTMLCanvasElement, strength = 2.6): THREE.CanvasTexture {
  const w = src.width;
  const h = src.height;
  const sctx = src.getContext('2d')!;
  const srcData = sctx.getImageData(0, 0, w, h).data;
  const [outCanvas, octx] = makeCanvas(w);
  outCanvas.height = h;
  const outImg = octx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number) => srcData[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((-dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }
  octx.putImageData(outImg, 0, 0);
  return toTex(outCanvas, false);
}

// Soft, natural film-grade facade compositing over real Poly Haven brick & plaster photos
function createFacadeSet(
  style: FacadeStyle,
  basePhoto: HTMLImageElement | null,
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

  const cols = 4;
  const rows = 4; // Always 4 real floors per vertical UV tile (1 floor = 0.25 V) so Catastro floor counts snap cleanly!
  const cw = S / cols;
  const rh = S / rows;

  for (let r = 0; r < rows; r++) {
    const y0 = r * rh;

    // Subtle horizontal floor slab line (never harsh thick bands)
    if (style === 'coastalWhite' || style === 'modernGray' || style === 'obraVista') {
      ctx.fillStyle = style === 'modernGray' ? 'rgba(155,154,150,0.5)' : 'rgba(232,228,220,0.62)';
      ctx.fillRect(0, y0, S, 5);
      ctx.fillStyle = 'rgba(28,24,20,0.12)';
      ctx.fillRect(0, y0 + 5, S, 2);
      bctx.fillStyle = '#c4c4c4';
      bctx.fillRect(0, y0, S, 5);
    } else {
      ctx.fillStyle = 'rgba(65,55,44,0.1)';
      ctx.fillRect(0, y0, S, 2);
    }

    for (let c = 0; c < cols; c++) {
      const x0 = c * cw;
      const seed = hash(c * 17.3 + r * 7.1, style.length * 5.7);

      if (style === 'industrial') {
        const wx = x0 + 16;
        const wy = y0 + 34;
        const ww = cw - 32;
        const wh = 30;
        ctx.fillStyle = '#384650';
        ctx.fillRect(wx, wy, ww, wh);
        rctx.fillStyle = '#242424';
        rctx.fillRect(wx, wy, ww, wh);
        if (seed > 0.65) {
          ectx.fillStyle = '#ffdca0';
          ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
        }
        continue;
      }

      // Authentic Catalan Maresme window/French-door proportions (clean, narrow, crisp frames)
      const padX = style === 'coastalWhite' || style === 'modernGray' ? 22 : 32;
      const wx = x0 + padX;
      const wy = y0 + 22;
      const ww = cw - padX * 2;
      const wh = rh - 40;

      // Crisp white/aluminum outer window frame
      ctx.fillStyle = style === 'modernGray' ? '#62686e' : '#e9e6df';
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Soft sky-reflecting recessed glass
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      grad.addColorStop(0, '#728998');
      grad.addColorStop(0.5, '#485a66');
      grad.addColorStop(1, '#2c3740');
      ctx.fillStyle = grad;
      ctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

      // Subtle center vertical mullion
      ctx.fillStyle = style === 'modernGray' ? '#585e64' : '#e2dfd7';
      ctx.fillRect(wx + ww / 2 - 1.5, wy, 3, wh);

      // Top lintel shadow
      ctx.fillStyle = 'rgba(20, 18, 16, 0.24)';
      ctx.fillRect(wx, wy, ww, 4);

      bctx.fillStyle = '#262626';
      bctx.fillRect(wx, wy, ww, wh);
      rctx.fillStyle = '#181818';
      rctx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);

      // Authentic Catalan roller-shutter box & occasional half-lowered shutter (persiana enrotllable)
      if (style === 'obraVista' || style === 'eixampleStucco' || style === 'modernGray') {
        const drop = seed > 0.58 ? wh * (0.22 + (seed - 0.58) * 0.55) : 7;
        ctx.fillStyle = style === 'modernGray' ? '#7a7e82' : seed > 0.72 ? '#a69e92' : '#d2ccc2';
        ctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
        rctx.fillStyle = '#b4b4b4';
        rctx.fillRect(wx + 2, wy + 2, ww - 4, drop);
      }

      // Traditional louvered wooden shutters (persianes mallorquines) on Maresme cases de cos
      if (style === 'casaDeCos') {
        const shutterCol = seed > 0.42 ? '#3f5c48' : '#735744';
        const sw = 12;
        ctx.fillStyle = shutterCol;
        ctx.fillRect(wx - sw - 2, wy, sw, wh);
        ctx.fillRect(wx + ww + 2, wy, sw, wh);
        bctx.fillStyle = '#bababa';
        ctx.fillRect(wx - sw - 2, wy, sw, wh);
        bctx.fillRect(wx + ww + 2, wy, sw, wh);
      }

      // Clean balcony parapet or thin wrought-iron railing
      if (style === 'coastalWhite') {
        ctx.fillStyle = '#ecebe6';
        ctx.fillRect(wx - 6, wy + wh - 20, ww + 12, 22);
        ctx.fillStyle = 'rgba(0,0,0,0.09)';
        ctx.fillRect(wx - 6, wy + wh - 22, ww + 12, 2);
        if (seed > 0.84) {
          drawStripedAwning(ctx, bctx, wx - 2, wy - 2, ww + 4, 9, '#466f8f', '#f0eee9');
        }
      } else {
        const railY = wy + wh - 18;
        ctx.fillStyle = style === 'modernGray' ? 'rgba(180,196,208,0.4)' : 'rgba(42,46,50,0.68)';
        ctx.fillRect(wx - 4, railY, ww + 8, 2);
        if (style !== 'modernGray') {
          for (let bx = wx - 3; bx <= wx + ww + 3; bx += 7) {
            ctx.fillRect(bx, railY, 1.5, 18);
          }
        }
        ctx.fillStyle = '#cfc7bc';
        ctx.fillRect(wx - 6, wy + wh, ww + 12, 4);
      }

      if (seed > 0.58) {
        ectx.fillStyle = seed > 0.82 ? '#ffbe66' : '#ffe1aa';
        ectx.fillRect(wx + 4, wy + 12, ww - 8, wh - 20);
      }
    }
  }

  // Subtle architectural weathering: soft rainwater streaks & plaster variation
  for (let i = 0; i < 42; i++) {
    const sx = hash(i, 4.1) * S;
    const sw = 12 + hash(i, 8.7) * 34;
    const grad = ctx.createLinearGradient(0, 0, 0, S);
    grad.addColorStop(0, 'rgba(55, 48, 40, 0.06)');
    grad.addColorStop(0.5, 'rgba(55, 48, 40, 0.02)');
    grad.addColorStop(1, 'rgba(40, 35, 30, 0.08)');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, 0, sw, S);
  }

  return {
    map: toTex(cCol, true),
    normalMap: heightCanvasToNormalTex(cBump, style === 'obraVista' ? 3.2 : 2.6),
    bumpMap: toTex(cBump, false),
    roughnessMap: toTex(cRough, false),
    emissiveMap: toTex(cEm, true),
  };
}

// Dedicated 1-story Catalan ground-floor strip (shopfronts, awnings, wooden portals, metal shutters)
// Never repeats vertically on upper floors!
function createGroundFloorSet(plasterImg: HTMLImageElement | null): FacadePbrSet {
  const W = 512;
  const H = 256;
  const cCol = document.createElement('canvas');
  cCol.width = W;
  cCol.height = H;
  const ctx = cCol.getContext('2d')!;

  const cBump = document.createElement('canvas');
  cBump.width = W;
  cBump.height = H;
  const bctx = cBump.getContext('2d')!;

  const cRough = document.createElement('canvas');
  cRough.width = W;
  cRough.height = H;
  const rctx = cRough.getContext('2d')!;

  const cEm = document.createElement('canvas');
  cEm.width = W;
  cEm.height = H;
  const ectx = cEm.getContext('2d')!;

  // Stone/granite ground-floor surround over real Poly Haven plaster
  if (plasterImg) {
    ctx.drawImage(plasterImg, 0, 0, W, H);
    ctx.fillStyle = 'rgba(222, 214, 202, 0.72)';
    ctx.fillRect(0, 0, W, H);
  } else {
    ctx.fillStyle = '#d6cfc4';
    ctx.fillRect(0, 0, W, H);
  }
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, W, H);
  rctx.fillStyle = '#d8d8d8';
  rctx.fillRect(0, 0, W, H);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, W, H);

  // Dark granite street plinth at bottom + top mezzanine cornice
  ctx.fillStyle = '#8d877e';
  ctx.fillRect(0, H - 18, W, 18);
  ctx.fillStyle = 'rgba(40,34,28,0.22)';
  ctx.fillRect(0, 0, W, 8);
  bctx.fillStyle = '#d8d8d8';
  bctx.fillRect(0, 0, W, 8);

  const bays = 4;
  const bw = W / bays;

  for (let b = 0; b < bays; b++) {
    const x0 = b * bw;

    if (b === 1) {
      // Residential Catalan building entrance portal (porteria) with wood/glass door + brass intercom
      const dx = x0 + 26;
      const dy = 48;
      const dw = bw - 52;
      const dh = H - 48;
      ctx.fillStyle = '#6f6a62';
      ctx.fillRect(dx - 8, dy - 8, dw + 16, dh + 8);
      ctx.fillStyle = '#4e3524';
      ctx.fillRect(dx, dy, dw, dh);
      ctx.fillStyle = '#2c3a44';
      ctx.fillRect(dx + 10, dy + 14, dw - 20, dh * 0.52);
      ctx.fillStyle = '#c8a96e'; // brass intercom panel
      ctx.fillRect(dx + dw + 12, dy + 72, 10, 26);
      bctx.fillStyle = '#303030';
      bctx.fillRect(dx, dy, dw, dh);
      rctx.fillStyle = '#222222';
      rctx.fillRect(dx + 10, dy + 14, dw - 20, dh * 0.52);
      ectx.fillStyle = '#ffdfa0';
      ectx.fillRect(dx + 12, dy + 18, dw - 24, dh * 0.45);
      continue;
    }

    if (b === 3) {
      // Authentic corrugated metal rolling shutter (persiana metàl·lica) on closed shopfront
      const sx = x0 + 12;
      const sy = 44;
      const sw = bw - 24;
      const sh = H - 44;
      ctx.fillStyle = '#9aa0a6';
      ctx.fillRect(sx, sy, sw, sh);
      for (let y = sy; y < H; y += 7) {
        ctx.fillStyle = 'rgba(30,36,42,0.28)';
        ctx.fillRect(sx, y, sw, 2);
        bctx.fillStyle = y % 14 === 0 ? '#b8b8b8' : '#585858';
        bctx.fillRect(sx, y, sw, 3);
      }
      rctx.fillStyle = '#888888';
      rctx.fillRect(sx, sy, sw, sh);
      continue;
    }

    // Bays 0 & 2: Lit Catalan neighborhood storefronts (fleca / cafè / comerç) with striped awnings
    const sx = x0 + 10;
    const sy = 56;
    const sw = bw - 20;
    const sh = H - 58;

    // Shop signboard fascia above awning
    ctx.fillStyle = b === 0 ? '#27473a' : '#73382c';
    ctx.fillRect(sx - 2, 16, sw + 4, 24);
    ctx.fillStyle = 'rgba(248, 244, 234, 0.78)';
    ctx.fillRect(sx + 16, 25, sw - 32, 6);

    // Glass vitrine with warm lit interior shelves
    const grad = ctx.createLinearGradient(sx, sy, sx, sy + sh);
    grad.addColorStop(0, '#3a4a55');
    grad.addColorStop(0.55, '#25313a');
    grad.addColorStop(1, '#1a2228');
    ctx.fillStyle = grad;
    ctx.fillRect(sx, sy, sw, sh);
    // Mullions & door frame
    ctx.fillStyle = '#333940';
    ctx.fillRect(sx + sw * 0.62, sy, 4, sh);
    ctx.fillRect(sx, sy + sh * 0.78, sw, 4);

    // Striped Catalan canvas awning
    drawStripedAwning(ctx, bctx, sx - 4, 40, sw + 8, 22, b === 0 ? '#2d5c47' : '#9c4330', '#f2ede3');

    bctx.fillStyle = '#242424';
    bctx.fillRect(sx, sy + 6, sw, sh - 6);
    rctx.fillStyle = '#181818';
    rctx.fillRect(sx, sy + 6, sw, sh - 6);

    // Cozy warm glowing shopfront interior at sunset & blue hour
    ectx.fillStyle = b === 0 ? '#ffd78a' : '#ffc974';
    ectx.fillRect(sx + 4, sy + 14, sw - 8, sh - 20);
  }

  return {
    map: toTex(cCol, true),
    normalMap: heightCanvasToNormalTex(cBump, 2.8),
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
    loadTiledTex('./textures/landmarks/ajuntament.jpg', true),
    loadTiledTex('./textures/landmarks/biblioteca.jpg', true),
    loadTiledTex('./textures/landmarks/pavello.jpg', true),
    loadTiledTex('./textures/landmarks/club-nautic.jpg', true),
    loadTiledTex('./textures/landmarks/estacio.jpg', true),
  ]);

  const fallbackRough = (() => {
    const [c, ctx] = makeCanvas(8);
    ctx.fillStyle = '#d4d4d4';
    ctx.fillRect(0, 0, 8, 8);
    return toTex(c, false);
  })();

  const landmarkKeys = [
    'sant-cristofol',
    'can-manent',
    'fabrica-del-gas',
    'masia-ribas',
    'ajuntament',
    'biblioteca',
    'pavello',
    'club-nautic',
    'estacio',
  ];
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

  const partyWall: SurfacePbrSet = {
    map: plasterImg ? (() => {
      const [c, ctx] = makeCanvas(256);
      ctx.drawImage(plasterImg, 0, 0, 256, 256);
      ctx.fillStyle = 'rgba(244, 238, 228, 0.65)';
      ctx.fillRect(0, 0, 256, 256);
      return toTex(c, true);
    })() : flatRoof.map,
    normalMap: plasterNor ?? undefined,
    roughnessMap: fallbackRough,
  };

  return {
    facades: {
      obraVista: createFacadeSet('obraVista', brickImg),
      casaDeCos: createFacadeSet('casaDeCos', plasterImg),
      eixampleStucco: createFacadeSet('eixampleStucco', plasterImg),
      coastalWhite: createFacadeSet('coastalWhite', plasterImg),
      modernGray: createFacadeSet('modernGray', plasterImg),
      industrial: createFacadeSet('industrial', plasterImg),
    },
    groundFloor: createGroundFloorSet(plasterImg),
    partyWall,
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
