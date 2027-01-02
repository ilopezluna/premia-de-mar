export const SIM_MASK_BUILDING = 1;
export const SIM_MASK_SEA = 2;
export const SIM_MASK_ROAD = 4;
export const SIM_MASK_WATERWAY = 8;
export const SIM_MASK_UNDERPASS = 16;

export interface SimLayersMeta {
  cols: number;
  rows: number;
  cellWidthM: number;
  cellHeightM: number;
  offsetX: number;
  offsetZ: number;
  widthM: number;
  heightM: number;
  file?: string;
  compressed?: 'gzip';
  sources: Record<string, string>;
  stats: {
    bldgCells: number;
    roadCells: number;
    vegCells: number;
    seaCells: number;
  };
}

export interface SimCellSample {
  col: number;
  row: number;
  elevationM: number;
  vegetationM: number;
  isBuilding: boolean;
  isSea: boolean;
  isRoad: boolean;
  isWaterway: boolean;
  isUnderpass: boolean;
}

export interface SimLayers {
  meta: SimLayersMeta;
  mdtDm: Int16Array;
  vegM: Uint8Array;
  mask: Uint8Array;
  worldToCell: (x: number, z: number) => { col: number; row: number };
  cellToWorld: (col: number, row: number) => { x: number; z: number };
  sampleAt: (x: number, z: number) => SimCellSample;
  downhillSlopeAt: (x: number, z: number) => { gx: number; gz: number };
}

export function parseSimLayers(meta: SimLayersMeta, buffer: ArrayBuffer): SimLayers {
  const n = meta.cols * meta.rows;
  if (buffer.byteLength !== n * 4) {
    throw new Error(`Invalid sim-layers buffer size: expected ${n * 4}, got ${buffer.byteLength}`);
  }

  const mdtDm = new Int16Array(buffer, 0, n);
  const vegM = new Uint8Array(buffer, n * 2, n);
  const mask = new Uint8Array(buffer, n * 3, n);

  const minX = meta.offsetX - meta.widthM * 0.5;
  const minZ = meta.offsetZ - meta.heightM * 0.5;

  function worldToCell(x: number, z: number) {
    const col = Math.max(0, Math.min(meta.cols - 1, Math.floor((x - minX) / meta.cellWidthM)));
    const row = Math.max(0, Math.min(meta.rows - 1, Math.floor((z - minZ) / meta.cellHeightM)));
    return { col, row };
  }

  function cellToWorld(col: number, row: number) {
    return {
      x: minX + (col + 0.5) * meta.cellWidthM,
      z: minZ + (row + 0.5) * meta.cellHeightM,
    };
  }

  function sampleAt(x: number, z: number): SimCellSample {
    const { col, row } = worldToCell(x, z);
    const idx = row * meta.cols + col;
    const m = mask[idx];
    return {
      col,
      row,
      elevationM: mdtDm[idx] * 0.1,
      vegetationM: vegM[idx],
      isBuilding: (m & SIM_MASK_BUILDING) !== 0,
      isSea: (m & SIM_MASK_SEA) !== 0,
      isRoad: (m & SIM_MASK_ROAD) !== 0,
      isWaterway: (m & SIM_MASK_WATERWAY) !== 0,
      isUnderpass: (m & SIM_MASK_UNDERPASS) !== 0,
    };
  }

  // Central-difference downhill vector (-dH/dx, -dH/dz) for runoff & fire-slope simulations
  function downhillSlopeAt(x: number, z: number) {
    const { col, row } = worldToCell(x, z);
    const cL = Math.max(0, col - 1);
    const cR = Math.min(meta.cols - 1, col + 1);
    const rU = Math.max(0, row - 1);
    const rD = Math.min(meta.rows - 1, row + 1);
    const hL = mdtDm[row * meta.cols + cL] * 0.1;
    const hR = mdtDm[row * meta.cols + cR] * 0.1;
    const hU = mdtDm[rU * meta.cols + col] * 0.1;
    const hD = mdtDm[rD * meta.cols + col] * 0.1;
    const dx = Math.max(1, cR - cL) * meta.cellWidthM;
    const dz = Math.max(1, rD - rU) * meta.cellHeightM;
    return {
      gx: -(hR - hL) / dx,
      gz: -(hD - hU) / dz,
    };
  }

  return { meta, mdtDm, vegM, mask, worldToCell, cellToWorld, sampleAt, downhillSlopeAt };
}

export async function loadSimLayers(baseUrl = './world'): Promise<SimLayers> {
  const metaRes = await fetch(`${baseUrl}/sim-layers.json`);
  if (!metaRes.ok) throw new Error(`Failed to load sim-layers.json: ${metaRes.status}`);
  const meta = (await metaRes.json()) as SimLayersMeta;

  const file = meta.file ?? 'sim-layers.bin';
  const binRes = await fetch(`${baseUrl}/${file}`);
  if (!binRes.ok) throw new Error(`Failed to load ${file}: ${binRes.status}`);

  let buffer: ArrayBuffer;
  if (meta.compressed === 'gzip' && binRes.body) {
    const decompressed = binRes.body.pipeThrough(new DecompressionStream('gzip'));
    buffer = await new Response(decompressed).arrayBuffer();
  } else {
    buffer = await binRes.arrayBuffer();
  }
  return parseSimLayers(meta, buffer);
}
