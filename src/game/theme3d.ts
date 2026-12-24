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
};

const paintCache = new Map<string, THREE.MeshStandardMaterial>();

export function paint(color: string, opts: PaintOpts = {}) {
  const key = [
    color,
    opts.roughness ?? 0.62,
    opts.metalness ?? 0.08,
    opts.emissive ?? "",
    opts.emissiveIntensity ?? 0,
    opts.opacity ?? 1,
    opts.transparent ? 1 : 0,
    opts.flatShading ? 1 : 0,
    opts.side ?? THREE.FrontSide,
  ].join("|");
  let mat = paintCache.get(key);
  if (!mat) {
    mat = new THREE.MeshStandardMaterial({
      color,
      roughness: opts.roughness ?? 0.62,
      metalness: opts.metalness ?? 0.08,
      emissive: new THREE.Color(opts.emissive ?? "#000000"),
      emissiveIntensity: opts.emissiveIntensity ?? 0,
      transparent: opts.transparent ?? (opts.opacity !== undefined && opts.opacity < 1),
      opacity: opts.opacity ?? 1,
      flatShading: opts.flatShading ?? false,
      side: opts.side ?? THREE.FrontSide,
    });
    paintCache.set(key, mat);
  }
  return mat;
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
      [0, "rgba(255,255,255,1)"],
      [0.18, "rgba(255,246,214,0.95)"],
      [0.42, "rgba(255,210,120,0.42)"],
      [1, "rgba(255,190,90,0)"],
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
    skyTop: "#1f7fe0",
    skyMid: "#66bdf7",
    skyHorizon: "#ffe9b8",
    sun: "#fff6cf",
    sunGlow: "#ffd98a",
    fog: "#bfe4fb",
    fogNear: 70,
    fogFar: 235,
    hemiSky: "#d6efff",
    hemiGround: "#b79a6c",
    hemiIntensity: 1.15,
    dirColor: "#fff2d2",
    dirIntensity: 2.5,
    seaDeep: "#0e6aa8",
    seaShallow: "#3fc2e8",
    foam: "#ffffff",
    cloud: "#ffffff",
    cloudOpacity: 0.92,
    night: 0,
    grass: "#69c35a",
    grassDark: "#3f9c4a",
    sand: "#f4dca4",
    sandWet: "#d9b978",
    lampGlow: "#fff2c2",
    windowLight: "#9fd8ff",
    neonA: "#ff4fa3",
    neonB: "#37e3ff",
    ambient: 0.28,
  },
  {
    name: "sunset",
    label: "노을 해안도로",
    skyTop: "#3a3390",
    skyMid: "#ff7a63",
    skyHorizon: "#ffd56b",
    sun: "#ffb347",
    sunGlow: "#ff7040",
    fog: "#ffad8a",
    fogNear: 60,
    fogFar: 220,
    hemiSky: "#ffb491",
    hemiGround: "#6c4a3e",
    hemiIntensity: 1.0,
    dirColor: "#ff9b58",
    dirIntensity: 2.7,
    seaDeep: "#252a78",
    seaShallow: "#ff8a6a",
    foam: "#ffe9cc",
    cloud: "#ffc4a8",
    cloudOpacity: 0.88,
    night: 0.25,
    grass: "#7e9d4c",
    grassDark: "#56723f",
    sand: "#f0bb87",
    sandWet: "#c98a60",
    lampGlow: "#ffd27a",
    windowLight: "#ffe39a",
    neonA: "#ff6a3d",
    neonB: "#ffd23d",
    ambient: 0.24,
  },
  {
    name: "night",
    label: "야경 네온도로",
    skyTop: "#050819",
    skyMid: "#151f58",
    skyHorizon: "#4a2a8f",
    sun: "#e9f0ff",
    sunGlow: "#7a8cff",
    fog: "#10183f",
    fogNear: 55,
    fogFar: 200,
    hemiSky: "#31479c",
    hemiGround: "#0e1024",
    hemiIntensity: 0.75,
    dirColor: "#a8beff",
    dirIntensity: 1.25,
    seaDeep: "#050f30",
    seaShallow: "#1b4a9e",
    foam: "#9fd6ff",
    cloud: "#47558f",
    cloudOpacity: 0.55,
    night: 1,
    grass: "#1d4a3d",
    grassDark: "#123329",
    sand: "#6f6a8f",
    sandWet: "#45456c",
    lampGlow: "#ffe9a8",
    windowLight: "#ffd98a",
    neonA: "#ff3fa4",
    neonB: "#39e6ff",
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
];
