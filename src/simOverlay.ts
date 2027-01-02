import * as THREE from 'three';
import type { FireStats, RainStats, SimPointInspection, SimSurfaceType, SurgeStats } from './simEngine';
import type { SimLayersMeta } from './simLayers';
import type { SimWorkerRequest, SimWorkerResponse } from './simWorker';
import type { TerrainSampler } from './terrain';

export type SimMode = 'rain' | 'fire' | 'surge';

export interface SimController {
  isOpen: () => boolean;
  setOpen: (open: boolean) => void;
  update: (dt: number) => void;
  handleGroundClick: (worldX: number, worldZ: number) => boolean;
  inspectAt: (worldX: number, worldZ: number, placeLabel: string) => void;
}

const SURFACE_LABELS: Record<SimSurfaceType, string> = {
  sea: 'Mar',
  underpass: 'Pas soterrat',
  waterway: 'Riera / torrent',
  building: 'Edifici',
  road: 'Carrer asfaltat',
  forest: 'Bosc / arbrat',
  land: 'Sòl obert',
};

const FLOW_PARTICLES = 1600;

export function mountSimulations(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  onFlyTo: (x: number, z: number, camOffset: [number, number, number]) => void,
): SimController {
  let open = false;
  let mode: SimMode = 'rain';
  let running = false;
  let loading = false;
  let workerBusy = false;
  let worker: Worker | null = null;
  let meta: SimLayersMeta | null = null;

  let texture: THREE.DataTexture | null = null;
  let spareRgbaBuf: ArrayBuffer | null = null;
  let overlayMesh: THREE.Mesh | null = null;
  let surgeWaterMesh: THREE.Mesh | null = null;
  let officialRefMesh: THREE.Mesh | null = null;
  let showOfficialRef = false;
  let probePoint: { x: number; z: number; label: string } | null = null;
  let accum = 0;

  // Coarse Manning velocity field for 60 fps animated 3D water flow streaks
  let flowField: Float32Array | null = null;
  let spareFlowBuf: ArrayBuffer | null = null;
  let flowCols = 0;
  let flowRows = 0;
  let flowSources: number[] = [];

  const partX = new Float32Array(FLOW_PARTICLES);
  const partZ = new Float32Array(FLOW_PARTICLES);
  const partAge = new Float32Array(FLOW_PARTICLES);
  const partMaxAge = new Float32Array(FLOW_PARTICLES);
  const linePos = new Float32Array(FLOW_PARTICLES * 6);
  const lineCol = new Float32Array(FLOW_PARTICLES * 6);
  for (let i = 0; i < FLOW_PARTICLES; i++) {
    partAge[i] = Math.random() * 2.5;
    partMaxAge[i] = 1.2 + Math.random() * 1.6;
  }
  const flowGeo = new THREE.BufferGeometry();
  const flowPosAttr = new THREE.BufferAttribute(linePos, 3);
  const flowColAttr = new THREE.BufferAttribute(lineCol, 3);
  flowPosAttr.setUsage(THREE.DynamicDrawUsage);
  flowColAttr.setUsage(THREE.DynamicDrawUsage);
  flowGeo.setAttribute('position', flowPosAttr);
  flowGeo.setAttribute('color', flowColAttr);
  const flowLines = new THREE.LineSegments(
    flowGeo,
    new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    }),
  );
  flowLines.visible = false;
  flowLines.frustumCulled = false;
  flowLines.renderOrder = 5;
  scene.add(flowLines);

  // Crisp golden 3D pin marker for the active inspected point
  const probePin = new THREE.Group();
  const pinStem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.45, 0.2, 22, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd485 }),
  );
  pinStem.position.y = 11;
  const pinHead = new THREE.Mesh(
    new THREE.SphereGeometry(2.2, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffd485 }),
  );
  pinHead.position.y = 22.5;
  probePin.add(pinStem, pinHead);
  probePin.visible = false;
  probePin.renderOrder = 6;
  scene.add(probePin);

  let rainIntensity = 120; // mm/h (12 Oct 2016 benchmark default)
  let sewerCapacity = 20; // mm/h (partial clogging)
  let windKmh = 35;
  let windDeg = 180; // Tramuntana blowing North -> South (toward town/sea)
  let surgeLevel = 2.2; // meters (Temporal Glòria 2020 run-up)

  const btnSim = document.getElementById('btn-sim')!;
  const panel = document.getElementById('sim-panel')!;
  const tabs = panel.querySelectorAll<HTMLButtonElement>('[data-sim-tab]');
  const panes = panel.querySelectorAll<HTMLElement>('[data-sim-pane]');
  const statusEl = document.getElementById('sim-status')!;
  const statsEl = document.getElementById('sim-stats')!;
  const probeEl = document.getElementById('sim-probe')!;
  const legendBar = document.getElementById('sim-legend-bar')!;
  const legendLabels = document.getElementById('sim-legend-labels')!;
  const playBtn = document.getElementById('sim-play')!;
  const resetBtn = document.getElementById('sim-reset')!;
  const igniteBtn = document.getElementById('sim-ignite-default')!;

  const rainSlider = document.getElementById('sim-rain-slider') as HTMLInputElement;
  const rainVal = document.getElementById('sim-rain-val')!;
  const sewerSelect = document.getElementById('sim-sewer-select') as HTMLSelectElement;
  const windSlider = document.getElementById('sim-wind-slider') as HTMLInputElement;
  const windVal = document.getElementById('sim-wind-val')!;
  const windDirSelect = document.getElementById('sim-wind-dir') as HTMLSelectElement;
  const surgeSlider = document.getElementById('sim-surge-slider') as HTMLInputElement;
  const surgeVal = document.getElementById('sim-surge-val')!;
  const officialToggle = document.getElementById('sim-official-toggle') as HTMLInputElement;

  function renderProbe(p: SimPointInspection | null) {
    if (!probePoint || !p) return;
    let reading: string;
    if (mode === 'fire') {
      reading =
        p.fireState === 'burning'
          ? 'Foc: Front actiu'
          : p.fireState === 'burned'
            ? 'Foc: Cremat'
            : `Vegetació: ${p.vegetationM} m`;
    } else if (p.surface === 'building') {
      const riskLabel =
        p.hazard === 'high' || p.doorwayRisk === 'entry'
          ? "Risc d'entrada a baixos!"
          : p.hazard === 'moderate' || p.doorwayRisk === 'sidewalk'
            ? 'Aigua a la vorera'
            : 'Sense risc directe';
      const speedTxt = mode === 'rain' && p.waterSpeedMs > 0 ? ` · ${p.waterSpeedMs.toFixed(1)} m/s` : '';
      reading = `Portal/carrer: ${p.waterDepthCm} cm${speedTxt} (${riskLabel})`;
    } else {
      const hazardLabel =
        p.hazard === 'high' ? 'Perill alt' : p.hazard === 'moderate' ? 'Precaució' : 'Baix';
      const speedTxt =
        mode === 'rain' && p.waterSpeedMs > 0
          ? ` · ${p.waterSpeedMs.toFixed(1)} m/s (${hazardLabel})`
          : '';
      reading = `Aigua: ${p.waterDepthCm} cm${speedTxt}`;
    }
    probeEl.innerHTML = `<strong>${probePoint.label}</strong> · ${SURFACE_LABELS[p.surface]}<br/>Cota ${p.elevationM.toFixed(1)} m · Pendent ${p.slopePct}% · <strong>${reading}</strong>`;
  }

  function rebuildFlowSources() {
    flowSources = [];
    if (!flowField || flowCols === 0 || flowRows === 0) return;
    for (let i = 0; i < flowCols * flowRows; i++) {
      const vx = flowField[i * 2];
      const vz = flowField[i * 2 + 1];
      if (vx * vx + vz * vz >= 0.09) flowSources.push(i); // >= 0.3 m/s
    }
  }

  function respawnParticle(i: number) {
    if (!meta || flowSources.length === 0) return;
    const cellIdx = flowSources[(Math.random() * flowSources.length) | 0];
    const r = (cellIdx / flowCols) | 0;
    const c = cellIdx - r * flowCols;
    const minX = meta.offsetX - meta.widthM * 0.5;
    const minZ = meta.offsetZ - meta.heightM * 0.5;
    partX[i] = minX + ((c + Math.random()) / flowCols) * meta.widthM;
    partZ[i] = minZ + ((r + Math.random()) / flowRows) * meta.heightM;
    partAge[i] = 0;
    partMaxAge[i] = 1.0 + Math.random() * 1.4;
  }

  function updateFlowStreaks(dt: number) {
    const show = open && mode === 'rain' && flowField !== null && flowSources.length > 0 && meta !== null;
    flowLines.visible = show;
    if (!show || !flowField || !meta) return;

    const minX = meta.offsetX - meta.widthM * 0.5;
    const minZ = meta.offsetZ - meta.heightM * 0.5;
    const invW = flowCols / meta.widthM;
    const invH = flowRows / meta.heightM;
    const stepDt = Math.min(dt, 0.05);

    for (let i = 0; i < FLOW_PARTICLES; i++) {
      partAge[i] += stepDt;
      if (partAge[i] >= partMaxAge[i] || (partX[i] === 0 && partZ[i] === 0)) {
        respawnParticle(i);
      }
      const px = partX[i];
      const pz = partZ[i];
      const c = Math.max(0, Math.min(flowCols - 1, ((px - minX) * invW) | 0));
      const r = Math.max(0, Math.min(flowRows - 1, ((pz - minZ) * invH) | 0));
      const o = (r * flowCols + c) * 2;
      const vx = flowField[o];
      const vz = flowField[o + 1];
      const speed = Math.hypot(vx, vz);

      const vOff = i * 6;
      if (speed < 0.15) {
        respawnParticle(i);
        linePos[vOff] = linePos[vOff + 3] = 0;
        linePos[vOff + 1] = linePos[vOff + 4] = -100;
        linePos[vOff + 2] = linePos[vOff + 5] = 0;
        continue;
      }

      // Advect visibly along true Manning velocity vector
      const nx = px + vx * stepDt * 9.5;
      const nz = pz + vz * stepDt * 9.5;
      const tailLen = Math.min(18, 4.5 + speed * 4.5);
      const tx = nx - (vx / speed) * tailLen;
      const tz = nz - (vz / speed) * tailLen;
      const y = terrain.heightAt(nx, nz) + 0.72;

      partX[i] = nx;
      partZ[i] = nz;

      linePos[vOff] = tx;
      linePos[vOff + 1] = y;
      linePos[vOff + 2] = tz;
      linePos[vOff + 3] = nx;
      linePos[vOff + 4] = y;
      linePos[vOff + 5] = nz;

      // Fast currents shift from bright cyan to crisp white-amber alert streaks
      const fast = Math.min(1, speed / 2.2);
      lineCol[vOff] = 0.22 + fast * 0.25;
      lineCol[vOff + 1] = 0.78 + fast * 0.18;
      lineCol[vOff + 2] = 0.98 - fast * 0.15;
      lineCol[vOff + 3] = 0.85 + fast * 0.15;
      lineCol[vOff + 4] = 0.96 - fast * 0.1;
      lineCol[vOff + 5] = 1.0 - fast * 0.35;
    }
    flowPosAttr.needsUpdate = true;
    flowColAttr.needsUpdate = true;
  }

  function sendToWorker(req: SimWorkerRequest, transfer: Transferable[] = []) {
    if (!worker) return;
    worker.postMessage(req, transfer);
  }

  function probeCoords(): { x: number; z: number } | null {
    return probePoint ? { x: probePoint.x, z: probePoint.z } : null;
  }

  function postStep() {
    if (!worker || !meta || workerBusy || mode === 'surge') return;
    workerBusy = true;
    const transfer: Transferable[] = [];
    const req: SimWorkerRequest = {
      type: 'step',
      mode,
      rainIntensity,
      sewerCapacity,
      windKmh,
      windDeg,
      probe: probeCoords(),
    };
    if (spareRgbaBuf) {
      req.rgbaBuf = spareRgbaBuf;
      transfer.push(spareRgbaBuf);
      spareRgbaBuf = null;
    }
    if (mode === 'rain' && spareFlowBuf) {
      req.flowBuf = spareFlowBuf;
      transfer.push(spareFlowBuf);
      spareFlowBuf = null;
    }
    sendToWorker(req, transfer);
  }

  function setupSceneMeshes(m: SimLayersMeta) {
    const { cols, rows, widthM, heightM, offsetX, offsetZ } = m;
    const initialRgba = new Uint8Array(cols * rows * 4);
    texture = new THREE.DataTexture(initialRgba, cols, rows, THREE.RGBAFormat);
    texture.flipY = true;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;

    const geo = new THREE.PlaneGeometry(widthM, heightM, 180, 145);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setY(i, terrain.heightAt(pos.getX(i) + offsetX, pos.getZ(i) + offsetZ) + 0.42);
    }
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    overlayMesh = new THREE.Mesh(geo, mat);
    overlayMesh.position.set(offsetX, 0, offsetZ);
    overlayMesh.visible = open && mode !== 'surge';
    overlayMesh.renderOrder = 3;
    scene.add(overlayMesh);

    const surgeGeo = new THREE.PlaneGeometry(widthM, heightM);
    surgeGeo.rotateX(-Math.PI / 2);
    const surgeMat = new THREE.MeshStandardMaterial({
      color: 0x0b74b8,
      roughness: 0.18,
      metalness: 0.12,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    surgeWaterMesh = new THREE.Mesh(surgeGeo, surgeMat);
    surgeWaterMesh.position.set(offsetX, surgeLevel, offsetZ);
    surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
    surgeWaterMesh.renderOrder = 4;
    scene.add(surgeWaterMesh);

    const texLoader = new THREE.TextureLoader();
    const refGroup = new THREE.Group();
    for (const file of ['./world/aca_t500.png', './world/aca_marina_t100.png']) {
      const refTex = texLoader.load(file);
      refTex.colorSpace = THREE.SRGBColorSpace;
      const refMat = new THREE.MeshBasicMaterial({
        map: refTex,
        color: 0xff4fd8,
        transparent: true,
        opacity: 0.82,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      });
      const mesh = new THREE.Mesh(geo, refMat);
      mesh.position.set(offsetX, 0.2, offsetZ);
      mesh.renderOrder = 5;
      refGroup.add(mesh);
    }
    officialRefMesh = refGroup as unknown as THREE.Mesh;
    officialRefMesh.visible = open && showOfficialRef;
    scene.add(officialRefMesh);
  }

  function ensureLoaded() {
    if (meta || loading) return;
    loading = true;
    statusEl.textContent = 'Carregant capes PNOA-LiDAR a 2,5 m…';
    worker = new Worker(new URL('./simWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (ev: MessageEvent<SimWorkerResponse>) => {
      const msg = ev.data;
      if (msg.type === 'ready') {
        meta = msg.meta;
        loading = false;
        setupSceneMeshes(meta);
        statusEl.textContent = 'MDT 2,5 m + velocitat Manning + Web Worker actius';
        if (mode !== 'surge' && !running) {
          statsEl.textContent = 'Llest · Prem «Inicia» per començar';
        }
        sendToWorker({ type: 'surge', levelM: surgeLevel, probe: probeCoords() });
        if (probePoint) {
          sendToWorker({ type: 'inspect', mode, x: probePoint.x, z: probePoint.z });
        }
        return;
      }
      if (msg.type === 'error') {
        loading = false;
        workerBusy = false;
        statusEl.textContent = 'Error carregant capes de simulació';
        console.error(msg.message);
        return;
      }
      if (msg.type === 'frame') {
        workerBusy = false;
        if (texture) {
          const prev = texture.image.data as Uint8Array;
          spareRgbaBuf = prev.buffer as ArrayBuffer;
          texture.image.data = new Uint8Array(msg.rgbaBuf);
          texture.needsUpdate = true;
        }
        if (msg.flowBuf && msg.flowCols && msg.flowRows) {
          if (flowField) spareFlowBuf = flowField.buffer as ArrayBuffer;
          flowField = new Float32Array(msg.flowBuf);
          flowCols = msg.flowCols;
          flowRows = msg.flowRows;
          rebuildFlowSources();
        }
        if (msg.mode === 'rain') {
          const s = msg.stats as RainStats;
          statsEl.textContent = `t=${s.simMinutes} min · Màx: ${s.maxDepthM.toFixed(2)} m · ${s.maxSpeedMs.toFixed(1)} m/s · Negat: ${s.floodedHa.toFixed(1)} ha`;
        } else {
          const s = msg.stats as FireStats;
          statsEl.textContent = `Crema: ${s.burningHa.toFixed(1)} ha · Total: ${s.burnedHa.toFixed(1)} ha · Edificis risc: ${s.buildingsAtRisk}`;
        }
        if (overlayMesh) overlayMesh.visible = open && mode !== 'surge';
        if (surgeWaterMesh) surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
        renderProbe(msg.probe);
        return;
      }
      if (msg.type === 'surge') {
        if (mode === 'surge') {
          const s: SurgeStats = msg.stats;
          if (surgeWaterMesh) surgeWaterMesh.position.y = surgeLevel;
          statsEl.textContent = `Nivell +${s.levelM.toFixed(1)} m · Costa inundada: ${s.floodedHa.toFixed(1)} ha · Cel·les edifici: ${s.affectedBuildingCells}`;
          if (overlayMesh) overlayMesh.visible = false;
          if (surgeWaterMesh) surgeWaterMesh.visible = open && surgeLevel > 0.05;
          renderProbe(msg.probe);
        }
        return;
      }
      if (msg.type === 'probe') {
        renderProbe(msg.probe);
      }
    };
    const baseUrl = new URL('./world', window.location.href).href;
    sendToWorker({ type: 'init', baseUrl });
  }

  function refreshLegend() {
    legendBar.className = `sim-legend-bar ${mode}`;
    if (mode === 'rain') {
      legendLabels.innerHTML = '<span>4 cm</span><span>22 cm</span><span>65+ cm</span>';
    } else if (mode === 'fire') {
      legendLabels.innerHTML = '<span>Front actiu</span><span>Brasa</span><span>Cremat</span>';
    } else {
      legendLabels.innerHTML = '<span>0 m</span><span>+1.2 m</span><span>+2.5+ m</span>';
    }
  }

  function setMode(next: SimMode) {
    mode = next;
    tabs.forEach((b) => b.classList.toggle('active', b.dataset.simTab === next));
    panes.forEach((p) => p.classList.toggle('hidden', p.dataset.simPane !== next));
    playBtn.classList.toggle('hidden', next === 'surge');
    refreshLegend();
    if (overlayMesh) overlayMesh.visible = open && mode !== 'surge';
    if (surgeWaterMesh) surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
    flowLines.visible = open && mode === 'rain' && flowSources.length > 0;
    if (next === 'surge') {
      sendToWorker({ type: 'surge', levelM: surgeLevel, probe: probeCoords() });
      onFlyTo(40, 480, [-260, 210, 420]);
    } else if (next === 'fire') {
      onFlyTo(-150, -750, [-420, 360, 560]);
    }
    if (probePoint) {
      sendToWorker({ type: 'inspect', mode, x: probePoint.x, z: probePoint.z });
    }
  }

  function setOpen(next: boolean) {
    open = next;
    panel.classList.toggle('hidden', !open);
    btnSim.classList.toggle('active', open);
    btnSim.setAttribute('aria-expanded', String(open));
    if (overlayMesh) overlayMesh.visible = open && mode !== 'surge';
    if (surgeWaterMesh) surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
    if (officialRefMesh) officialRefMesh.visible = open && showOfficialRef;
    flowLines.visible = open && mode === 'rain' && flowSources.length > 0;
    probePin.visible = open && probePoint !== null;
    if (open) {
      refreshLegend();
      ensureLoaded();
      if (meta && probePoint) {
        sendToWorker({ type: 'inspect', mode, x: probePoint.x, z: probePoint.z });
      }
    }
  }

  tabs.forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.simTab as SimMode));
  });

  playBtn.addEventListener('click', () => {
    running = !running;
    playBtn.textContent = running ? 'Pausa' : 'Inicia';
    if (running) {
      accum = 0;
      postStep();
    }
  });

  resetBtn.addEventListener('click', () => {
    running = false;
    playBtn.textContent = 'Inicia';
    if (mode === 'surge') {
      surgeLevel = 0;
      surgeSlider.value = '0';
      surgeVal.textContent = '+0.0 m';
    }
    if (mode === 'rain') flowSources = [];
    sendToWorker({ type: 'reset', mode, probe: probeCoords() });
  });

  igniteBtn.addEventListener('click', () => {
    running = true;
    playBtn.textContent = 'Pausa';
    sendToWorker({ type: 'ignite', x: -180, z: -1050, probe: probeCoords() });
  });

  rainSlider.addEventListener('input', () => {
    rainIntensity = Number(rainSlider.value);
    rainVal.textContent = `${rainIntensity} mm/h`;
  });

  sewerSelect.addEventListener('change', () => {
    sewerCapacity = Number(sewerSelect.value);
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-rain-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [mm, sew] = btn.dataset.rainPreset!.split(',').map(Number);
      rainIntensity = mm;
      sewerCapacity = sew;
      rainSlider.value = String(mm);
      rainVal.textContent = `${mm} mm/h`;
      sewerSelect.value = String(sew);
      flowSources = [];
      running = false;
      playBtn.textContent = 'Inicia';
      sendToWorker({ type: 'reset', mode: 'rain', probe: probeCoords() });
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-surge-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      surgeLevel = Number(btn.dataset.surgePreset);
      surgeSlider.value = String(surgeLevel);
      surgeVal.textContent = `+${surgeLevel.toFixed(1)} m`;
      sendToWorker({ type: 'surge', levelM: surgeLevel, probe: probeCoords() });
    });
  });

  windSlider.addEventListener('input', () => {
    windKmh = Number(windSlider.value);
    windVal.textContent = `${windKmh} km/h`;
  });

  windDirSelect.addEventListener('change', () => {
    windDeg = Number(windDirSelect.value);
  });

  surgeSlider.addEventListener('input', () => {
    surgeLevel = Number(surgeSlider.value);
    surgeVal.textContent = `+${surgeLevel.toFixed(1)} m`;
    sendToWorker({ type: 'surge', levelM: surgeLevel, probe: probeCoords() });
  });

  officialToggle.addEventListener('change', () => {
    showOfficialRef = officialToggle.checked;
    if (officialRefMesh) officialRefMesh.visible = open && showOfficialRef;
  });

  return {
    isOpen: () => open,
    setOpen,
    update(dt: number) {
      updateFlowStreaks(dt);
      if (!open || !running || !meta) return;
      if (mode === 'surge') return;
      accum += dt;
      // Calm, readable pace: 2 simulated minutes/sec for rain (1h storm in ~30s), ~4.5 ticks/sec for fire
      const stepInterval = mode === 'rain' ? 0.5 : 0.22;
      if (accum < stepInterval) return;
      if (workerBusy) return;
      accum = 0;
      postStep();
    },
    handleGroundClick(worldX: number, worldZ: number): boolean {
      if (!open || mode !== 'fire' || !meta) return false;
      running = true;
      playBtn.textContent = 'Pausa';
      sendToWorker({ type: 'ignite', x: worldX, z: worldZ, probe: probeCoords() });
      return true;
    },
    inspectAt(worldX: number, worldZ: number, placeLabel: string) {
      probePoint = { x: worldX, z: worldZ, label: placeLabel };
      const gy = terrain.heightAt(worldX, worldZ);
      probePin.position.set(worldX, gy, worldZ);
      probePin.visible = open;
      if (open && meta) {
        sendToWorker({ type: 'inspect', mode, x: worldX, z: worldZ });
      }
    },
  };
}
