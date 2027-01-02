import {
  SIM_MASK_BUILDING,
  SIM_MASK_ROAD,
  SIM_MASK_SEA,
  SIM_MASK_UNDERPASS,
  SIM_MASK_WATERWAY,
  type SimLayers,
} from './simLayers';

export interface RainStats {
  maxDepthM: number;
  maxSpeedMs: number;
  floodedHa: number;
  simMinutes: number;
  ticks: number;
}

export interface FireStats {
  burningHa: number;
  burnedHa: number;
  buildingsAtRisk: number;
  ticks: number;
}

export interface SurgeStats {
  levelM: number;
  floodedHa: number;
  affectedBuildingCells: number;
}

const NB_DR = [-1, 1, 0, 0, -1, -1, 1, 1];
const NB_DC = [0, 0, -1, 1, -1, 1, -1, 1];
const NB_DIST = [1, 1, 1, 1, 1.414, 1.414, 1.414, 1.414];

export class RainSimulation {
  readonly layers: SimLayers;
  readonly depth: Float32Array;
  readonly inletCells: Int32Array;
  private readonly next: Float32Array;
  private readonly elevM: Float32Array;
  private readonly rowMinC: Int32Array;
  private readonly rowMaxC: Int32Array;
  private readonly maxLandRow: number;
  private ticks = 0;

  constructor(layers: SimLayers) {
    this.layers = layers;
    const { cols, rows } = layers.meta;
    const n = cols * rows;
    this.depth = new Float32Array(n);
    this.next = new Float32Array(n);
    this.elevM = new Float32Array(n);
    this.rowMinC = new Int32Array(rows);
    this.rowMaxC = new Int32Array(rows);
    let lastLandRow = 1;
    for (let r = 0; r < rows; r++) {
      const ro = r * cols;
      let minC = cols - 1;
      let maxC = 0;
      for (let c = 0; c < cols; c++) {
        const i = ro + c;
        this.elevM[i] = layers.mdtDm[i] * 0.1;
        if ((layers.mask[i] & SIM_MASK_SEA) === 0) {
          if (c < minC) minC = c;
          if (c > maxC) maxC = c;
          if (r > lastLandRow) lastLandRow = r;
        }
      }
      this.rowMinC[r] = Math.max(1, minC);
      this.rowMaxC[r] = Math.min(cols - 2, maxC);
    }
    this.maxLandRow = Math.min(rows - 2, lastLandRow);

    // Auto-detect northern boundary waterway inlets (Premià de Dalt / Serralada Litoral headwaters, first ~40m)
    const maxInletRow = Math.min(rows - 2, Math.max(8, Math.round(40 / layers.meta.cellHeightM)));
    const inlets: number[] = [];
    for (let r = 1; r <= maxInletRow; r++) {
      const ro = r * cols;
      for (let c = 1; c < cols - 1; c++) {
        const i = ro + c;
        const m = layers.mask[i];
        if ((m & SIM_MASK_WATERWAY) !== 0 && (m & (SIM_MASK_BUILDING | SIM_MASK_SEA)) === 0) {
          inlets.push(i);
        }
      }
    }
    this.inletCells = Int32Array.from(inlets);
  }

  reset() {
    this.depth.fill(0);
    this.next.fill(0);
    this.ticks = 0;
  }

  /**
   * Advance 1 simulated minute of rainfall & surface runoff.
   * @param rainMmPerHour Rainfall intensity in mm/h (e.g. 30 normal, 120 Oct-2016 DANA)
   * @param sewerCapacityMmH Municipal storm-sewer intake on urban streets in mm/h (40 optimal, 20 partial, 0 collapsed)
   */
  step(rainMmPerHour: number, sewerCapacityMmH = 20) {
    const { cols } = this.layers.meta;
    const mask = this.layers.mask;
    const veg = this.layers.vegM;
    const elev = this.elevM;
    const depth = this.depth;
    const next = this.next;

    // Exact physical rainfall per simulated minute (m/min)
    const addM = Math.max(0, rainMmPerHour) / 60000;
    const sewerDrainM = Math.max(0, sewerCapacityMmH) / 60000;
    // Permeable soil infiltration rates (m/min): forest ~32 mm/h, open soil ~18 mm/h, riera bed ~6 mm/h
    const forestInfil = 32 / 60000;
    const soilInfil = 18 / 60000;
    const waterwayInfil = 6 / 60000;

    // 1. Add net rainfall minus soil infiltration / municipal sewer intake (only over land rows)
    const activeLen = (this.maxLandRow + 2) * cols;
    for (let i = 0; i < activeLen; i++) {
      const m = mask[i];
      if ((m & (SIM_MASK_BUILDING | SIM_MASK_SEA)) !== 0) {
        depth[i] = 0;
        continue;
      }
      let sink = soilInfil;
      if ((m & SIM_MASK_WATERWAY) !== 0) {
        sink = waterwayInfil;
      } else if ((m & SIM_MASK_UNDERPASS) !== 0) {
        // Underpasses clog first and sit below gravity drainage
        sink = sewerDrainM * 0.35;
      } else if ((m & SIM_MASK_ROAD) !== 0) {
        // Paved urban street drained by municipal storm sewers (embornals)
        sink = sewerDrainM;
      } else if (veg[i] > 0) {
        sink = forestInfil;
      }
      const d = depth[i] + addM - sink;
      depth[i] = d > 0 ? d : 0;
    }

    // 1b. Inject upstream catchment discharge (Premià de Dalt / Serralada Litoral above north border)
    // Scale inflow by physical inlet area so total discharge (m3/min) is identical across grid resolutions
    const upstreamExcessMmH = Math.max(0, rainMmPerHour - 32);
    if (upstreamExcessMmH > 0 && this.inletCells.length > 0) {
      const cellArea = this.layers.meta.cellWidthM * this.layers.meta.cellHeightM;
      const inflowPerCellM =
        this.inletCells.length <= 4
          ? (upstreamExcessMmH / 60000) * 18.0
          : ((upstreamExcessMmH / 60000) * 95000) / (this.inletCells.length * cellArea);
      for (let k = 0; k < this.inletCells.length; k++) {
        const idx = this.inletCells[k];
        depth[idx] = Math.min(2.8, depth[idx] + inflowPerCellM);
      }
    }

    // 2. Run hydraulic flow-routing sub-steps per simulated minute (6 at 2.5m = 15 m/min, 3 at 5m = 15 m/min)
    const subSteps = this.layers.meta.cellWidthM <= 3.0 ? 6 : 3;
    const maxR = this.maxLandRow;
    const rowMinC = this.rowMinC;
    const rowMaxC = this.rowMaxC;
    for (let sub = 0; sub < subSteps; sub++) {
      next.set(depth.subarray(0, activeLen));
      for (let r = 1; r <= maxR; r++) {
        const cStart = rowMinC[r];
        const cEnd = rowMaxC[r];
        if (cStart > cEnd) continue;
        const rowOff = r * cols;
        for (let c = cStart; c <= cEnd; c++) {
          const i = rowOff + c;
          const d = depth[i];
          if (d <= 0.0005) continue;
          const m = mask[i];
          if ((m & (SIM_MASK_BUILDING | SIM_MASK_SEA)) !== 0) {
            next[i] = 0;
            continue;
          }

          const head = elev[i] + d;
          let sumSlope = 0;
          let s0 = 0;
          let s1 = 0;
          let s2 = 0;
          let s3 = 0;
          const iN = i - cols;
          const iS = i + cols;
          const iW = i - 1;
          const iE = i + 1;

          if ((mask[iN] & SIM_MASK_BUILDING) === 0) {
            const diff = head - (elev[iN] + depth[iN]);
            if (diff > 0) { s0 = diff; sumSlope += diff; }
          }
          if ((mask[iS] & SIM_MASK_BUILDING) === 0) {
            const diff = head - (elev[iS] + depth[iS]);
            if (diff > 0) { s1 = diff; sumSlope += diff; }
          }
          if ((mask[iW] & SIM_MASK_BUILDING) === 0) {
            const diff = head - (elev[iW] + depth[iW]);
            if (diff > 0) { s2 = diff; sumSlope += diff; }
          }
          if ((mask[iE] & SIM_MASK_BUILDING) === 0) {
            const diff = head - (elev[iE] + depth[iE]);
            if (diff > 0) { s3 = diff; sumSlope += diff; }
          }

          if (sumSlope > 0) {
            // Waterways & paved roads convey water faster (lower Manning roughness) than vegetated soil
            const mobility = (m & (SIM_MASK_WATERWAY | SIM_MASK_ROAD)) !== 0 ? 0.62 : 0.44;
            const outflow = Math.min(d * mobility, sumSlope * 0.35);
            const inv = outflow / sumSlope;
            next[i] -= outflow;
            if (s0 > 0 && (mask[iN] & SIM_MASK_SEA) === 0) next[iN] += s0 * inv;
            if (s1 > 0 && (mask[iS] & SIM_MASK_SEA) === 0) next[iS] += s1 * inv;
            if (s2 > 0 && (mask[iW] & SIM_MASK_SEA) === 0) next[iW] += s2 * inv;
            if (s3 > 0 && (mask[iE] & SIM_MASK_SEA) === 0) next[iE] += s3 * inv;
          }
        }
      }
      for (let i = 0; i < activeLen; i++) {
        const v = next[i];
        depth[i] = v > 0 ? (v > 5.0 ? 5.0 : v) : 0;
      }
    }

    this.ticks++;
  }

  /**
   * Compute physical surface flow velocity (m/s) at a grid cell using Manning's equation:
   * v = (1 / n) * d^(2/3) * S^(1/2), directed down the free-surface hydraulic gradient.
   */
  sampleFlowAtCell(col: number, row: number): { vx: number; vz: number; speedMs: number } {
    const { cols, rows, cellWidthM, cellHeightM } = this.layers.meta;
    const i = row * cols + col;
    const d = this.depth[i];
    if (d < 0.02) return { vx: 0, vz: 0, speedMs: 0 };
    const m = this.layers.mask[i];
    if ((m & (SIM_MASK_BUILDING | SIM_MASK_SEA)) !== 0) return { vx: 0, vz: 0, speedMs: 0 };

    const headC = this.elevM[i] + d;
    const cL = Math.max(0, col - 1);
    const cR = Math.min(cols - 1, col + 1);
    const rU = Math.max(0, row - 1);
    const rD = Math.min(rows - 1, row + 1);

    const headAt = (ni: number) =>
      (this.layers.mask[ni] & SIM_MASK_BUILDING) !== 0 ? headC : this.elevM[ni] + this.depth[ni];
    const hL = headAt(row * cols + cL);
    const hR = headAt(row * cols + cR);
    const hU = headAt(rU * cols + col);
    const hD = headAt(rD * cols + col);

    const gx = -(hR - hL) / (Math.max(1, cR - cL) * cellWidthM);
    const gz = -(hD - hU) / (Math.max(1, rD - rU) * cellHeightM);
    const slope = Math.hypot(gx, gz);
    if (slope < 1e-4) return { vx: 0, vz: 0, speedMs: 0 };

    // Manning roughness n: paved street 0.016, riera/underpass 0.030, open soil 0.055, forest/scrub 0.090
    let n = 0.055;
    if ((m & SIM_MASK_ROAD) !== 0) n = 0.016;
    else if ((m & (SIM_MASK_WATERWAY | SIM_MASK_UNDERPASS)) !== 0) n = 0.03;
    else if (this.layers.vegM[i] > 0) n = 0.09;

    const speedMs = Math.min(6.0, (1 / n) * Math.pow(d, 2 / 3) * Math.sqrt(slope));
    const scale = speedMs / slope;
    return { vx: gx * scale, vz: gz * scale, speedMs };
  }

  /**
   * Downsample active flow velocity into a compact [vx, vz] grid (max-speed pooling preserves narrow street/riera jets).
   */
  writeFlowField(outCols: number, outRows: number, outVxVz: Float32Array) {
    const { cols, rows } = this.layers.meta;
    const stepC = Math.max(1, Math.floor(cols / outCols));
    const stepR = Math.max(1, Math.floor(rows / outRows));
    for (let or = 0; or < outRows; or++) {
      const r0 = Math.min(rows - 1, Math.floor((or * rows) / outRows));
      const r1 = Math.min(rows, r0 + stepR);
      for (let oc = 0; oc < outCols; oc++) {
        const c0 = Math.min(cols - 1, Math.floor((oc * cols) / outCols));
        const c1 = Math.min(cols, c0 + stepC);
        let bestSpeed = 0;
        let bestVx = 0;
        let bestVz = 0;
        for (let r = r0; r < r1; r += 2) {
          const ro = r * cols;
          for (let c = c0; c < c1; c += 2) {
            if (this.depth[ro + c] < 0.04) continue;
            const f = this.sampleFlowAtCell(c, r);
            if (f.speedMs > bestSpeed) {
              bestSpeed = f.speedMs;
              bestVx = f.vx;
              bestVz = f.vz;
            }
          }
        }
        const o = (or * outCols + oc) * 2;
        outVxVz[o] = bestVx;
        outVxVz[o + 1] = bestVz;
      }
    }
  }

  getStats(): RainStats {
    const { cols, rows, cellWidthM, cellHeightM } = this.layers.meta;
    const cellHa = (cellWidthM * cellHeightM) / 10000;
    let maxDepthM = 0;
    let maxSpeedMs = 0;
    let wetCells = 0;
    for (let r = 0; r < rows; r++) {
      const ro = r * cols;
      for (let c = 0; c < cols; c++) {
        const d = this.depth[ro + c];
        if (d > maxDepthM) maxDepthM = d;
        if (d >= 0.08) {
          wetCells++; // significant surface flooding (>= 8cm)
          if ((r & 1) === 0 && (c & 1) === 0) {
            const s = this.sampleFlowAtCell(c, r).speedMs;
            if (s > maxSpeedMs) maxSpeedMs = s;
          }
        }
      }
    }
    return {
      maxDepthM: Math.round(maxDepthM * 100) / 100,
      maxSpeedMs: Math.round(maxSpeedMs * 10) / 10,
      floodedHa: Math.round(wetCells * cellHa * 100) / 100,
      simMinutes: this.ticks,
      ticks: this.ticks,
    };
  }

  writeRgba(out: Uint8Array) {
    const depth = this.depth;
    for (let i = 0; i < depth.length; i++) {
      const d = depth[i];
      const o = i * 4;
      if (d < 0.04) {
        out[o + 3] = 0;
        continue;
      }
      if (d < 0.22) {
        const t = (d - 0.04) / 0.18;
        out[o] = Math.round(56 - t * 24);
        out[o + 1] = Math.round(189 - t * 55);
        out[o + 2] = Math.round(248 - t * 18);
        out[o + 3] = Math.round(95 + t * 80);
      } else if (d < 0.65) {
        const t = (d - 0.22) / 0.43;
        out[o] = Math.round(32 - t * 8);
        out[o + 1] = Math.round(134 - t * 72);
        out[o + 2] = Math.round(230 - t * 30);
        out[o + 3] = Math.round(175 + t * 50);
      } else {
        out[o] = 35;
        out[o + 1] = 48;
        out[o + 2] = 168;
        out[o + 3] = 238;
      }
    }
  }
}

export class FireSimulation {
  readonly layers: SimLayers;
  // 0 = unburned, (0..1) = actively burning front, >= 1 = burned scar
  readonly state: Float32Array;
  private readonly heat: Float32Array;
  private readonly elevM: Float32Array;
  private ticks = 0;

  constructor(layers: SimLayers) {
    this.layers = layers;
    const n = layers.meta.cols * layers.meta.rows;
    this.state = new Float32Array(n);
    this.heat = new Float32Array(n);
    this.elevM = new Float32Array(n);
    for (let i = 0; i < n; i++) this.elevM[i] = layers.mdtDm[i] * 0.1;
  }

  reset() {
    this.state.fill(0);
    this.heat.fill(0);
    this.ticks = 0;
  }

  igniteCell(col: number, row: number): boolean {
    const { cols, rows } = this.layers.meta;
    const mask = this.layers.mask;
    const veg = this.layers.vegM;

    const searchR = Math.max(10, Math.round(50 / this.layers.meta.cellWidthM));
    let bestC = -1;
    let bestR = -1;
    let bestD = Infinity;
    for (let dr = -searchR; dr <= searchR; dr++) {
      const r = row + dr;
      if (r < 1 || r >= rows - 1) continue;
      for (let dc = -searchR; dc <= searchR; dc++) {
        const c = col + dc;
        if (c < 1 || c >= cols - 1) continue;
        const i = r * cols + c;
        if ((mask[i] & SIM_MASK_SEA) === 0 && veg[i] > 0) {
          const d = dr * dr + dc * dc;
          if (d < bestD) {
            bestD = d;
            bestC = c;
            bestR = r;
          }
        }
      }
    }
    if (bestC < 0) return false;

    const patchR = Math.max(1, Math.round(5 / this.layers.meta.cellWidthM));
    for (let dr = -patchR; dr <= patchR; dr++) {
      for (let dc = -patchR; dc <= patchR; dc++) {
        const r = bestR + dr;
        const c = bestC + dc;
        if (r > 0 && r < rows - 1 && c > 0 && c < cols - 1) {
          const i = r * cols + c;
          if ((mask[i] & SIM_MASK_SEA) === 0 && veg[i] > 0 && this.state[i] === 0) {
            this.state[i] = 0.25;
            this.heat[i] = 1.0;
          }
        }
      }
    }
    return true;
  }

  igniteAt(x: number, z: number): boolean {
    const { col, row } = this.layers.worldToCell(x, z);
    return this.igniteCell(col, row);
  }

  step(windKmh: number, windHeadingDeg: number) {
    const { cols, rows } = this.layers.meta;
    const mask = this.layers.mask;
    const veg = this.layers.vegM;
    const elev = this.elevM;
    const state = this.state;
    const heat = this.heat;

    const rad = (windHeadingDeg * Math.PI) / 180;
    const wx = Math.sin(rad);
    const wz = -Math.cos(rad);
    const windStrength = Math.min(1.6, Math.max(0, windKmh) / 45);
    // Keep physical spread speed (m/tick) consistent between 5m and 2.5m grids
    const subSteps = this.layers.meta.cellWidthM <= 3.0 ? 2 : 1;
    const rateScale = ((5.0 / this.layers.meta.cellWidthM) / subSteps) * (subSteps > 1 ? 1.15 : 1.0);

    for (let sub = 0; sub < subSteps; sub++) {
      for (let r = 1; r < rows - 1; r++) {
        const rowOff = r * cols;
        for (let c = 1; c < cols - 1; c++) {
          const i = rowOff + c;
          const s = state[i];
          if (s <= 0 || s >= 1.0) continue;

          const baseElev = elev[i];
          const intensity = Math.sin(s * Math.PI);

          for (let k = 0; k < 8; k++) {
            const nr = r + NB_DR[k];
            const nc = c + NB_DC[k];
            const ni = nr * cols + nc;
            if (state[ni] > 0) continue;
            const nm = mask[ni];
            if ((nm & SIM_MASK_SEA) !== 0) continue;

            const v = veg[ni];
            let fuel = 0;
            if (v > 0) {
              fuel = 0.65 + Math.min(20, v) * 0.04;
            } else if ((nm & SIM_MASK_BUILDING) !== 0) {
              fuel = 0.16;
            } else if ((nm & SIM_MASK_ROAD) !== 0) {
              fuel = 0.03; // paved road / C-32 firebreak
            } else {
              fuel = 0.24; // dry Mediterranean scrub/undergrowth (matollar)
            }

            const dist = NB_DIST[k];
            const dx = NB_DC[k] / dist;
            const dz = NB_DR[k] / dist;
            const windDot = dx * wx + dz * wz;
            const windFactor = Math.max(0.25, 1.0 + windDot * windStrength * 1.25);

            const slope = (elev[ni] - baseElev) / (dist * this.layers.meta.cellWidthM);
            const slopeFactor = Math.max(0.55, Math.min(2.2, 1.0 + slope * 1.8));

            heat[ni] += (0.62 * rateScale * intensity * fuel * windFactor * slopeFactor) / dist;
          }
        }
      }

      const burnStep = 0.055 / subSteps;
      for (let i = 0; i < state.length; i++) {
        if (state[i] > 0 && state[i] < 1.0) {
          state[i] = Math.min(1.0, state[i] + burnStep);
        } else if (state[i] === 0 && heat[i] >= 1.0) {
          state[i] = 0.08;
        }
      }
    }
    this.ticks++;
  }

  getStats(): FireStats {
    const cellHa = (this.layers.meta.cellWidthM * this.layers.meta.cellHeightM) / 10000;
    const mask = this.layers.mask;
    let burning = 0;
    let burned = 0;
    let bldgRisk = 0;
    for (let i = 0; i < this.state.length; i++) {
      const s = this.state[i];
      if (s > 0) {
        if (s < 1.0) burning++;
        burned++;
        if ((mask[i] & SIM_MASK_BUILDING) !== 0) bldgRisk++;
      }
    }
    return {
      burningHa: Math.round(burning * cellHa * 100) / 100,
      burnedHa: Math.round(burned * cellHa * 100) / 100,
      buildingsAtRisk: bldgRisk,
      ticks: this.ticks,
    };
  }

  writeRgba(out: Uint8Array) {
    const state = this.state;
    for (let i = 0; i < state.length; i++) {
      const s = state[i];
      const o = i * 4;
      if (s <= 0) {
        out[o + 3] = 0;
        continue;
      }
      if (s < 0.45) {
        const t = s / 0.45;
        out[o] = 255;
        out[o + 1] = Math.round(220 - t * 125);
        out[o + 2] = Math.round(45 - t * 35);
        out[o + 3] = 238;
      } else if (s < 0.9) {
        const t = (s - 0.45) / 0.45;
        out[o] = Math.round(255 - t * 185);
        out[o + 1] = Math.round(95 - t * 65);
        out[o + 2] = Math.round(12 + t * 16);
        out[o + 3] = Math.round(230 - t * 45);
      } else {
        out[o] = 34;
        out[o + 1] = 30;
        out[o + 2] = 28;
        out[o + 3] = 175;
      }
    }
  }
}

export class SurgeSimulation {
  readonly layers: SimLayers;
  readonly inundation: Float32Array;
  private levelM = 0;
  private affectedBldgs = 0;
  private floodedCells = 0;

  constructor(layers: SimLayers) {
    this.layers = layers;
    this.inundation = new Float32Array(layers.meta.cols * layers.meta.rows);
  }

  setLevel(levelM: number) {
    this.levelM = Math.max(0, levelM);
    this.inundation.fill(0);
    this.affectedBldgs = 0;
    this.floodedCells = 0;
    if (this.levelM <= 0.01) return;

    const { cols, rows } = this.layers.meta;
    const mdtDm = this.layers.mdtDm;
    const mask = this.layers.mask;
    const visited = new Uint8Array(cols * rows);
    const bldgHit = new Uint8Array(cols * rows);
    const queue = new Int32Array(cols * rows);
    let head = 0;
    let tail = 0;

    for (let i = 0; i < cols * rows; i++) {
      if ((mask[i] & SIM_MASK_SEA) !== 0) {
        visited[i] = 1;
        queue[tail++] = i;
      }
    }

    const levelDm = Math.round(this.levelM * 10);
    while (head < tail) {
      const idx = queue[head++];
      const r = (idx / cols) | 0;
      const c = idx - r * cols;

      for (let k = 0; k < 4; k++) {
        const nr = r + NB_DR[k];
        const nc = c + NB_DC[k];
        if (nr < 0 || nr >= rows || nc < 0 || nc >= cols) continue;
        const ni = nr * cols + nc;
        if (visited[ni]) continue;

        if (mdtDm[ni] <= levelDm) {
          visited[ni] = 1;
          if ((mask[ni] & SIM_MASK_BUILDING) !== 0) {
            if (!bldgHit[ni]) {
              bldgHit[ni] = 1;
              this.affectedBldgs++;
            }
          }
          if ((mask[ni] & SIM_MASK_SEA) === 0) {
            this.inundation[ni] = (levelDm - mdtDm[ni]) * 0.1;
            this.floodedCells++;
          }
          queue[tail++] = ni;
        }
      }
    }
  }

  getStats(): SurgeStats {
    const cellHa = (this.layers.meta.cellWidthM * this.layers.meta.cellHeightM) / 10000;
    return {
      levelM: this.levelM,
      floodedHa: Math.round(this.floodedCells * cellHa * 100) / 100,
      affectedBuildingCells: this.affectedBldgs,
    };
  }

  writeRgba(out: Uint8Array) {
    const inun = this.inundation;
    for (let i = 0; i < inun.length; i++) {
      const d = inun[i];
      const o = i * 4;
      if (d <= 0.01) {
        out[o + 3] = 0;
        continue;
      }
      const t = Math.min(1, d / 2.5);
      out[o] = Math.round(14 - t * 6);
      out[o + 1] = Math.round(165 - t * 90);
      out[o + 2] = Math.round(233 - t * 68);
      out[o + 3] = Math.round(145 + t * 75);
    }
  }
}

export type SimSurfaceType = 'sea' | 'underpass' | 'waterway' | 'building' | 'road' | 'forest' | 'land';

export interface SimPointInspection {
  elevationM: number;
  slopePct: number;
  vegetationM: number;
  surface: SimSurfaceType;
  waterDepthCm: number;
  waterSpeedMs: number;
  doorwayRisk: 'low' | 'sidewalk' | 'entry';
  hazard: 'low' | 'moderate' | 'high';
  fireState: 'unburned' | 'burning' | 'burned';
}

export function inspectSimulationPoint(
  layers: SimLayers,
  mode: 'rain' | 'fire' | 'surge',
  x: number,
  z: number,
  rain: RainSimulation | null,
  fire: FireSimulation | null,
  surge: SurgeSimulation | null,
): SimPointInspection {
  const s = layers.sampleAt(x, z);
  const { cols, rows, cellWidthM } = layers.meta;
  const idx = s.row * cols + s.col;
  const slope = layers.downhillSlopeAt(x, z);
  const slopePct = Math.round(Math.hypot(slope.gx, slope.gz) * 100);

  let surface: SimSurfaceType = 'land';
  if (s.isSea) surface = 'sea';
  else if (s.isUnderpass) surface = 'underpass';
  else if (s.isWaterway) surface = 'waterway';
  else if (s.isBuilding) surface = 'building';
  else if (s.isRoad) surface = 'road';
  else if (s.vegetationM > 0) surface = 'forest';

  let waterM = 0;
  let speedMs = 0;
  if (mode === 'rain' && rain) {
    if (s.isBuilding) {
      // Buildings are impermeable barriers: sample max water depth & flow speed around doorway perimeter (<= 10m)
      const rad = Math.max(2, Math.round(10 / cellWidthM));
      for (let dr = -rad; dr <= rad; dr++) {
        const rr = s.row + dr;
        if (rr < 0 || rr >= rows) continue;
        for (let dc = -rad; dc <= rad; dc++) {
          const cc = s.col + dc;
          if (cc < 0 || cc >= cols) continue;
          const ni = rr * cols + cc;
          if ((layers.mask[ni] & SIM_MASK_BUILDING) === 0) {
            if (rain.depth[ni] > waterM) waterM = rain.depth[ni];
            const sp = rain.sampleFlowAtCell(cc, rr).speedMs;
            if (sp > speedMs) speedMs = sp;
          }
        }
      }
    } else {
      waterM = rain.depth[idx];
      speedMs = rain.sampleFlowAtCell(s.col, s.row).speedMs;
    }
  } else if (mode === 'surge' && surge) {
    waterM = surge.inundation[idx];
  }
  const waterDepthCm = Math.round(waterM * 100);
  const waterSpeedMs = Math.round(speedMs * 10) / 10;
  const doorwayRisk: SimPointInspection['doorwayRisk'] =
    waterDepthCm >= 30 ? 'entry' : waterDepthCm >= 10 ? 'sidewalk' : 'low';

  // Combined flood hazard (Spanish RD 9/2008 / SNCZI depth-velocity stability criteria)
  const dv = waterM * speedMs;
  const hazard: SimPointInspection['hazard'] =
    waterDepthCm >= 30 || speedMs >= 1.5 || dv >= 0.5
      ? 'high'
      : waterDepthCm >= 10 || speedMs >= 0.8 || dv >= 0.15
        ? 'moderate'
        : 'low';

  let fireState: 'unburned' | 'burning' | 'burned' = 'unburned';
  if (fire) {
    const fs = fire.state[idx];
    if (fs >= 0.9) fireState = 'burned';
    else if (fs > 0) fireState = 'burning';
  }

  return {
    elevationM: Math.round(s.elevationM * 10) / 10,
    slopePct,
    vegetationM: s.vegetationM,
    surface,
    waterDepthCm,
    waterSpeedMs,
    doorwayRisk,
    hazard,
    fireState,
  };
}
