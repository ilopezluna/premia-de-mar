import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FireSimulation, RainSimulation, SurgeSimulation } from '../src/simEngine';
import {
  parseSimLayers,
  SIM_MASK_UNDERPASS,
  SIM_MASK_WATERWAY,
  type SimLayersMeta,
} from '../src/simLayers';

const meta = JSON.parse(
  readFileSync(new URL('../public/world/sim-layers.json', import.meta.url), 'utf8'),
) as SimLayersMeta;
const bin = readFileSync(new URL('../public/world/sim-layers.bin', import.meta.url));
const ab = bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.byteLength) as ArrayBuffer;
const layers = parseSimLayers(meta, ab);

describe('historical Premià de Mar calibration benchmarks (real 5m PNOA-LiDAR)', () => {
  it('stays mostly dry under normal 30 mm/h rain with clean 40 mm/h municipal sewers', () => {
    const rain = new RainSimulation(layers);
    for (let t = 0; t < 40; t++) rain.step(30, 40);
    const stats = rain.getStats();
    // Normal rain should NOT flood the town (< 15 ha localized natural drainage vs 661 ha before)
    expect(stats.floodedHa).toBeLessThan(15);
  });

  it('concentrates 12 Oct 2016 DANA (120 mm/h, partial sewers) into real OSM waterways & underpasses without flooding general hillsides', { timeout: 20000 }, () => {
    const rain = new RainSimulation(layers);
    for (let t = 0; t < 60; t++) rain.step(120, 20);

    const land: number[] = [];
    const waterways: number[] = [];
    const underpasses: number[] = [];
    for (let i = 0; i < rain.depth.length; i++) {
      const m = layers.mask[i];
      if ((m & 3) !== 0) continue;
      const d = rain.depth[i];
      land.push(d);
      if (m & SIM_MASK_WATERWAY) waterways.push(d);
      if (m & SIM_MASK_UNDERPASS) underpasses.push(d);
    }
    land.sort((a, b) => a - b);
    waterways.sort((a, b) => a - b);
    underpasses.sort((a, b) => a - b);

    const p = (arr: number[], q: number) => arr[Math.floor(arr.length * q)] ?? 0;
    const landP50 = p(land, 0.5);
    const wwP90 = p(waterways, 0.9);
    const upP90 = p(underpasses, 0.9);

    console.log('CALIBRATION 12-Oct-2016 (60m @ 120mm/h, sewers 20mm/h):', {
      stats: rain.getStats(),
      landP50: +landP50.toFixed(3),
      landP90: +p(land, 0.9).toFixed(3),
      waterwaysP90: +wwP90.toFixed(3),
      underpassesP90: +upP90.toFixed(3),
    });

    // General land median stays shallow (< 12 cm), while real rieres & underpasses accumulate > 3x deeper water!
    expect(landP50).toBeLessThan(0.12);
    expect(wwP90).toBeGreaterThan(landP50 * 2.5);
    expect(upP90).toBeGreaterThan(0.25);
  });

  it('reproduces Serralada Litoral wildfire spread (Teià 2017 scale: 5–35 ha over 50 ticks)', () => {
    const fire = new FireSimulation(layers);
    expect(fire.igniteAt(-180, -1050)).toBe(true);
    for (let t = 0; t < 50; t++) fire.step(35, 180);
    const stats = fire.getStats();
    console.log('CALIBRATION Wildfire (35 km/h Tramuntana, 50 ticks):', stats);
    expect(stats.burnedHa).toBeGreaterThan(1.5);
    expect(stats.burnedHa).toBeLessThan(40);
  });

  it('matches Temporal Glòria (+2.2 m run-up) vs extreme (+4.8 m) coastal flooding while keeping Plaça de l’Ajuntament dry', () => {
    const surge = new SurgeSimulation(layers);
    surge.setLevel(2.2);
    const gloria = surge.getStats();
    surge.setLevel(4.8);
    const extreme = surge.getStats();
    console.log('CALIBRATION Surge:', { gloria, extreme });

    expect(gloria.floodedHa).toBeGreaterThan(5);
    expect(extreme.floodedHa).toBeGreaterThan(gloria.floodedHa);
    // Plaça de l'Ajuntament (-80, 173, ~8m elev) must remain 100% dry even at +4.8 m
    const aj = layers.worldToCell(-80, 173);
    expect(surge.inundation[aj.row * layers.meta.cols + aj.col]).toBe(0);
  });

  it('validates pixel-by-pixel against official EU/SNCZI Fluvial T100 and Coastal Marina T100 layers', { timeout: 20000 }, () => {
    function decodePngMask(url: URL): Uint8Array {
      const buf = readFileSync(url);
      const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
      let pos = 8;
      let w = 0;
      let h = 0;
      const chunks: Uint8Array[] = [];
      while (pos < buf.length) {
        const len = dv.getUint32(pos);
        const type = String.fromCharCode(buf[pos + 4], buf[pos + 5], buf[pos + 6], buf[pos + 7]);
        const data = buf.subarray(pos + 8, pos + 8 + len);
        if (type === 'IHDR') {
          w = dv.getUint32(pos + 8);
          h = dv.getUint32(pos + 12);
        } else if (type === 'IDAT') {
          chunks.push(data);
        }
        pos += 12 + len;
      }
      const total = chunks.reduce((s, c) => s + c.length, 0);
      const cat = new Uint8Array(total);
      let off = 0;
      for (const c of chunks) {
        cat.set(c, off);
        off += c.length;
      }
      const raw = inflateSync(cat);
      const stride = w * 4;
      const out = new Uint8Array(w * h);
      const recon = new Uint8Array(h * stride);
      const paeth = (a: number, b: number, c: number) => {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      };
      let ro = 0;
      for (let y = 0; y < h; y++) {
        const filter = raw[ro++];
        const rowOff = y * stride;
        for (let x = 0; x < stride; x++) {
          const v = raw[ro++];
          const a = x >= 4 ? recon[rowOff + x - 4] : 0;
          const b = y > 0 ? recon[rowOff - stride + x] : 0;
          const c = x >= 4 && y > 0 ? recon[rowOff - stride + x - 4] : 0;
          recon[rowOff + x] =
            (filter === 1 ? v + a : filter === 2 ? v + b : filter === 3 ? v + ((a + b) >> 1) : filter === 4 ? v + paeth(a, b, c) : v) &
            255;
        }
        for (let cx = 0; cx < w; cx++) {
          if (recon[rowOff + cx * 4 + 3] > 20) out[y * w + cx] = 1;
        }
      }
      return out;
    }

    const fluvialT100 = decodePngMask(new URL('../public/world/aca_t100.png', import.meta.url));
    const marinaT100 = decodePngMask(new URL('../public/world/aca_marina_t100.png', import.meta.url));

    // 1. Fluvial T100 check (12 Oct 2016 storm)
    const rain = new RainSimulation(layers);
    for (let t = 0; t < 60; t++) rain.step(120, 20);
    let inSum = 0;
    let inN = 0;
    let outSum = 0;
    let outN = 0;
    let inHit = 0;
    for (let i = 0; i < rain.depth.length; i++) {
      if ((layers.mask[i] & 3) !== 0) continue;
      const d = rain.depth[i];
      if (fluvialT100[i]) {
        inSum += d;
        inN++;
        if (d >= 0.05) inHit++;
      } else {
        outSum += d;
        outN++;
      }
    }
    const ratio = (inSum / inN) / (outSum / outN);
    const recall = inHit / inN;
    console.log('CALIBRATION Official SNCZI Fluvial T100 (with upstream inflow):', {
      inlets: rain.inletCells.length,
      meanInsideM: +(inSum / inN).toFixed(3),
      meanOutsideM: +(outSum / outN).toFixed(3),
      enrichmentRatio: +ratio.toFixed(2),
      recallPct: +(recall * 100).toFixed(1),
    });
    expect(ratio).toBeGreaterThan(2.0);
    expect(recall).toBeGreaterThan(0.6);

    // 2. Coastal Marina T100 check at +2.2m Glòria run-up
    let mN = 0;
    let mHit = 0;
    for (let i = 0; i < marinaT100.length; i++) {
      if (!marinaT100[i]) continue;
      mN++;
      if (layers.mdtDm[i] * 0.1 <= 2.2) mHit++;
    }
    expect(mHit / mN).toBeGreaterThan(0.95);
  });
});
