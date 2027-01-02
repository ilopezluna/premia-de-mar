import {
  FireSimulation,
  inspectSimulationPoint,
  RainSimulation,
  SurgeSimulation,
  type FireStats,
  type RainStats,
  type SimPointInspection,
  type SurgeStats,
} from './simEngine';
import { loadSimLayers, type SimLayers, type SimLayersMeta } from './simLayers';

export type WorkerSimMode = 'rain' | 'fire' | 'surge';

export type SimWorkerRequest =
  | { type: 'init'; baseUrl: string }
  | {
      type: 'step';
      mode: 'rain' | 'fire';
      rainIntensity: number;
      sewerCapacity: number;
      windKmh: number;
      windDeg: number;
      probe: { x: number; z: number } | null;
      rgbaBuf?: ArrayBuffer;
      flowBuf?: ArrayBuffer;
    }
  | { type: 'surge'; levelM: number; probe: { x: number; z: number } | null }
  | {
      type: 'reset';
      mode: WorkerSimMode;
      probe: { x: number; z: number } | null;
      rgbaBuf?: ArrayBuffer;
      flowBuf?: ArrayBuffer;
    }
  | {
      type: 'ignite';
      x: number;
      z: number;
      probe: { x: number; z: number } | null;
      rgbaBuf?: ArrayBuffer;
    }
  | { type: 'inspect'; mode: WorkerSimMode; x: number; z: number };

export type SimWorkerResponse =
  | { type: 'ready'; meta: SimLayersMeta }
  | { type: 'error'; message: string }
  | {
      type: 'frame';
      mode: 'rain' | 'fire';
      rgbaBuf: ArrayBuffer;
      flowBuf?: ArrayBuffer;
      flowCols?: number;
      flowRows?: number;
      stats: RainStats | FireStats;
      probe: SimPointInspection | null;
    }
  | { type: 'surge'; stats: SurgeStats; probe: SimPointInspection | null }
  | { type: 'probe'; probe: SimPointInspection };

const FLOW_COLS = 205;
const FLOW_ROWS = 166;

let layers: SimLayers | null = null;
let rainSim: RainSimulation | null = null;
let fireSim: FireSimulation | null = null;
let surgeSim: SurgeSimulation | null = null;

function probeAt(mode: WorkerSimMode, pt: { x: number; z: number } | null): SimPointInspection | null {
  if (!pt || !layers) return null;
  return inspectSimulationPoint(layers, mode, pt.x, pt.z, rainSim, fireSim, surgeSim);
}

function postFrame(
  mode: 'rain' | 'fire',
  probe: { x: number; z: number } | null,
  rgbaBuf?: ArrayBuffer,
  flowBuf?: ArrayBuffer,
) {
  if (!layers || !rainSim || !fireSim) return;
  const rgbaBytes = layers.meta.cols * layers.meta.rows * 4;
  const outRgba =
    rgbaBuf && rgbaBuf.byteLength === rgbaBytes ? new Uint8Array(rgbaBuf) : new Uint8Array(rgbaBytes);
  const transfers: Transferable[] = [outRgba.buffer];

  if (mode === 'rain') {
    rainSim.writeRgba(outRgba);
    const flowBytes = FLOW_COLS * FLOW_ROWS * 2 * 4;
    const outFlow =
      flowBuf && flowBuf.byteLength === flowBytes ? new Float32Array(flowBuf) : new Float32Array(FLOW_COLS * FLOW_ROWS * 2);
    rainSim.writeFlowField(FLOW_COLS, FLOW_ROWS, outFlow);
    transfers.push(outFlow.buffer);
    const msg: SimWorkerResponse = {
      type: 'frame',
      mode: 'rain',
      rgbaBuf: outRgba.buffer,
      flowBuf: outFlow.buffer,
      flowCols: FLOW_COLS,
      flowRows: FLOW_ROWS,
      stats: rainSim.getStats(),
      probe: probeAt('rain', probe),
    };
    self.postMessage(msg, { transfer: transfers });
  } else {
    fireSim.writeRgba(outRgba);
    const msg: SimWorkerResponse = {
      type: 'frame',
      mode: 'fire',
      rgbaBuf: outRgba.buffer,
      stats: fireSim.getStats(),
      probe: probeAt('fire', probe),
    };
    self.postMessage(msg, { transfer: transfers });
  }
}

self.onmessage = async (ev: MessageEvent<SimWorkerRequest>) => {
  const msg = ev.data;
  try {
    if (msg.type === 'init') {
      layers = await loadSimLayers(msg.baseUrl);
      rainSim = new RainSimulation(layers);
      fireSim = new FireSimulation(layers);
      surgeSim = new SurgeSimulation(layers);
      self.postMessage({ type: 'ready', meta: layers.meta } satisfies SimWorkerResponse);
      return;
    }

    if (!layers || !rainSim || !fireSim || !surgeSim) return;

    if (msg.type === 'step') {
      if (msg.mode === 'rain') rainSim.step(msg.rainIntensity, msg.sewerCapacity);
      else fireSim.step(msg.windKmh, msg.windDeg);
      postFrame(msg.mode, msg.probe, msg.rgbaBuf, msg.flowBuf);
    } else if (msg.type === 'surge') {
      surgeSim.setLevel(msg.levelM);
      self.postMessage({
        type: 'surge',
        stats: surgeSim.getStats(),
        probe: probeAt('surge', msg.probe),
      } satisfies SimWorkerResponse);
    } else if (msg.type === 'reset') {
      if (msg.mode === 'rain') {
        rainSim.reset();
        postFrame('rain', msg.probe, msg.rgbaBuf, msg.flowBuf);
      } else if (msg.mode === 'fire') {
        fireSim.reset();
        postFrame('fire', msg.probe, msg.rgbaBuf);
      } else {
        surgeSim.setLevel(0);
        self.postMessage({
          type: 'surge',
          stats: surgeSim.getStats(),
          probe: probeAt('surge', msg.probe),
        } satisfies SimWorkerResponse);
      }
    } else if (msg.type === 'ignite') {
      fireSim.igniteAt(msg.x, msg.z);
      postFrame('fire', msg.probe, msg.rgbaBuf);
    } else if (msg.type === 'inspect') {
      const p = probeAt(msg.mode, { x: msg.x, z: msg.z });
      if (p) self.postMessage({ type: 'probe', probe: p } satisfies SimWorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      type: 'error',
      message: err instanceof Error ? err.message : String(err),
    } satisfies SimWorkerResponse);
  }
};
