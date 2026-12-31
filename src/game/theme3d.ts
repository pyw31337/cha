import * as THREE from "three";

/* ------------------------------------------------------------------ */
/* Cached materials                                                    */
/* ------------------------------------------------------------------ */

type PaintOpts = {
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  transparent?: boolean;
  flatShading?: boolean;
  side?: THREE.Side;
  map?: THREE.Texture | null;
  emissiveMap?: THREE.Texture | null;
  /** 클리어코트(차체 도장). 지정하거나 metalness≥0.35 이면 MeshPhysicalMaterial 사용 */
  clearcoat?: number;
  clearcoatRoughness?: number;
  envMapIntensity?: number;
  ior?: number;
  specularIntensity?: number;
  depthWrite?: boolean;
};

/** v8 PBR: 생성된 물리 재질 개수 추적(검증용) */
export const materialStats = { physical: 0, standard: 0, toon: 0, total: 0 };

function isPhysical(opts: PaintOpts) {
  return opts.clearcoat !== undefined || (opts.metalness ?? 0) >= 0.35;
}

/* ------------------------------------------------------------------ */
/* Ink-cartoon cel shading: 4-step gradient ramp + inverted hull ink   */
/* ------------------------------------------------------------------ */

let _toonGrad: THREE.DataTexture | null = null;

/** 4-band high-key cel-shading ramp shared by every MeshToonMaterial (v4: bright, vivid shadow floor). */
export function toonGradient() {
  if (!_toonGrad) {
    const data = new Uint8Array([148, 202, 238, 255]);
    const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    _toonGrad = tex;
  }
  return _toonGrad;
}

const _vividTmp = new THREE.Color();
/** Push a hex colour toward the saturated, clean cartoon palette (greys/whites stay neutral). */
export function vividColor(color: string): string {
  _vividTmp.set(color);
  const hsl = { h: 0, s: 0, l: 0 };
  _vividTmp.getHSL(hsl);
  if (hsl.s > 0.06) {
    _vividTmp.setHSL(hsl.h, Math.min(1, hsl.s * 1.22 + 0.06), Math.min(0.9, hsl.l * 1.04 + 0.02));
    return `#${_vividTmp.getHexString()}`;
  }
  return color;
}

export const INK_COLOR = "#101016";

const outlineCache = new Map<number, THREE.MeshBasicMaterial>();

/**
 * Inverted-hull ink outline material. The vertex shader pushes every vertex
 * along its normal; rendered BackSide it forms a bold charcoal ink silhouette.
 */
export function inkOutlineMaterial(thickness: number) {
  const key = Math.round(thickness * 1000) / 1000;
  let mat = outlineCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color: INK_COLOR,
      side: THREE.BackSide,
      toneMapped: false,
    });
    mat.fog = true;
    const t = key;
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uInk = { value: t };
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uInk;")
        .replace(
          "#include <begin_vertex>",
          "#include <begin_vertex>\n vec3 inkN = length(normal) > 0.001 ? normalize(normal) : vec3(0.0);\n transformed += inkN * uInk;",
        );
    };
    mat.customProgramCacheKey = () => `ink-hull-${key}`;
    outlineCache.set(key, mat);
  }
  return mat;
}

const paintCache = new Map<string, THREE.MeshStandardMaterial>();

/**
 * v8 PBR: 카툰 MeshToonMaterial 대신 물리 기반 재질(MeshStandard / MeshPhysical).
 * - 차체 도장 = MeshPhysicalMaterial + clearcoat(투명 클리어 도료층)
 * - 크롬·휠·유리 = high metalness + low roughness → PMREM 환경맵을 실제로 반사
 * - 고무·아스팔트 = high roughness → 빛을 넓게 산란
 */
export function paint(color: string, opts: PaintOpts = {}) {
  const key = [
    color,
    opts.roughness ?? 0.55,
    opts.metalness ?? 0,
    opts.emissive ?? "",
    opts.emissiveIntensity ?? 0,
    opts.opacity ?? 1,
    opts.transparent ? 1 : 0,
    opts.flatShading ? 1 : 0,
    opts.side ?? THREE.FrontSide,
    opts.map ? 1 : 0,
    opts.emissiveMap ? 1 : 0,
    opts.clearcoat ?? "",
    opts.clearcoatRoughness ?? "",
    opts.envMapIntensity ?? "",
    opts.depthWrite === false ? 0 : 1,
  ].join("|");
  let mat = paintCache.get(key);
  if (!mat) {
    const roughness = opts.roughness ?? 0.55;
    const metalness = opts.metalness ?? 0;
    const physical = isPhysical(opts);
    const common = {
      color: new THREE.Color(color),
      roughness,
      metalness,
      emissive: new THREE.Color(opts.emissive ?? "#000000"),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      map: opts.map ?? null,
      emissiveMap: opts.emissiveMap ?? null,
      flatShading: opts.flatShading ?? false,
      depthWrite: opts.depthWrite ?? true,
      envMapIntensity: opts.envMapIntensity ?? (metalness > 0.5 ? 1.35 : 0.9),
    };
    if (physical) {
      mat = new THREE.MeshPhysicalMaterial({
        ...common,
        clearcoat: opts.clearcoat ?? 0.85,
        clearcoatRoughness: opts.clearcoatRoughness ?? 0.08,
        ior: opts.ior ?? 1.5,
        specularIntensity: opts.specularIntensity ?? 1,
      });
      materialStats.physical++;
    } else {
      mat = new THREE.MeshStandardMaterial(common);
      materialStats.standard++;
    }
    materialStats.total++;
    mat.userData.cacheKey = key;
    paintCache.set(key, mat);
  }
  return mat;
}

/** Fresh PBR material (not shared) for meshes that need their own maps/emissive. */
export function toonMaterial(opts: {
  color?: string;
  map?: THREE.Texture | null;
  emissive?: string;
  emissiveMap?: THREE.Texture | null;
  emissiveIntensity?: number;
  vertexColors?: boolean;
  opacity?: number;
  transparent?: boolean;
  side?: THREE.Side;
  roughness?: number;
  metalness?: number;
  normalMap?: THREE.Texture | null;
  normalScale?: THREE.Vector2;
  roughnessMap?: THREE.Texture | null;
  envMapIntensity?: number;
}) {
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(opts.color ?? "#ffffff"),
    map: opts.map ?? null,
    normalMap: opts.normalMap ?? null,
    normalScale: opts.normalScale ?? new THREE.Vector2(1, 1),
    roughnessMap: opts.roughnessMap ?? null,
    roughness: opts.roughness ?? 0.7,
    metalness: opts.metalness ?? 0.05,
    emissive: new THREE.Color(opts.emissive ?? "#000000"),
    emissiveMap: opts.emissiveMap ?? null,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    vertexColors: opts.vertexColors ?? false,
    transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
    envMapIntensity: opts.envMapIntensity ?? 0.7,
  });
  materialStats.standard++;
  materialStats.total++;
  return mat;
}

const glowCache = new Map<string, THREE.MeshBasicMaterial>();

export function glow(color: string, opacity = 1) {
  const key = `${color}|${opacity}`;
  let mat = glowCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      /* v8 Emissive: 자체 발광 소재는 HDR(>1) 값이라 Bloom 으로 은은하게 번진다 */
      color: new THREE.Color(color).multiplyScalar(1.45),
      toneMapped: false,
      transparent: opacity < 1,
      opacity,
      fog: true,
    });
    glowCache.set(key, mat);
  }
  return mat;
}

export const carGlass = paint("#102a44", { roughness: 0.06, metalness: 0.75, transparent: true, opacity: 0.9 });
export const tireMat = paint("#14161a", { roughness: 0.95, metalness: 0.0 });
export const hubMat = paint("#d5dbe2", { roughness: 0.28, metalness: 0.75 });
export const chromeMat = paint("#e4e9ef", { roughness: 0.2, metalness: 0.92 });
export const darkMat = paint("#1b1e23", { roughness: 0.82, metalness: 0.05 });

/* ------------------------------------------------------------------ */
/* Soft blob shadow texture                                            */
/* ------------------------------------------------------------------ */

function makeRadialTexture(size: number, inner: string, outer: string, stops?: [number, string][]) {
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    const g = ctx.createRadialGradient(size / 2, size / 2, size * 0.06, size / 2, size / 2, size / 2);
    if (stops) for (const [offset, color] of stops) g.addColorStop(offset, color);
    else {
      g.addColorStop(0, inner);
      g.addColorStop(1, outer);
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

let _shadowMat: THREE.MeshBasicMaterial | null = null;
export function blobShadowMat() {
  if (!_shadowMat) {
    const tex = makeRadialTexture(64, "rgba(0,0,0,0.62)", "rgba(0,0,0,0)", [
      [0, "rgba(0,0,0,0.7)"],
      [0.55, "rgba(0,0,0,0.42)"],
      [1, "rgba(0,0,0,0)"],
    ]);
    _shadowMat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.7,
      toneMapped: false,
    });
  }
  return _shadowMat;
}

let _sunTex: THREE.CanvasTexture | null = null;
export function sunGlowTexture() {
  if (!_sunTex) {
    _sunTex = makeRadialTexture(256, "#ffffff", "rgba(255,255,255,0)", [
      [0, "rgba(255,255,255,0.95)"],
      [0.16, "rgba(255,246,214,0.7)"],
      [0.4, "rgba(255,214,128,0.26)"],
      [1, "rgba(255,196,100,0)"],
    ]);
  }
  return _sunTex;
}

let _glowTex: THREE.CanvasTexture | null = null;
export function softGlowTexture() {
  if (!_glowTex) {
    _glowTex = makeRadialTexture(128, "#ffffff", "rgba(255,255,255,0)", [
      [0, "rgba(255,255,255,1)"],
      [0.35, "rgba(255,255,255,0.55)"],
      [1, "rgba(255,255,255,0)"],
    ]);
  }
  return _glowTex;
}

/* ------------------------------------------------------------------ */
/* Themes: morning coast -> sunset -> night neon                       */
/* ------------------------------------------------------------------ */

export type ThemeColors = {
  name: string;
  label: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  sun: string;
  sunGlow: string;
  fog: string;
  fogNear: number;
  fogFar: number;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  dirColor: string;
  dirIntensity: number;
  seaDeep: string;
  seaShallow: string;
  foam: string;
  cloud: string;
  cloudOpacity: number;
  night: number;
  grass: string;
  grassDark: string;
  sand: string;
  sandWet: string;
  lampGlow: string;
  windowLight: string;
  neonA: string;
  neonB: string;
  ambient: number;
};

export const THEMES: ThemeColors[] = [
  {
    name: "dusk",
    label: "비 오는 도시 황혼",
    skyTop: "#131c38",
    skyMid: "#36446f",
    skyHorizon: "#c9825c",
    sun: "#ffd9a0",
    sunGlow: "#ff9a5c",
    fog: "#434d6c",
    fogNear: 34,
    fogFar: 190,
    hemiSky: "#9db3e0",
    hemiGround: "#3a3348",
    hemiIntensity: 0.95,
    dirColor: "#ffb478",
    dirIntensity: 1.7,
    seaDeep: "#0a1730",
    seaShallow: "#2c5a8a",
    foam: "#cfe2ff",
    cloud: "#2c3752",
    cloudOpacity: 0.55,
    night: 0.72,
    grass: "#2c4a3a",
    grassDark: "#1c3028",
    sand: "#3a3f4a",
    sandWet: "#2a2e38",
    lampGlow: "#ffd9a0",
    windowLight: "#ffdca0",
    neonA: "#ff3f9e",
    neonB: "#22e6ff",
    ambient: 0.3,
  },
  {
    name: "sunset",
    label: "비 오는 노을 도시",
    skyTop: "#1d0f3a",
    skyMid: "#5b2b62",
    skyHorizon: "#ff7a4a",
    sun: "#ffb066",
    sunGlow: "#ff5a2e",
    fog: "#3f2f52",
    fogNear: 32,
    fogFar: 185,
    hemiSky: "#c08aa8",
    hemiGround: "#332636",
    hemiIntensity: 0.85,
    dirColor: "#ff9558",
    dirIntensity: 1.6,
    seaDeep: "#16144a",
    seaShallow: "#7a3a5a",
    foam: "#ffe0d0",
    cloud: "#332a4a",
    cloudOpacity: 0.55,
    night: 0.82,
    grass: "#3a4a3a",
    grassDark: "#243030",
    sand: "#3f3a48",
    sandWet: "#2e2a38",
    lampGlow: "#ffcf8a",
    windowLight: "#ffe0a0",
    neonA: "#ff5a2e",
    neonB: "#ffd21a",
    ambient: 0.26,
  },
  {
    name: "night",
    label: "비 오는 네온 도시",
    skyTop: "#04070f",
    skyMid: "#111c44",
    skyHorizon: "#4a2a86",
    sun: "#dfe8ff",
    sunGlow: "#8a9cff",
    fog: "#0d1430",
    fogNear: 28,
    fogFar: 175,
    hemiSky: "#3d58c8",
    hemiGround: "#101226",
    hemiIntensity: 0.7,
    dirColor: "#9db4ff",
    dirIntensity: 1.0,
    seaDeep: "#04104a",
    seaShallow: "#1e4ac0",
    foam: "#9fd6ff",
    cloud: "#1f2a48",
    cloudOpacity: 0.42,
    night: 1,
    grass: "#1f4a4a",
    grassDark: "#14303c",
    sand: "#333a5a",
    sandWet: "#242a48",
    lampGlow: "#ffe1a0",
    windowLight: "#ffd98a",
    neonA: "#ff2fa0",
    neonB: "#22e6ff",
    ambient: 0.32,
  },
];

export function hexToColor(hex: string) {
  return new THREE.Color(hex);
}

export const SPARK_PALETTE = [
  "#fff6cc", // 0 white-hot
  "#ff8a1a", // 1 flame orange
  "#ffe14a", // 2 gold
  "#5fd0ff", // 3 slipstream blue
  "#e6e9ee", // 4 tire smoke
  "#ff5aa8", // 5 confetti pink
  "#7dff8a", // 6 fuel green
  "#c78bff", // 7 violet
  "#16161f", // 8 ink splat
  "#ff3b1a", // 9 hot red-orange
  "#ff2fa0", // 10 neon pink
  "#39e6ff", // 11 neon cyan
];
