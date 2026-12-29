import * as THREE from 'three';
import type { AtmosphereState } from './atmosphere';

export interface SkyAndSea {
  skyMesh: THREE.Mesh;
  seaMesh: THREE.Mesh;
  applyAtmosphere: (atmo: AtmosphereState, renderer: THREE.WebGLRenderer, scene: THREE.Scene) => void;
  update: (elapsed: number) => void;
}

const SKY_VERTEX = `
  varying vec3 vWorldDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldDir = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

// Volumetric painterly cumulus clouds + Mie sun scattering + stars at blue hour
const SKY_FRAGMENT = `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  uniform float uNight;
  uniform float uCloudCover;
  varying vec3 vWorldDir;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
      u.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.52;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p = rot * p * 2.03 + vec2(13.1, 7.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    float h = clamp(dir.y, 0.0, 1.0);
    vec3 sunDir = normalize(uSunDir);

    // Rich atmospheric gradient
    vec3 sky = mix(uHorizon, uTop, pow(h, 0.52));

    // Warm horizon haze band + sun glow
    float sunDot = max(dot(dir, sunDir), 0.0);
    float horizonBand = exp(-h * 8.5);
    sky += uSunColor * horizonBand * 0.18 * (1.0 - uNight * 0.8);
    sky += uSunColor * (pow(sunDot, 16.0) * 0.32 + pow(sunDot, 220.0) * 1.45) * (1.0 - uNight * 0.9);

    // Painterly cumulus cloud deck projected onto sky plane
    if (dir.y > 0.015) {
      vec2 uv = dir.xz / (dir.y + 0.16) * 0.95 + vec2(uTime * 0.004, uTime * 0.0015);
      float c1 = fbm(uv * 1.35);
      float c2 = fbm(uv * 2.8 - vec2(uTime * 0.002, 0.0));
      float density = smoothstep(0.46 - uCloudCover * 0.12, 0.78, c1 * 0.72 + c2 * 0.28);

      // Cloud self-shadowing: sample slightly toward sun
      vec2 sunStep = sunDir.xz / (dir.y + 0.35) * 0.12;
      float cSun = fbm((uv + sunStep) * 1.35);
      float lit = clamp(0.55 + (c1 - cSun) * 2.4 + pow(sunDot, 4.0) * 0.55, 0.12, 1.25);

      vec3 cloudShadow = mix(uTop * 0.75 + vec3(0.14), uHorizon * 0.65, 0.55);
      vec3 cloudBright = mix(vec3(0.96, 0.95, 0.92), uSunColor * 1.18, 0.55);
      vec3 cloudCol = mix(cloudShadow, cloudBright, lit) * (1.0 - uNight * 0.72);

      // Fade clouds gently into distant horizon mist
      float horizonFade = smoothstep(0.015, 0.22, dir.y);
      sky = mix(sky, cloudCol, density * horizonFade * 0.86);
    }

    // Subtle stars at blue hour
    if (uNight > 0.45 && dir.y > 0.15) {
      vec2 starCell = floor(dir.xz / (dir.y + 0.2) * 180.0);
      float st = hash(starCell);
      if (st > 0.994) {
        sky += vec3(0.85, 0.9, 1.0) * smoothstep(0.45, 0.95, uNight) * (st - 0.994) * 140.0;
      }
    }

    gl_FragColor = vec4(sky, 1.0);
  }
`;

const SEA_VERTEX = `
  varying vec3 vWorldPos;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SEA_FRAGMENT = `
  uniform vec3 uSeaDeep;
  uniform vec3 uSkyHorizon;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uTime;
  varying vec3 vWorldPos;

  float wave(vec2 p, float t) {
    float w = sin(p.x * 0.08 + t * 1.1) * 0.5;
    w += sin(p.y * 0.11 - t * 0.9 + p.x * 0.04) * 0.35;
    w += sin((p.x + p.y) * 0.21 + t * 1.6) * 0.15;
    return w;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float e = 0.6;
    float h0 = wave(p, uTime);
    float hx = wave(p + vec2(e, 0.0), uTime);
    float hz = wave(p + vec2(0.0, e), uTime);
    vec3 normal = normalize(vec3((h0 - hx) * 0.08, 1.0, (h0 - hz) * 0.08));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.6);

    vec3 reflDir = reflect(-viewDir, normal);
    float spec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 110.0);

    vec3 col = mix(uSeaDeep, uSkyHorizon * 0.92, clamp(fresnel * 0.85 + 0.08, 0.0, 0.92));
    col += uSunColor * spec * 1.25;

    // Distance haze into horizon
    float dist = length(cameraPosition.xz - vWorldPos.xz);
    float fogF = 1.0 - exp(-dist * 0.00028);
    col = mix(col, uSkyHorizon, clamp(fogF, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSkyAndSea(): SkyAndSea {
  const skyUniforms = {
    uTop: { value: new THREE.Color(0x2d4e7d) },
    uHorizon: { value: new THREE.Color(0xe6ad75) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffb86c) },
    uTime: { value: 0 },
    uNight: { value: 0 },
    uCloudCover: { value: 0.35 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(7500, 40, 24), skyMat);

  // Offscreen mini sky scene for PMREM IBL reflections
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 24, 16), skyMat);
  envScene.add(envSky);

  const seaUniforms = {
    uSeaDeep: { value: new THREE.Color(0x0c3c4c) },
    uSkyHorizon: { value: new THREE.Color(0xe6ad75) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffb86c) },
    uTime: { value: 0 },
  };

  const seaMat = new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: SEA_VERTEX,
    fragmentShader: SEA_FRAGMENT,
  });
  const seaGeo = new THREE.PlaneGeometry(16000, 16000);
  seaGeo.rotateX(-Math.PI / 2);
  const seaMesh = new THREE.Mesh(seaGeo, seaMat);
  seaMesh.position.y = -0.35;

  let pmrem: THREE.PMREMGenerator | null = null;
  let envRT: THREE.WebGLRenderTarget | null = null;
  let lastEnvKey = '';

  function applyAtmosphere(
    atmo: AtmosphereState,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
  ) {
    const [sx, sy, sz] = atmo.sunDirection;
    skyUniforms.uTop.value.setRGB(...atmo.skyTop);
    skyUniforms.uHorizon.value.setRGB(...atmo.skyHorizon);
    skyUniforms.uSunDir.value.set(sx, sy, sz).normalize();
    skyUniforms.uSunColor.value.setRGB(...atmo.sunColor);
    skyUniforms.uNight.value = atmo.windowGlow;
    skyUniforms.uCloudCover.value = atmo.groundRoughness < 0.5 ? 0.65 : 0.38;

    seaUniforms.uSeaDeep.value.setRGB(...atmo.seaColor);
    seaUniforms.uSkyHorizon.value.setRGB(...atmo.fogColor);
    seaUniforms.uSunDir.value.set(sx, sy, sz).normalize();
    seaUniforms.uSunColor.value.setRGB(...atmo.sunColor);

    // Re-bake IBL environment only when lighting changes meaningfully
    const envKey = `${Math.round(atmo.windowGlow * 20)}:${Math.round(sy * 15)}:${Math.round(atmo.groundRoughness * 10)}`;
    if (envKey !== lastEnvKey) {
      lastEnvKey = envKey;
      if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
      const nextRT = pmrem.fromScene(envScene, 0.04);
      scene.environment = nextRT.texture;
      envRT?.dispose();
      envRT = nextRT;
    }
  }

  function update(elapsed: number) {
    skyUniforms.uTime.value = elapsed;
    seaUniforms.uTime.value = elapsed;
  }

  return { skyMesh, seaMesh, applyAtmosphere, update };
}
