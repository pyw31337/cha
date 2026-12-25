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
};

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

const paintCache = new Map<string, THREE.MeshToonMaterial>();

export function paint(color: string, opts: PaintOpts = {}) {
  const key = [
    color,
    opts.emissive ?? "",
    opts.emissiveIntensity ?? 0,
    opts.opacity ?? 1,
    opts.transparent ? 1 : 0,
    opts.side ?? THREE.FrontSide,
    opts.map ? 1 : 0,
    opts.emissiveMap ? 1 : 0,
  ].join("|");
  let mat = paintCache.get(key);
  if (!mat) {
    mat = new THREE.MeshToonMaterial({
      color: vividColor(color),
      gradientMap: toonGradient(),
      emissive: new THREE.Color(opts.emissive ?? "#000000"),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
      opacity: opts.opacity ?? 1,
      side: opts.side ?? THREE.FrontSide,
      map: opts.map ?? null,
      emissiveMap: opts.emissiveMap ?? null,
    });
    mat.userData.cacheKey = key;
    paintCache.set(key, mat);
  }
  return mat;
}

/** Fresh toon material (not shared) for meshes that need their own maps/emissive. */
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
}) {
  return new THREE.MeshToonMaterial({
    color: vividColor(opts.color ?? "#ffffff"),
    gradientMap: toonGradient(),
    map: opts.map ?? null,
    emissive: new THREE.Color(opts.emissive ?? "#000000"),
    emissiveMap: opts.emissiveMap ?? null,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    vertexColors: opts.vertexColors ?? false,
    transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
}

const glowCache = new Map<string, THREE.MeshBasicMaterial>();

export function glow(color: string, opacity = 1) {
  const key = `${color}|${opacity}`;
  let mat = glowCache.get(key);
  if (!mat) {
    mat = new THREE.MeshBasicMaterial({
      color,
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
    name: "morning",
    label: "아침 해안도로",
    skyTop: "#0b6dff",
    skyMid: "#41b9ff",
    skyHorizon: "#d8f2ff",
    sun: "#fff8d2",
    sunGlow: "#ffd56a",
    fog: "#a9e4ff",
    fogNear: 54,
    fogFar: 236,
    hemiSky: "#dff4ff",
    hemiGround: "#d0a35c",
    hemiIntensity: 1.24,
    dirColor: "#fff4d8",
    dirIntensity: 2.55,
    seaDeep: "#0758d8",
    seaShallow: "#22d2ff",
    foam: "#ffffff",
    cloud: "#ffffff",
    cloudOpacity: 0.96,
    night: 0,
    grass: "#4fd65e",
    grassDark: "#1f9c46",
    sand: "#ffe6a4",
    sandWet: "#f0b45a",
    lampGlow: "#fff2c2",
    windowLight: "#9fd8ff",
    neonA: "#ff3f9e",
    neonB: "#22e6ff",
    ambient: 0.34,
  },
  {
    name: "sunset",
    label: "노을 해안도로",
    skyTop: "#3a2fd0",
    skyMid: "#ff6a4e",
    skyHorizon: "#ffd248",
    sun: "#ffb02e",
    sunGlow: "#ff5a2e",
    fog: "#ff9a72",
    fogNear: 50,
    fogFar: 222,
    hemiSky: "#ffb48c",
    hemiGround: "#7a4a38",
    hemiIntensity: 1.06,
    dirColor: "#ff9a4e",
    dirIntensity: 2.75,
    seaDeep: "#1e248c",
    seaShallow: "#ff7e58",
    foam: "#fff0d4",
    cloud: "#ffc0a0",
    cloudOpacity: 0.9,
    night: 0.22,
    grass: "#7fd05a",
    grassDark: "#3f9450",
    sand: "#ffc07a",
    sandWet: "#e08a50",
    lampGlow: "#ffd27a",
    windowLight: "#ffe39a",
    neonA: "#ff5a2e",
    neonB: "#ffd21a",
    ambient: 0.28,
  },
  {
    name: "night",
    label: "야경 네온도로",
    skyTop: "#050a22",
    skyMid: "#1a2680",
    skyHorizon: "#6a2ac0",
    sun: "#e9f0ff",
    sunGlow: "#7a8cff",
    fog: "#141c56",
    fogNear: 46,
    fogFar: 206,
    hemiSky: "#3d58c8",
    hemiGround: "#121430",
    hemiIntensity: 0.86,
    dirColor: "#a8beff",
    dirIntensity: 1.4,
    seaDeep: "#04104a",
    seaShallow: "#1e62e0",
    foam: "#9fd6ff",
    cloud: "#4a5aa8",
    cloudOpacity: 0.55,
    night: 1,
    grass: "#1f7f84",
    grassDark: "#114f66",
    sand: "#6f7ad6",
    sandWet: "#3e4888",
    lampGlow: "#ffe9a8",
    windowLight: "#ffd98a",
    neonA: "#ff2fa0",
    neonB: "#22e6ff",
    ambient: 0.36,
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
