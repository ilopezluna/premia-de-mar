import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import {
  Camera,
  ChevronDown,
  Compass,
  Footprints,
  Home,
  Info,
  Landmark as LandmarkIcon,
  Layers,
  Link2,
  Map as MapIcon,
  MapPin,
  Maximize2,
  Navigation2,
  Play,
  Search,
  Sun,
  Video,
  Waves,
  X,
  createElement,
} from 'lucide';
import { closestPreset, computeAtmosphere, formatHour, TIME_PRESETS } from './atmosphere';
import { CameraController } from './cameraController';
import { geocodePremiaAddress, type GeocodedAddress } from './geocoder';
import { nextLang, t } from './i18n';
import { MinimapRenderer } from './minimap';
import { findNearestLocation, LANDMARKS, searchLocations } from './places';
import type { Lang, NavMode, WorldData } from './types';
import { decodeViewHash, encodeViewHash } from './urlState';
import { mountSimulations } from './simOverlay';
import { buildWorld } from './worldBuilder';

const ICONS: Record<string, Parameters<typeof createElement>[0]> = {
  sun: Sun,
  'chevron-down': ChevronDown,
  map: MapIcon,
  layers: Layers,
  camera: Camera,
  maximize: Maximize2,
  play: Play,
  link: Link2,
  'map-pin': MapPin,
  compass: Compass,
  footprints: Footprints,
  video: Video,
  'navigation-2': Navigation2,
  home: Home,
  info: Info,
  waves: Waves,
};

function mountIcons() {
  document.querySelectorAll<HTMLElement>('[data-icon]').forEach((el) => {
    const def = ICONS[el.dataset.icon ?? ''];
    if (def) el.replaceChildren(createElement(def));
  });
  document.getElementById('brand-icon')?.replaceChildren(createElement(LandmarkIcon));
  document.getElementById('search-icon')?.replaceChildren(createElement(Search));
  document.getElementById('search-clear')?.replaceChildren(createElement(X));
}

function setLoading(pct: number, msg: string) {
  const fill = document.getElementById('loading-fill');
  const detail = document.getElementById('loading-detail');
  if (fill) fill.style.width = `${pct}%`;
  if (detail) detail.textContent = msg;
}

function showToast(msg: string) {
  const el = document.getElementById('toast')!;
  el.textContent = msg;
  el.classList.remove('hidden');
  window.setTimeout(() => el.classList.add('hidden'), 2000);
}

async function init() {
  mountIcons();

  let lang: Lang = 'ca';
  let hour = 19.5;
  let afterRain = false;
  let playingDaylight = false;
  let showLabels = true;

  // Renderer & Scene
  const canvas = document.getElementById('scene-canvas') as HTMLCanvasElement;
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.8, 12000);

  // Real-time Ground-Truth Ambient Occlusion (GTAO) composer for soft Buer-style architectural contact shadows
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const gtaoPass = new GTAOPass(scene, camera, window.innerWidth, window.innerHeight);
  gtaoPass.output = GTAOPass.OUTPUT.Default;
  gtaoPass.updateGtaoMaterial({
    radius: 4.2,
    distanceExponent: 1.5,
    thickness: 2.8,
    scale: 1.1,
    samples: 12,
    distanceFallOff: 0.9,
  });
  gtaoPass.updatePdMaterial({
    lumaPhi: 8,
    depthPhi: 2,
    normalPhi: 3,
    radius: 6,
    radiusExponent: 2,
    rings: 2,
    samples: 8,
  });
  composer.addPass(gtaoPass);
  composer.addPass(new OutputPass());

  setLoading(30, t(lang, 'loading.ortho'));
  const worldRes = await fetch('./world/premia.json');
  const worldData = (await worldRes.json()) as WorldData;

  const orthoUrl = './world/ortho.jpg';
  const orthoTex = await new THREE.TextureLoader().loadAsync(orthoUrl);

  setLoading(75, t(lang, 'loading.buildings'));
  const built = await buildWorld(worldData, orthoTex, scene, renderer);

  const flyoverBar = document.getElementById('flyover-bar')!;
  const flyoverStopName = document.getElementById('flyover-stop-name')!;

  function snapToStreet(x: number, z: number): [number, number, number] {
    let bestX = x;
    let bestZ = z;
    let bestYaw = 0;
    let bestD2 = Infinity;
    for (const road of worldData.roads) {
      for (let i = 0; i < road.p.length; i++) {
        const [rx, rz] = road.p[i];
        const d2 = (rx - x) * (rx - x) + (rz - z) * (rz - z);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestX = rx;
          bestZ = rz;
          const next = road.p[Math.min(road.p.length - 1, i + 1)];
          const prev = road.p[Math.max(0, i - 1)];
          const dx = next[0] - prev[0];
          const dz = next[1] - prev[1];
          if (Math.hypot(dx, dz) > 0.1) bestYaw = Math.atan2(-dx, -dz);
        }
      }
    }
    return [bestX, bestZ, bestYaw];
  }

  const controller = new CameraController(
    camera,
    canvas,
    (stop) => {
      flyoverStopName.textContent = stop.name;
    },
    built.terrain.heightAt,
    snapToStreet,
  );

  // Restore view from URL hash or start at Església de Sant Cristòfol
  const restored = decodeViewHash(window.location.hash);
  if (restored) {
    camera.position.set(restored.x, restored.y, restored.z);
    controller.controls.target.set(restored.tx, restored.ty, restored.tz);
    hour = restored.hour;
    afterRain = restored.afterRain;
    controller.setMode(restored.mode);
  } else {
    const start = LANDMARKS[0];
    const gy = built.terrain.heightAt(start.x, start.z);
    camera.position.set(start.x + start.camOffset[0], gy + start.camOffset[1], start.z + start.camOffset[2]);
    controller.controls.target.set(start.x, gy + 8, start.z);
    controller.controls.update();
  }

  // Minimap & 2D Town Map
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas') as HTMLCanvasElement,
    document.getElementById('town-map-canvas') as HTMLCanvasElement,
    worldData.meta,
    orthoUrl,
    (x, z) => {
      document.getElementById('map-modal')!.classList.add('hidden');
      controller.flyToPoint(x, z, 160);
    },
  );

  // Floating 3D landmark labels
  const labelsLayer = document.getElementById('labels-layer')!;
  const labelEls = LANDMARKS.map((lm) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'place-label';
    el.innerHTML = `<span class="place-label-pill">${lm.name.split(' (')[0]}</span><span class="place-label-dot"></span>`;
    el.addEventListener('click', () => controller.flyToLandmark(lm));
    labelsLayer.appendChild(el);
    return { lm, el };
  });

  // Atmosphere sync
  const timeLabel = document.getElementById('time-label')!;
  const timeSlider = document.getElementById('time-slider') as HTMLInputElement;
  const timeReadout = document.getElementById('time-readout')!;
  const toggleRain = document.getElementById('toggle-rain') as HTMLInputElement;
  const presetsContainer = document.getElementById('time-presets')!;

  function renderPresets() {
    const active = closestPreset(hour).id;
    presetsContainer.innerHTML = '';
    for (const p of TIME_PRESETS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `preset-btn${p.id === active ? ' active' : ''}`;
      btn.innerHTML = `<span>${t(lang, `preset.${p.id}`)}</span><span class="preset-time">${p.labelTime}</span>`;
      btn.addEventListener('click', () => {
        playingDaylight = false;
        syncDaylightPlayLabel();
        hour = p.hour;
        syncAtmosphere();
      });
      presetsContainer.appendChild(btn);
    }
  }

  function syncAtmosphere() {
    built.applyAtmosphere(computeAtmosphere(hour, afterRain));
    timeSlider.value = String(hour);
    timeReadout.textContent = formatHour(hour);
    toggleRain.checked = afterRain;
    timeLabel.textContent = t(lang, `preset.${closestPreset(hour).id}`);
    renderPresets();
  }

  function syncDaylightPlayLabel() {
    const btn = document.getElementById('btn-daylight-play')!;
    const lbl = document.getElementById('daylight-play-label')!;
    btn.classList.toggle('active', playingDaylight);
    lbl.textContent = t(lang, playingDaylight ? 'time.stop' : 'time.play');
  }

  // Language sync
  function applyLang() {
    document.documentElement.lang = lang;
    document.getElementById('btn-lang')!.textContent = lang.toUpperCase();
    document.querySelectorAll<HTMLElement>('[data-i18n]').forEach((el) => {
      const key = el.dataset.i18n!;
      el.textContent = t(lang, key);
    });
    (document.getElementById('places-filter') as HTMLInputElement).placeholder = t(lang, 'places.filter');
    syncAtmosphere();
    syncDaylightPlayLabel();
    renderPlacesList();
    renderControlsList();
  }

  function renderControlsList() {
    const list = document.getElementById('controls-list')!;
    const keys = ['ctrl.drag', 'ctrl.pan', 'ctrl.wheel', 'ctrl.wasd', 'ctrl.dblclick', 'ctrl.keys'];
    list.innerHTML = keys.map((k) => `<li>${t(lang, k)}</li>`).join('');

    const sourcesList = document.getElementById('sources-list');
    if (sourcesList) {
      const srcKeys = ['src.buildings', 'src.terrain', 'src.streets', 'src.ortho', 'src.calibration'];
      sourcesList.innerHTML = srcKeys.map((k) => `<li>${t(lang, k)}</li>`).join('');
    }
  }

  // Mode switcher
  function setActiveMode(mode: NavMode) {
    controller.setMode(mode);
    document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.mode === mode);
    });
    flyoverBar.classList.toggle('hidden', mode !== 'flyover');
  }

  document.querySelectorAll<HTMLButtonElement>('.mode-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      if (m === 'places') {
        document.getElementById('places-modal')!.classList.remove('hidden');
        (document.getElementById('places-filter') as HTMLInputElement).focus();
        return;
      }
      if (m === 'explore' || m === 'walk' || m === 'flyover') {
        setActiveMode(m);
      }
    });
  });

  // Flyover controls
  const pauseBtn = document.getElementById('btn-flyover-pause')!;
  pauseBtn.addEventListener('click', () => {
    controller.flyoverPaused = !controller.flyoverPaused;
    pauseBtn.textContent = t(lang, controller.flyoverPaused ? 'flyover.resume' : 'flyover.pause');
  });
  document.getElementById('btn-flyover-next')!.addEventListener('click', () => {
    controller.nextFlyoverStop();
  });

  // Places modal
  const PLACE_THUMBS: Record<string, string> = {
    'sant-cristofol': './textures/landmarks/sant-cristofol.jpg',
    'marina-port': './textures/landmarks/club-nautic.jpg',
    'museu-estampacio': './textures/landmarks/fabrica-del-gas.jpg',
    ajuntament: './textures/landmarks/ajuntament.jpg',
    'can-manent': './textures/landmarks/can-manent.jpg',
    'estacio-rodalies': './textures/landmarks/estacio.jpg',
    'masia-ribas': './textures/landmarks/masia-ribas.jpg',
    biblioteca: './textures/landmarks/biblioteca.jpg',
    'pavello-municipal': './textures/landmarks/pavello.jpg',
  };
  const placesFilter = document.getElementById('places-filter') as HTMLInputElement;
  const placesList = document.getElementById('places-list')!;
  function renderPlacesList() {
    const q = placesFilter.value.toLowerCase().trim();
    placesList.innerHTML = '';
    for (const lm of LANDMARKS) {
      if (q && !lm.name.toLowerCase().includes(q) && !lm.category[lang].toLowerCase().includes(q)) continue;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'place-card';
      const thumb = PLACE_THUMBS[lm.id];
      card.innerHTML = `${thumb ? `<img class="place-thumb" src="${thumb}" alt="" loading="lazy" />` : ''}<span class="place-card-name">${lm.name}</span><span class="place-card-cat">${lm.category[lang]}</span>`;
      card.addEventListener('click', () => {
        document.getElementById('places-modal')!.classList.add('hidden');
        if (controller.mode === 'flyover') setActiveMode('explore');
        controller.flyToLandmark(lm);
      });
      placesList.appendChild(card);
    }
  }
  placesFilter.addEventListener('input', renderPlacesList);

  // Search box (local landmarks/streets/shops + live IGN CartoCiudad portal numbers)
  const searchInput = document.getElementById('search-input') as HTMLInputElement;
  const searchClear = document.getElementById('search-clear')!;
  const searchResults = document.getElementById('search-results')!;
  let geoTimer: number | null = null;
  let geoAbort: AbortController | null = null;
  let geoHit: GeocodedAddress | null = null;

  function renderSearchDropdown() {
    const q = searchInput.value;
    searchClear.classList.toggle('hidden', q.length === 0);
    const hits = searchLocations(q, worldData.streets, 8, worldData.shops);
    if (hits.length === 0 && !geoHit) {
      searchResults.classList.add('hidden');
      return;
    }
    searchResults.innerHTML = '';

    if (geoHit) {
      const portal = geoHit;
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.innerHTML = `<span>${portal.name}</span><span class="hit-kind">Portal</span>`;
      btn.addEventListener('click', () => {
        searchResults.classList.add('hidden');
        searchInput.value = portal.name;
        searchInput.blur();
        if (controller.mode === 'flyover') setActiveMode('explore');
        controller.flyToPoint(portal.x, portal.z, 72);
        simulations.inspectAt(portal.x, portal.z, portal.name);
      });
      li.appendChild(btn);
      searchResults.appendChild(li);
    }

    for (const hit of hits) {
      const li = document.createElement('li');
      const btn = document.createElement('button');
      btn.type = 'button';
      const kindLabel = hit.landmark
        ? hit.landmark.category[lang]
        : hit.kind === 'shop'
          ? 'Comerç'
          : t(lang, 'kind.street');
      btn.innerHTML = `<span>${hit.name}</span><span class="hit-kind">${kindLabel}</span>`;
      btn.addEventListener('click', () => {
        searchResults.classList.add('hidden');
        searchInput.blur();
        if (controller.mode === 'flyover') setActiveMode('explore');
        if (hit.landmark) controller.flyToLandmark(hit.landmark);
        else controller.flyToPoint(hit.x, hit.z, hit.kind === 'shop' ? 65 : 130);
        simulations.inspectAt(hit.x, hit.z, hit.name);
      });
      li.appendChild(btn);
      searchResults.appendChild(li);
    }
    searchResults.classList.remove('hidden');
  }

  function updateSearch() {
    geoHit = null;
    renderSearchDropdown();
    if (geoTimer !== null) window.clearTimeout(geoTimer);
    geoAbort?.abort();

    const q = searchInput.value.trim();
    if (q.length >= 3 && /\d/.test(q)) {
      geoTimer = window.setTimeout(async () => {
        geoAbort = new AbortController();
        const found = await geocodePremiaAddress(q, worldData.meta, geoAbort.signal);
        if (searchInput.value.trim() === q && found) {
          geoHit = found;
          renderSearchDropdown();
        }
      }, 320);
    }
  }
  searchInput.addEventListener('input', updateSearch);
  searchClear.addEventListener('click', () => {
    searchInput.value = '';
    updateSearch();
  });

  // Popovers & utility buttons
  const timePanel = document.getElementById('time-panel')!;
  const layersPanel = document.getElementById('layers-panel')!;
  const btnTime = document.getElementById('btn-time')!;
  const btnLayers = document.getElementById('btn-layers')!;

  function closePopovers() {
    timePanel.classList.add('hidden');
    layersPanel.classList.add('hidden');
    btnTime.classList.remove('active');
    btnLayers.classList.remove('active');
  }

  btnTime.addEventListener('click', () => {
    const wasHidden = timePanel.classList.contains('hidden');
    closePopovers();
    if (wasHidden) {
      timePanel.classList.remove('hidden');
      btnTime.classList.add('active');
    }
  });

  btnLayers.addEventListener('click', () => {
    const wasHidden = layersPanel.classList.contains('hidden');
    closePopovers();
    if (wasHidden) {
      layersPanel.classList.remove('hidden');
      btnLayers.classList.add('active');
    }
  });

  timeSlider.addEventListener('input', () => {
    playingDaylight = false;
    syncDaylightPlayLabel();
    hour = parseFloat(timeSlider.value);
    syncAtmosphere();
  });

  toggleRain.addEventListener('change', () => {
    afterRain = toggleRain.checked;
    syncAtmosphere();
  });

  document.getElementById('btn-daylight-play')!.addEventListener('click', () => {
    playingDaylight = !playingDaylight;
    syncDaylightPlayLabel();
  });

  (document.getElementById('toggle-labels') as HTMLInputElement).addEventListener('change', (e) => {
    showLabels = (e.target as HTMLInputElement).checked;
    labelsLayer.classList.toggle('hidden', !showLabels);
  });

  (document.getElementById('toggle-minimap') as HTMLInputElement).addEventListener('change', (e) => {
    document.getElementById('minimap-wrap')!.classList.toggle('hidden', !(e.target as HTMLInputElement).checked);
  });

  (document.getElementById('toggle-trees') as HTMLInputElement).addEventListener('change', (e) => {
    built.treesGroup.visible = (e.target as HTMLInputElement).checked;
  });

  document.getElementById('btn-copy-link')!.addEventListener('click', async () => {
    const hash = encodeViewHash({
      x: camera.position.x,
      y: camera.position.y,
      z: camera.position.z,
      tx: controller.controls.target.x,
      ty: controller.controls.target.y,
      tz: controller.controls.target.z,
      mode: controller.mode,
      hour,
      afterRain,
    });
    window.history.replaceState(null, '', hash);
    try {
      await navigator.clipboard.writeText(window.location.href);
    } catch {
      // Clipboard may be blocked in non-HTTPS contexts; hash is still updated in URL bar
    }
    showToast(t(lang, 'layers.copied'));
  });

  document.getElementById('btn-lang')!.addEventListener('click', () => {
    lang = nextLang(lang);
    applyLang();
  });

  function openMapModal() {
    closePopovers();
    document.getElementById('map-modal')!.classList.remove('hidden');
  }
  document.getElementById('btn-map')!.addEventListener('click', openMapModal);
  document.getElementById('minimap-btn')!.addEventListener('click', openMapModal);

  function openCredits() {
    closePopovers();
    document.getElementById('credits-modal')!.classList.remove('hidden');
  }
  document.getElementById('btn-credits')!.addEventListener('click', openCredits);
  document.getElementById('btn-help')!.addEventListener('click', openCredits);
  document.getElementById('sim-sources-btn')?.addEventListener('click', openCredits);

  document.getElementById('btn-photo')!.addEventListener('click', () => {
    composer.render();
    const link = document.createElement('a');
    link.download = `premia-de-mar-3d-${formatHour(hour).replace(':', '')}.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
    showToast(t(lang, 'toast.photo'));
  });

  document.getElementById('btn-fullscreen')!.addEventListener('click', () => {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
    else document.exitFullscreen?.();
  });

  document.getElementById('btn-north')!.addEventListener('click', () => controller.faceNorth());
  document.getElementById('btn-zoom-in')!.addEventListener('click', () => controller.zoom(0.75));
  document.getElementById('btn-zoom-out')!.addEventListener('click', () => controller.zoom(1.33));
  document.getElementById('btn-home')!.addEventListener('click', () => {
    if (controller.mode === 'flyover') setActiveMode('explore');
    controller.flyToLandmark(LANDMARKS[0]);
  });

  // Mount 5m PNOA-LiDAR physical simulations (lazy-loaded on first click)
  const simulations = mountSimulations(scene, built.terrain, (x, z, off) => {
    controller.flyToLandmark({
      id: 'sim-view',
      name: 'Simulació',
      category: { ca: 'Simulació', es: 'Simulación', en: 'Simulation' },
      x,
      z,
      camOffset: off,
    });
  });

  document.getElementById('btn-sim')!.addEventListener('click', () => {
    const next = !simulations.isOpen();
    document.getElementById('time-panel')?.classList.add('hidden');
    document.getElementById('layers-panel')?.classList.add('hidden');
    simulations.setOpen(next);
  });

  // Double-click ground to ignite wildfire (when active) or fly there
  const raycaster = new THREE.Raycaster();
  let pointerDownPos: { x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (e) => {
    pointerDownPos = { x: e.clientX, y: e.clientY };
  });
  canvas.addEventListener('pointerup', (e) => {
    if (!pointerDownPos || !simulations.isOpen()) return;
    if (Math.hypot(e.clientX - pointerDownPos.x, e.clientY - pointerDownPos.y) > 5) return;
    const ndc = new THREE.Vector2(
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(built.ground);
    if (hits.length > 0) {
      const p = hits[0].point;
      const place = findNearestLocation(p.x, p.z, worldData.streets);
      simulations.inspectAt(p.x, p.z, place);
    }
  });
  canvas.addEventListener('dblclick', (e) => {
    const ndc = new THREE.Vector2(
      (e.clientX / window.innerWidth) * 2 - 1,
      -(e.clientY / window.innerHeight) * 2 + 1,
    );
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObject(built.ground);
    if (hits.length > 0) {
      const p = hits[0].point;
      if (simulations.handleGroundClick(p.x, p.z)) return;
      controller.flyToPoint(p.x, p.z, 110, 0.9);
    }
  });

  // Modal close handlers
  document.querySelectorAll<HTMLElement>('.modal-close').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById(btn.dataset.close!)?.classList.add('hidden');
    });
  });
  document.querySelectorAll<HTMLElement>('.modal-backdrop').forEach((bg) => {
    bg.addEventListener('click', (e) => {
      if (e.target === bg) bg.classList.add('hidden');
    });
  });

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) {
      if (e.key === 'Escape') (e.target as HTMLElement).blur();
      return;
    }
    const k = e.key.toLowerCase();
    if (k === 'm') openMapModal();
    else if (k === 'h') controller.flyToLandmark(LANDMARKS[0]);
    else if (k === 'l') {
      playingDaylight = !playingDaylight;
      syncDaylightPlayLabel();
    } else if (k === 'p') document.getElementById('btn-photo')!.click();
    else if (k === 'f') document.getElementById('btn-fullscreen')!.click();
    else if (k === '?') openCredits();
    else if (e.key === 'Escape') {
      closePopovers();
      document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
    composer.setSize(window.innerWidth, window.innerHeight);
  });

  applyLang();
  setLoading(100, t(lang, 'loading.world'));
  const loadingScreen = document.getElementById('loading-screen')!;
  loadingScreen.classList.add('fade-out');
  window.setTimeout(() => loadingScreen.remove(), 500);

  // Main render loop
  const clock = new THREE.Clock();
  const compassNeedle = document.getElementById('compass-needle')!;
  const locationName = document.getElementById('location-name')!;
  const mapModal = document.getElementById('map-modal')!;
  const projVec = new THREE.Vector3();
  let frame = 0;

  function animate() {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, clock.getDelta());
    const elapsed = clock.elapsedTime;

    if (playingDaylight) {
      hour += dt * 0.9;
      if (hour > 22.5) hour = 6.0;
      syncAtmosphere();
    }

    controller.update(dt);
    const fx = controller.mode === 'walk' ? camera.position.x : controller.controls.target.x;
    const fy = controller.mode === 'walk' ? camera.position.y : controller.controls.target.y;
    const fz = controller.mode === 'walk' ? camera.position.z : controller.controls.target.z;
    built.update(elapsed, fx, fy, fz);
    simulations.update(dt);
    composer.render();

    const heading = controller.getHeadingRadians();
    compassNeedle.style.transform = `rotate(${-heading}rad)`;

    // Update floating 3D labels
    if (showLabels) {
      const w = window.innerWidth;
      const h = window.innerHeight;
      for (const { lm, el } of labelEls) {
        const gy = built.terrain.heightAt(lm.x, lm.z);
        projVec.set(lm.x, gy + 26, lm.z);
        const dist = camera.position.distanceTo(projVec);
        projVec.project(camera);
        const visible = projVec.z < 1 && dist < 1350 && Math.abs(projVec.x) <= 1.05 && Math.abs(projVec.y) <= 1.05;
        if (!visible) {
          el.style.opacity = '0';
          el.style.pointerEvents = 'none';
        } else {
          el.style.opacity = dist > 1050 ? '0.5' : '1';
          el.style.pointerEvents = 'auto';
          el.style.left = `${(projVec.x * 0.5 + 0.5) * w}px`;
          el.style.top = `${(-projVec.y * 0.5 + 0.5) * h}px`;
        }
      }
    }

    // Throttle minimap & location readout updates to ~15 fps
    frame++;
    if (frame % 4 === 0) {
      const focusX = controller.mode === 'walk' ? camera.position.x : controller.controls.target.x;
      const focusZ = controller.mode === 'walk' ? camera.position.z : controller.controls.target.z;
      minimap.renderMini(focusX, focusZ, heading);
      if (!mapModal.classList.contains('hidden')) {
        minimap.renderTownMap(focusX, focusZ, heading);
      }
      if (frame % 16 === 0) {
        locationName.textContent = findNearestLocation(focusX, focusZ, worldData.streets);
      }
    }
  }

  animate();
}

init().catch((err) => {
  console.error(err);
  const detail = document.getElementById('loading-detail');
  if (detail) detail.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
});
