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

// Real 360-degree photographic Poly Haven skies smoothly blended across Day -> Golden Hour -> Blue Hour
const SKY_FRAGMENT = `
  uniform sampler2D uSkyDay;
  uniform sampler2D uSkyGolden;
  uniform sampler2D uSkyBlue;
  uniform float uGoldenWeight;
  uniform float uBlueWeight;
  uniform vec3 uFogColor;
  uniform float uRainDim;
  varying vec3 vWorldDir;

  const float PI = 3.14159265359;

  vec2 dirToEquirect(vec3 d) {
    float u = atan(d.z, d.x) / (2.0 * PI) + 0.5;
    float v = asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5;
    return vec2(u, v);
  }

  void main() {
    vec3 dir = normalize(vWorldDir);
    vec2 uv = dirToEquirect(dir);

    vec3 cDay = texture2D(uSkyDay, uv).rgb;
    vec3 cGold = texture2D(uSkyGolden, uv).rgb;
    vec3 cBlue = texture2D(uSkyBlue, uv).rgb;

    vec3 col = mix(cDay, cGold, uGoldenWeight);
    col = mix(col, cBlue, uBlueWeight);

    // Subtle overcast softening when "After rain" is enabled
    float luma = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(luma * 0.92, luma * 0.95, luma), uRainDim * 0.42);

    // Seamless blend into distant atmospheric fog at the horizon
    float hBlend = smoothstep(-0.02, 0.11, dir.y);
    col = mix(uFogColor, col, hBlend);

    gl_FragColor = vec4(col, 1.0);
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
    float w = sin(p.x * 0.08 + t * 1.05) * 0.5;
    w += sin(p.y * 0.11 - t * 0.85 + p.x * 0.04) * 0.35;
    w += sin((p.x + p.y) * 0.22 + t * 1.5) * 0.15;
    return w;
  }

  void main() {
    vec2 p = vWorldPos.xz;
    float e = 0.65;
    float h0 = wave(p, uTime);
    float hx = wave(p + vec2(e, 0.0), uTime);
    float hz = wave(p + vec2(0.0, e), uTime);
    vec3 normal = normalize(vec3((h0 - hx) * 0.07, 1.0, (h0 - hz) * 0.07));

    vec3 viewDir = normalize(cameraPosition - vWorldPos);
    float fresnel = pow(1.0 - max(dot(viewDir, normal), 0.0), 3.8);

    vec3 reflDir = reflect(-viewDir, normal);
    float spec = pow(max(dot(reflDir, normalize(uSunDir)), 0.0), 140.0);

    vec3 col = mix(uSeaDeep, uSkyHorizon * 0.9, clamp(fresnel * 0.82 + 0.08, 0.0, 0.9));
    col += uSunColor * spec * 1.1;

    float dist = length(cameraPosition.xz - vWorldPos.xz);
    float fogF = 1.0 - exp(-dist * 0.00024);
    col = mix(col, uSkyHorizon, clamp(fogF, 0.0, 1.0));

    gl_FragColor = vec4(col, 1.0);
  }
`;

function loadSkyTex(url: string): Promise<THREE.Texture> {
  return new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.ClampToEdgeWrapping;
        resolve(tex);
      },
      undefined,
      () => {
        const data = new Uint8Array([120, 160, 205, 255]);
        const fallback = new THREE.DataTexture(data, 1, 1);
        fallback.needsUpdate = true;
        resolve(fallback);
      },
    );
  });
}

export async function createSkyAndSea(): Promise<SkyAndSea> {
  const [skyDay, skyGolden, skyBlue] = await Promise.all([
    loadSkyTex('./textures/skies/sky_day.jpg'),
    loadSkyTex('./textures/skies/sky_golden.jpg'),
    loadSkyTex('./textures/skies/sky_blue.jpg'),
  ]);

  const skyUniforms = {
    uSkyDay: { value: skyDay },
    uSkyGolden: { value: skyGolden },
    uSkyBlue: { value: skyBlue },
    uGoldenWeight: { value: 0.85 },
    uBlueWeight: { value: 0.0 },
    uFogColor: { value: new THREE.Color(0xdcc2a4) },
    uRainDim: { value: 0.0 },
  };

  const skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: skyUniforms,
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
  });
  const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(9500, 48, 28), skyMat);

  // Offscreen sky scene for true 360-degree photographic PMREM IBL reflections
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat);
  envScene.add(envSky);

  const seaUniforms = {
    uSeaDeep: { value: new THREE.Color(0x0d3d4e) },
    uSkyHorizon: { value: new THREE.Color(0xdcc2a4) },
    uSunDir: { value: new THREE.Vector3(0.5, 0.3, 0.5).normalize() },
    uSunColor: { value: new THREE.Color(0xffc990) },
    uTime: { value: 0 },
  };

  const seaMat = new THREE.ShaderMaterial({
    uniforms: seaUniforms,
    vertexShader: SEA_VERTEX,
    fragmentShader: SEA_FRAGMENT,
  });
  const seaGeo = new THREE.PlaneGeometry(20000, 20000);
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
    // Blend smoothly: bright day -> golden hour when sun is low -> blue hour when windowGlow rises
    const lowSun = Math.max(0, Math.min(1, 1 - (sy - 0.14) / 0.42));
    const blueW = Math.max(0, Math.min(1, (atmo.windowGlow - 0.25) / 0.72));
    const rainDim = atmo.groundRoughness < 0.5 ? 1.0 : 0.0;

    skyUniforms.uGoldenWeight.value = lowSun;
    skyUniforms.uBlueWeight.value = blueW;
    skyUniforms.uFogColor.value.setRGB(...atmo.fogColor);
    skyUniforms.uRainDim.value = rainDim;

    seaUniforms.uSeaDeep.value.setRGB(...atmo.seaColor);
    seaUniforms.uSkyHorizon.value.setRGB(...atmo.fogColor);
    seaUniforms.uSunDir.value.set(sx, sy, sz).normalize();
    seaUniforms.uSunColor.value.setRGB(...atmo.sunColor);

    const envKey = `${Math.round(lowSun * 10)}:${Math.round(blueW * 12)}:${rainDim}`;
    if (envKey !== lastEnvKey) {
      lastEnvKey = envKey;
      if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
      const nextRT = pmrem.fromScene(envScene, 0.03);
      scene.environment = nextRT.texture;
      envRT?.dispose();
      envRT = nextRT;
    }
  }

  function update(elapsed: number) {
    seaUniforms.uTime.value = elapsed;
  }

  return { skyMesh, seaMesh, applyAtmosphere, update };
}
