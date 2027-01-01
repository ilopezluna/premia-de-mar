import * as THREE from 'three';
import {
  FireSimulation,
  inspectSimulationPoint,
  RainSimulation,
  SurgeSimulation,
  type SimSurfaceType,
} from './simEngine';
import { loadSimLayers, type SimLayers } from './simLayers';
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

export function mountSimulations(
  scene: THREE.Scene,
  terrain: TerrainSampler,
  onFlyTo: (x: number, z: number, camOffset: [number, number, number]) => void,
): SimController {
  let open = false;
  let mode: SimMode = 'rain';
  let running = true;
  let loading = false;
  let layers: SimLayers | null = null;
  let rainSim: RainSimulation | null = null;
  let fireSim: FireSimulation | null = null;
  let surgeSim: SurgeSimulation | null = null;

  let rgba: Uint8Array | null = null;
  let texture: THREE.DataTexture | null = null;
  let overlayMesh: THREE.Mesh | null = null;
  let surgeWaterMesh: THREE.Mesh | null = null;
  let officialRefMesh: THREE.Mesh | null = null;
  let showOfficialRef = false;
  let probePoint: { x: number; z: number; label: string } | null = null;
  let accum = 0;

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

  async function ensureLoaded() {
    if (layers || loading) return;
    loading = true;
    statusEl.textContent = 'Carregant capes PNOA-LiDAR a 5 m…';
    try {
      layers = await loadSimLayers('./world');
      rainSim = new RainSimulation(layers);
      fireSim = new FireSimulation(layers);
      surgeSim = new SurgeSimulation(layers);

      const { cols, rows, widthM, heightM, offsetX, offsetZ } = layers.meta;
      rgba = new Uint8Array(cols * rows * 4);
      texture = new THREE.DataTexture(rgba, cols, rows, THREE.RGBAFormat);
      // flipY = true aligns row 0 (North) with PlaneGeometry v=1 (North)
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

      // True 3D rising water plane for coastal storm surge (physically submerges beaches, marina, rail & ground floors)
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

      // Official EU Floods Directive / SNCZI T500 fluvial + T100 marine reference overlay (tinted magenta for visual contrast)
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
        const m = new THREE.Mesh(geo, refMat);
        m.position.set(offsetX, 0.2, offsetZ);
        m.renderOrder = 5;
        refGroup.add(m);
      }
      officialRefMesh = refGroup as unknown as THREE.Mesh;
      officialRefMesh.visible = open && showOfficialRef;
      scene.add(officialRefMesh);

      surgeSim.setLevel(surgeLevel);
      statusEl.textContent = 'MDT 5 m + vegetació + obstacles actius';
      refreshVisual();
    } catch (err) {
      statusEl.textContent = 'Error carregant capes de simulació';
      console.error(err);
    } finally {
      loading = false;
    }
  }

  function refreshProbe() {
    if (!probePoint || !layers) return;
    const p = inspectSimulationPoint(
      layers,
      mode,
      probePoint.x,
      probePoint.z,
      rainSim,
      fireSim,
      surgeSim,
    );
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
        p.doorwayRisk === 'entry'
          ? "Risc d'entrada a baixos!"
          : p.doorwayRisk === 'sidewalk'
            ? 'Aigua a la vorera'
            : 'Sense risc directe';
      reading = `Portal/carrer: ${p.waterDepthCm} cm (${riskLabel})`;
    } else {
      reading = `Aigua: ${p.waterDepthCm} cm`;
    }
    probeEl.innerHTML = `<strong>${probePoint.label}</strong> · ${SURFACE_LABELS[p.surface]}<br/>Cota ${p.elevationM.toFixed(1)} m · Pendent ${p.slopePct}% · <strong>${reading}</strong>`;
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

  function refreshVisual() {
    if (!rgba || !texture || !rainSim || !fireSim || !surgeSim) return;
    if (mode === 'rain') {
      rainSim.writeRgba(rgba);
      const s = rainSim.getStats();
      statsEl.textContent = `t=${s.simMinutes} min · Màx: ${s.maxDepthM.toFixed(2)} m · Negat (>8cm): ${s.floodedHa.toFixed(1)} ha`;
    } else if (mode === 'fire') {
      fireSim.writeRgba(rgba);
      const s = fireSim.getStats();
      statsEl.textContent = `Crema: ${s.burningHa.toFixed(1)} ha · Total: ${s.burnedHa.toFixed(1)} ha · Edificis risc: ${s.buildingsAtRisk}`;
    } else {
      const s = surgeSim.getStats();
      if (surgeWaterMesh) surgeWaterMesh.position.y = surgeLevel;
      statsEl.textContent = `Nivell +${s.levelM.toFixed(1)} m · Costa inundada: ${s.floodedHa.toFixed(1)} ha · Cel·les edifici: ${s.affectedBuildingCells}`;
    }
    if (overlayMesh) overlayMesh.visible = open && mode !== 'surge';
    if (surgeWaterMesh) surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
    refreshProbe();
    texture.needsUpdate = true;
  }

  function setMode(next: SimMode) {
    mode = next;
    tabs.forEach((b) => b.classList.toggle('active', b.dataset.simTab === next));
    panes.forEach((p) => p.classList.toggle('hidden', p.dataset.simPane !== next));
    playBtn.classList.toggle('hidden', next === 'surge');
    refreshLegend();
    if (next === 'surge' && surgeSim) {
      surgeSim.setLevel(surgeLevel);
      onFlyTo(40, 480, [-260, 210, 420]);
    } else if (next === 'fire') {
      onFlyTo(-150, -750, [-420, 360, 560]);
    }
    refreshVisual();
  }

  function setOpen(next: boolean) {
    open = next;
    panel.classList.toggle('hidden', !open);
    btnSim.classList.toggle('active', open);
    btnSim.setAttribute('aria-expanded', String(open));
    if (overlayMesh) overlayMesh.visible = open && mode !== 'surge';
    if (surgeWaterMesh) surgeWaterMesh.visible = open && mode === 'surge' && surgeLevel > 0.05;
    if (officialRefMesh) officialRefMesh.visible = open && showOfficialRef;
    probePin.visible = open && probePoint !== null;
    if (open) {
      refreshLegend();
      void ensureLoaded();
    }
  }

  tabs.forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.simTab as SimMode));
  });

  playBtn.addEventListener('click', () => {
    running = !running;
    playBtn.textContent = running ? 'Pausa' : 'Reprodueix';
  });

  resetBtn.addEventListener('click', () => {
    if (mode === 'rain') rainSim?.reset();
    if (mode === 'fire') fireSim?.reset();
    if (mode === 'surge') {
      surgeLevel = 0;
      surgeSlider.value = '0';
      surgeVal.textContent = '+0.0 m';
      surgeSim?.setLevel(0);
    }
    refreshVisual();
  });

  igniteBtn.addEventListener('click', () => {
    if (!fireSim) return;
    // Default ignition in the real pine forest on Serralada Litoral slopes above Premià de Dalt
    fireSim.igniteAt(-180, -1050);
    running = true;
    playBtn.textContent = 'Pausa';
    refreshVisual();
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
      rainSim?.reset();
      running = true;
      playBtn.textContent = 'Pausa';
      refreshVisual();
    });
  });

  panel.querySelectorAll<HTMLButtonElement>('[data-surge-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      surgeLevel = Number(btn.dataset.surgePreset);
      surgeSlider.value = String(surgeLevel);
      surgeVal.textContent = `+${surgeLevel.toFixed(1)} m`;
      surgeSim?.setLevel(surgeLevel);
      refreshVisual();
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
    surgeSim?.setLevel(surgeLevel);
    refreshVisual();
  });

  officialToggle.addEventListener('change', () => {
    showOfficialRef = officialToggle.checked;
    if (officialRefMesh) officialRefMesh.visible = open && showOfficialRef;
  });

  return {
    isOpen: () => open,
    setOpen,
    update(dt: number) {
      if (!open || !running || !layers) return;
      if (mode === 'surge') return;
      accum += dt;
      // Calm, readable pace: 2 simulated minutes/sec for rain (1h storm in ~30s), ~4.5 ticks/sec for fire
      const stepInterval = mode === 'rain' ? 0.5 : 0.22;
      if (accum < stepInterval) return;
      accum = 0;

      if (mode === 'rain' && rainSim) {
        rainSim.step(rainIntensity, sewerCapacity);
        refreshVisual();
      } else if (mode === 'fire' && fireSim) {
        fireSim.step(windKmh, windDeg);
        refreshVisual();
      }
    },
    handleGroundClick(worldX: number, worldZ: number): boolean {
      if (!open || mode !== 'fire' || !fireSim) return false;
      const ok = fireSim.igniteAt(worldX, worldZ);
      if (ok) {
        running = true;
        playBtn.textContent = 'Pausa';
        refreshVisual();
      }
      return ok;
    },
    inspectAt(worldX: number, worldZ: number, placeLabel: string) {
      probePoint = { x: worldX, z: worldZ, label: placeLabel };
      const gy = terrain.heightAt(worldX, worldZ);
      probePin.position.set(worldX, gy, worldZ);
      probePin.visible = open;
      if (open && layers) refreshProbe();
    },
  };
}
