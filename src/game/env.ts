import * as THREE from "three";

/* ------------------------------------------------------------------ */
/* PMREM procedural environment map (city night rain reflections)      */
/* ------------------------------------------------------------------ */

let _envTex: THREE.Texture | null = null;

/**
 * PBR 재질이 실제로 반사할 절차적 환경맵(PMREM).
 * 어두운 청록 하늘 + 따뜻한 지평선 + 네온 간판(시안·핑크·앰버·화이트) 패널로 구성해
 * 차체 클리어코트·크롬·유리·젖은 노면에 도시 불빛 하이라이트가 맺히게 한다.
 */
export function getEnvMap(gl: THREE.WebGLRenderer): THREE.Texture {
  if (_envTex) return _envTex;
  const pmrem = new THREE.PMREMGenerator(gl);
  pmrem.compileCubemapShader();
  const envScene = new THREE.Scene();

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `varying vec3 vPos; void main(){ vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        varying vec3 vPos;
        void main(){
          vec3 d = normalize(vPos);
          vec3 col = mix(vec3(0.035, 0.045, 0.085), vec3(0.13, 0.19, 0.34), smoothstep(-0.15, 0.7, d.y));
          col += vec3(0.85, 0.42, 0.18) * smoothstep(0.32, 0.0, abs(d.y - 0.04)) * 0.55;
          col += vec3(0.25, 0.55, 0.9) * smoothstep(0.0, -0.6, d.y) * 0.25;
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  envScene.add(dome);

  const panel = (x: number, y: number, z: number, w: number, h: number, rgb: [number, number, number]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2]), side: THREE.DoubleSide, toneMapped: false }),
    );
    m.position.set(x, y, z);
    m.lookAt(0, 2, 0);
    envScene.add(m);
  };
  // overhead cool sky softbox
  const top = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 9),
    new THREE.MeshBasicMaterial({ color: new THREE.Color().setRGB(0.75, 0.95, 1.5), side: THREE.DoubleSide }),
  );
  top.position.set(0, 11, 0);
  top.rotation.x = Math.PI / 2;
  envScene.add(top);
  // neon signs around the horizon (HDR values → strong specular glints)
  panel(-8, 3.2, 5, 5.5, 1.4, [0.25, 1.9, 2.4]);
  panel(8, 4.0, 4, 5, 1.8, [2.4, 0.45, 1.5]);
  panel(2, 2.4, -9, 6, 1.6, [2.6, 1.5, 0.45]);
  panel(-5, 2.0, -8, 4, 2.4, [2.4, 2.2, 1.8]);
  panel(9, 1.6, -5, 3.5, 1.0, [2.2, 0.5, 0.35]);
  panel(-10, 1.4, -2, 4, 1.1, [1.6, 1.1, 0.45]);
  panel(0, 1.2, 10, 6, 0.9, [1.2, 1.6, 2.2]);
  // warm street-lamp pools low around
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.4;
    panel(Math.cos(a) * 11, 0.8, Math.sin(a) * 11, 1.2, 0.6, [3.0, 2.0, 1.0]);
  }

  const rt = pmrem.fromScene(envScene, 0.045, 0.1, 120);
  _envTex = rt.texture;
  pmrem.dispose();
  envScene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      (mesh.material as THREE.Material).dispose();
    }
  });
  return _envTex;
}

/* ------------------------------------------------------------------ */
/* Tileable procedural noise helpers                                   */
/* ------------------------------------------------------------------ */

function hash2(ix: number, iy: number, seed: number) {
  const x = Math.sin(ix * 127.1 + iy * 311.7 + seed * 74.7) * 43758.5453;
  return x - Math.floor(x);
}

function tileValueNoise(x: number, y: number, period: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const wrap = (n: number) => ((n % period) + period) % period;
  const a = hash2(wrap(xi), wrap(yi), seed);
  const b = hash2(wrap(xi + 1), wrap(yi), seed);
  const c = hash2(wrap(xi), wrap(yi + 1), seed);
  const d = hash2(wrap(xi + 1), wrap(yi + 1), seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

/** Tileable fBm in [0,1]; u,v in [0,1). */
function tileFbm(u: number, v: number, basePeriod: number, octaves: number, seed: number) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    sum += tileValueNoise(u * period, v * period, period, seed + o * 13.7) * amp;
    norm += amp;
    amp *= 0.5;
    period *= 2;
  }
  return sum / norm;
}

function canvasTexture(canvas: HTMLCanvasElement, srgb: boolean, wrap = true) {
  const tex = new THREE.CanvasTexture(canvas);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Wet asphalt maps (puddle mask / ripple / normal / albedo)           */
/* ------------------------------------------------------------------ */

let _wetMap: THREE.DataTexture | null = null;

/**
 * R = 웅덩이(puddle) 마스크(넓은 물 고임), G = 잔물결/노면 요철(반사 UV 흔들림), B = 미세 결.
 * DataTexture(RGBA, 512²) — 타일링 가능한 값 노이즈로 절차 생성.
 */
export function wetMapTexture(): THREE.DataTexture {
  if (_wetMap) return _wetMap;
  const S = 256;
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const puddleNoise = tileFbm(u, v, 3, 3, 11.3);
      // 넓은 웅덩이: 임계값으로 부드럽게 끊어 물 고임 덩어리 생성
      const puddle = THREE.MathUtils.smoothstep(puddleNoise, 0.46, 0.68);
      const ripple = tileFbm(u, v, 8, 3, 41.7);
      const grain = tileFbm(u, v, 32, 2, 77.1);
      const i = (y * S + x) * 4;
      data[i] = Math.round(puddle * 255);
      data[i + 1] = Math.round(ripple * 255);
      data[i + 2] = Math.round(grain * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _wetMap = tex;
  return tex;
}

let _asphaltNormal: THREE.DataTexture | null = null;

/** 젖은 아스팔트 법선 맵 — 미세 골재 요철(물결 반사가 노면을 타고 흔들리게). */
export function asphaltNormalTexture(): THREE.DataTexture {
  if (_asphaltNormal) return _asphaltNormal;
  const S = 256;
  const height = new Float32Array(S * S);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const v = y / S;
      const h = tileFbm(u, v, 24, 3, 5.7) * 0.7 + tileFbm(u, v, 6, 2, 19.4) * 0.3;
      height[y * S + x] = h;
    }
  }
  const data = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => height[((y + S) % S) * S + ((x + S) % S)]!;
  const strength = 2.6;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const dx = (at(x - 1, y) - at(x + 1, y)) * strength;
      const dy = (at(x, y - 1) - at(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * S + x) * 4;
      data[i] = Math.round(((dx / len) * 0.5 + 0.5) * 255);
      data[i + 1] = Math.round(((dy / len) * 0.5 + 0.5) * 255);
      data[i + 2] = Math.round(((1 / len) * 0.5 + 0.5) * 255);
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  _asphaltNormal = tex;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Road albedo (wet asphalt + lane paint)                              */
/* ------------------------------------------------------------------ */

export const ROAD_TILE = 12; // metres per vertical tile

let _roadAlbedo: THREE.CanvasTexture | null = null;
let _roadAlbedoReal: THREE.CanvasTexture | null = null;

/**
 * 젖은 도시 아스팔트 알베도 — 차선·노란 경계선·빗물 자국이 함께 그려진 타일 텍스처.
 * baseAsphalt(실사 CC0 아스팔트 사진)를 넘기면 그 위에 젖은 노면 틴트와 차선 페인트를 얹는다.
 */
function drawRoadAlbedo(roadHalf: number, baseAsphalt?: CanvasImageSource | null): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    if (baseAsphalt) {
      /* 실사 아스팔트를 월드 정사각 타일(ROAD_TILE m)로 이어 붙인다 */
      const tilesX = Math.max(1, (roadHalf * 2) / ROAD_TILE);
      const tileW = w / tilesX;
      for (let t = 0; t <= Math.ceil(tilesX); t++) {
        g.drawImage(baseAsphalt, t * tileW, 0, tileW + 0.5, h);
      }
      /* 젖은 노면: 어둡고 차가운 청회색으로 살짝 가라앉힌다 */
      g.fillStyle = "rgba(6, 10, 18, 0.55)";
      g.fillRect(0, 0, w, h);
      const sheen = g.createLinearGradient(0, 0, w, 0);
      sheen.addColorStop(0, "rgba(160,185,225,0.10)");
      sheen.addColorStop(0.5, "rgba(20,28,44,0.0)");
      sheen.addColorStop(1, "rgba(160,185,225,0.10)");
      g.fillStyle = sheen;
      g.fillRect(0, 0, w, h);
    } else {
      /* wet dark asphalt base */
      const base = g.createLinearGradient(0, 0, w, 0);
      base.addColorStop(0, "#20242e");
      base.addColorStop(0.5, "#262b37");
      base.addColorStop(0.3, "#232833");
      base.addColorStop(1, "#20242e");
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);

      /* broad wet sheen streaks (subtle lighter/darker bands) */
      for (let i = 0; i < 22; i++) {
        const x0 = Math.random() * w;
        const bw = 14 + Math.random() * 60;
        const grad = g.createLinearGradient(x0 - bw, 0, x0 + bw, 0);
        const dark = Math.random() < 0.55;
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(0.5, dark ? "rgba(6,8,14,0.35)" : "rgba(150,170,200,0.10)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fillRect(x0 - bw, 0, bw * 2, h);
      }
      /* aggregate speckle */
      for (let i = 0; i < 2400; i++) {
        const shade = 70 + Math.floor(Math.random() * 80);
        g.fillStyle = `rgba(${shade},${shade + 6},${shade + 16},${0.06 + Math.random() * 0.12})`;
        const x = Math.random() * w;
        const y = Math.random() * h;
        const s = 0.8 + Math.random() * 2.0;
        g.fillRect(x, y, s, s);
      }
    }
    /* oil / rain water darker patches */
    for (let i = 0; i < 40; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const r = 10 + Math.random() * 42;
      const rad = g.createRadialGradient(x, y, 1, x, y, r);
      rad.addColorStop(0, "rgba(4,6,12,0.30)");
      rad.addColorStop(1, "rgba(4,6,12,0)");
      g.fillStyle = rad;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    const half = roadHalf;
    const toU = (x: number) => ((x + half) / (2 * half)) * w;
    /* tire tracks along lane centers */
    for (let lane = -2; lane <= 2; lane++) {
      for (const off of [-0.55, 0.55]) {
        const u = toU(lane * 2.45 + off);
        const grad = g.createLinearGradient(u - 16, 0, u + 16, 0);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(0.5, "rgba(6,8,12,0.42)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fillRect(u - 16, 0, 32, h);
      }
    }
    /* lane dashes — flat painted, crisp, high-visibility for kids */
    const dashH = h * 0.24;
    const dashGap = h * 0.26;
    for (const bx of [-1.5 * 2.45, -0.5 * 2.45, 0.5 * 2.45, 1.5 * 2.45]) {
      const u = Math.round(toU(bx));
      g.fillStyle = "rgba(238,244,252,0.82)";
      for (let y = 0; y < h; y += dashH + dashGap) {
        g.fillRect(u - 2.5, y, 5, dashH);
        g.fillRect(u - 1, y - 1, 2, dashH + 2);
      }
    }
    /* yellow edge lines */
    g.fillStyle = "rgba(255,214,64,0.92)";
    for (const bx of [-2.5 * 2.45, 2.5 * 2.45]) {
      const u = Math.round(toU(bx));
      g.fillRect(u - 3.5, 0, 7, h);
    }
    /* shoulders */
    g.fillStyle = "#0c0e14";
    g.fillRect(0, 0, 6, h);
    g.fillRect(w - 6, 0, 6, h);
  }
  const tex = canvasTexture(c, true);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  return tex;
}

export function roadAlbedoTexture(roadHalf: number): THREE.CanvasTexture {
  if (_roadAlbedo) return _roadAlbedo;
  _roadAlbedo = drawRoadAlbedo(roadHalf);
  return _roadAlbedo;
}

/** 실사 CC0 아스팔트 사진 위에 차선을 합성한 젖은 노면 알베도. */
export function roadAlbedoTextureReal(roadHalf: number, asphaltImage: CanvasImageSource): THREE.CanvasTexture {
  if (_roadAlbedoReal) return _roadAlbedoReal;
  _roadAlbedoReal = drawRoadAlbedo(roadHalf, asphaltImage);
  return _roadAlbedoReal;
}

/* ------------------------------------------------------------------ */
/* Sidewalk / concrete                                                 */
/* ------------------------------------------------------------------ */

let _concrete: THREE.CanvasTexture | null = null;
export function concreteTexture(): THREE.CanvasTexture {
  if (_concrete) return _concrete;
  const S = 256;
  const c = document.createElement("canvas");
  c.width = S;
  c.height = S;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#4b5160";
    g.fillRect(0, 0, S, S);
    for (let i = 0; i < 1400; i++) {
      const shade = 60 + Math.floor(Math.random() * 60);
      g.fillStyle = `rgba(${shade},${shade + 6},${shade + 14},${0.05 + Math.random() * 0.1})`;
      g.fillRect(Math.random() * S, Math.random() * S, 1 + Math.random() * 2, 1 + Math.random() * 2);
    }
    /* paver grid */
    g.strokeStyle = "rgba(10,12,18,0.38)";
    g.lineWidth = 2;
    for (let i = 0; i <= S; i += 64) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, S);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(S, i);
      g.stroke();
    }
    /* wet sheen */
    for (let i = 0; i < 18; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const r = 16 + Math.random() * 40;
      const rad = g.createRadialGradient(x, y, 1, x, y, r);
      rad.addColorStop(0, "rgba(140,170,220,0.13)");
      rad.addColorStop(1, "rgba(140,170,220,0)");
      g.fillStyle = rad;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  }
  _concrete = canvasTexture(c, true);
  return _concrete;
}

/* ------------------------------------------------------------------ */
/* Neon sign textures (procedural canvas lettering)                    */
/* ------------------------------------------------------------------ */

export type SignSpec = { text: string; fg: string; bg: string; glow: string };

export const SIGN_SPECS: SignSpec[] = [
  { text: "치킨", fg: "#fff3c4", bg: "#b3161b", glow: "#ffb347" },
  { text: "카페", fg: "#e8fbff", bg: "#0b4a63", glow: "#38e6ff" },
  { text: "편의점", fg: "#ffffff", bg: "#1a7a3a", glow: "#5cff9a" },
  { text: "노래방", fg: "#ffe6fb", bg: "#5e1466", glow: "#ff5ad8" },
  { text: "PC방", fg: "#e9f1ff", bg: "#16256e", glow: "#4f8dff" },
  { text: "약국", fg: "#ffffff", bg: "#0a6b46", glow: "#4affc4" },
  { text: "피자", fg: "#fff4d6", bg: "#b84a0c", glow: "#ffb02e" },
  { text: "서준모터스", fg: "#fff8cc", bg: "#2a2a34", glow: "#ffd23a" },
  { text: "세차", fg: "#e6fdff", bg: "#0b5a72", glow: "#46dcff" },
  { text: "분식", fg: "#fff0d0", bg: "#a52a1c", glow: "#ff8a3c" },
  { text: "빨래방", fg: "#eef4ff", bg: "#2c4a8a", glow: "#7fb4ff" },
  { text: "24시", fg: "#fffbe6", bg: "#1a1c24", glow: "#ffe066" },
];

const _signTexCache = new Map<number, THREE.CanvasTexture>();

export function signTexture(index: number): THREE.CanvasTexture {
  const i = ((index % SIGN_SPECS.length) + SIGN_SPECS.length) % SIGN_SPECS.length;
  let tex = _signTexCache.get(i);
  if (tex) return tex;
  const spec = SIGN_SPECS[i]!;
  const w = 256;
  const h = 96;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = spec.bg;
    g.fillRect(0, 0, w, h);
    /* glowing tube border */
    g.shadowColor = spec.glow;
    g.shadowBlur = 14;
    g.strokeStyle = spec.glow;
    g.lineWidth = 5;
    g.strokeRect(7, 7, w - 14, h - 14);
    g.shadowBlur = 10;
    g.fillStyle = spec.fg;
    g.font = `900 ${spec.text.length > 3 ? 44 : 58}px 'Black Han Sans', 'IBM Plex Sans KR', Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText(spec.text, w / 2, h / 2 + 3);
    g.shadowBlur = 0;
  }
  tex = canvasTexture(c, true, false);
  _signTexCache.set(i, tex);
  return tex;
}

let _billboardTex: THREE.CanvasTexture | null = null;
/** 큰 전광판(타워 상단) — 도시 네온 광고. */
export function billboardTexture(): THREE.CanvasTexture {
  if (_billboardTex) return _billboardTex;
  const w = 256;
  const h = 128;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    const grad = g.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, "#1a0a4a");
    grad.addColorStop(0.5, "#5a0f7a");
    grad.addColorStop(1, "#0b2a6a");
    g.fillStyle = grad;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = "#33e6ff";
    g.lineWidth = 6;
    g.shadowColor = "#33e6ff";
    g.shadowBlur = 12;
    g.strokeRect(5, 5, w - 10, h - 10);
    g.fillStyle = "#fff3a8";
    g.font = `900 46px 'Black Han Sans', 'IBM Plex Sans KR', Arial, sans-serif`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("박서준 차차차", w / 2, h / 2 - 8);
    g.fillStyle = "#7fe9ff";
    g.font = `700 22px 'IBM Plex Sans KR', Arial, sans-serif`;
    g.fillText("RAINY CITY RACE", w / 2, h / 2 + 34);
    g.shadowBlur = 0;
  }
  _billboardTex = canvasTexture(c, true, false);
  return _billboardTex;
}
