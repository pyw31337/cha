import { useSyncExternalStore } from "react";
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { pub } from "@/game/publicUrl";

/**
 * 실사 CC0 에셋 로더 (Poly Haven · ambientCG — public/cc0, CREDITS.md 참고).
 *
 * 2027-01-01 압축·지연 로딩 개편:
 * - 원본 10.75MB(2K HDRI 6.76MB + 1K PBR JPG 15장 + 1K PNG 잎 카드) → 약 1.24MB 로 압축
 *   (HDRI 512×256 RGBE, PBR 512² WebP, 잎 카드 512² WebP).
 * - 타이틀 화면 첫 프레임을 막지 않도록 **유휴 시간(requestIdleCallback)에 단계적으로** 내려받는다:
 *   Stage A (PBR 15장 + 잎 카드, ~0.8MB) → Stage B (HDRI 512, ~0.43MB → PMREM 환경맵).
 * - `loadPromise` 싱글턴으로 중복 다운로드 방지. 로딩 전·실패 시에는 기존 절차적 소재가 그대로 동작한다.
 */

export type PbrSet = {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  armMap: THREE.Texture | null;
};

export type RealAssets = {
  loaded: boolean;
  failed: boolean;
  /** HDRI(환경맵)까지 준비됐는지 */
  hdriLoaded: boolean;
  hdri: THREE.Texture | null;
  envMap: THREE.Texture | null;
  asphalt: PbrSet;
  concrete: PbrSet;
  facade: PbrSet;
  metal: PbrSet;
  bark: PbrSet;
  leafCard: THREE.Texture | null;
};

const EMPTY_SET: PbrSet = { map: null, normalMap: null, armMap: null };

let snapshot: RealAssets = {
  loaded: false,
  failed: false,
  hdriLoaded: false,
  hdri: null,
  envMap: null,
  asphalt: EMPTY_SET,
  concrete: EMPTY_SET,
  facade: EMPTY_SET,
  metal: EMPTY_SET,
  bark: EMPTY_SET,
  leafCard: null,
};

const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}

export function subscribeRealAssets(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function getRealAssets(): RealAssets {
  return snapshot;
}

export function useRealAssets(): RealAssets {
  return useSyncExternalStore(subscribeRealAssets, getRealAssets, getRealAssets);
}

const CC0 = "cc0/";

/** 압축본 파일 경로(512² WebP · 512 HDRI) */
export const CC0_FILES = {
  hdri: "hdri/vignaioli_night_512.hdr",
  asphalt: {
    diff: "asphalt_02/asphalt_02_diff_512.webp",
    nor: "asphalt_02/asphalt_02_nor_gl_512.webp",
    arm: "asphalt_02/asphalt_02_arm_512.webp",
  },
  concrete: {
    diff: "concrete_pavement_02/concrete_pavement_02_diff_512.webp",
    nor: "concrete_pavement_02/concrete_pavement_02_nor_gl_512.webp",
    arm: "concrete_pavement_02/concrete_pavement_02_arm_512.webp",
  },
  facade: {
    diff: "concrete_tile_facade/concrete_tile_facade_diff_512.webp",
    nor: "concrete_tile_facade/concrete_tile_facade_nor_gl_512.webp",
    arm: "concrete_tile_facade/concrete_tile_facade_arm_512.webp",
  },
  metal: {
    diff: "corrugated_iron_02/corrugated_iron_02_diff_512.webp",
    nor: "corrugated_iron_02/corrugated_iron_02_nor_gl_512.webp",
    arm: "corrugated_iron_02/corrugated_iron_02_arm_512.webp",
  },
  bark: {
    diff: "bark_brown_01/bark_brown_01_diff_512.webp",
    nor: "bark_brown_01/bark_brown_01_nor_gl_512.webp",
    arm: "bark_brown_01/bark_brown_01_arm_512.webp",
  },
  leaf: "foliage/leaf_cluster_card_512.webp",
} as const;

function setTextureDefaults(t: THREE.Texture, srgb: boolean, anisotropy: number) {
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

function setAniso(t: THREE.Texture | null, anisotropy: number) {
  if (!t) return;
  t.anisotropy = anisotropy;
  t.needsUpdate = true;
}

let loadPromise: Promise<RealAssets> | null = null;
/** 로딩 단계 기록(검증용): 언제 무엇이 시작·완료됐는지 */
const loadLog = {
  scheduled: 0,
  texturesStart: 0,
  texturesDone: 0,
  hdriStart: 0,
  hdriDone: 0,
  requests: 0,
  failed: false,
};

export function getRealAssetsLog() {
  return { ...loadLog };
}

/* 검증 프로브 — 이 모듈은 RaceCanvas(레이지 청크)와 함께 로드되므로 메인 번들에 three.js 를 끌어들이지 않는다. */
if (typeof window !== "undefined") {
  (window as unknown as { __chaAssets?: () => unknown }).__chaAssets = () => ({
    ...getRealAssetsLog(),
    loaded: snapshot.loaded,
    hdriLoaded: snapshot.hdriLoaded,
    failed: snapshot.failed,
  });
}

function idle(fn: () => void) {
  if (typeof window === "undefined") {
    fn();
    return;
  }
  /* 첫 페인트(타이틀 화면) 뒤로 미룬다: 더블 rAF → 짧은 지연 → requestIdleCallback.
     이렇게 해야 텍스처 디코딩·셰이더 재컴파일이 첫 화면(FCP)을 막지 않는다. */
  const schedule = () => {
    window.setTimeout(() => {
      const w = window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number };
      if (typeof w.requestIdleCallback === "function") w.requestIdleCallback(fn, { timeout: 1500 });
      else fn();
    }, 420);
  };
  if (typeof window.requestAnimationFrame === "function") {
    window.requestAnimationFrame(() => window.requestAnimationFrame(schedule));
  } else {
    schedule();
  }
}

/**
 * 압축 CC0 에셋을 유휴 시간에 단계적으로 로드한다.
 * - 첫 화면/첫 프레임 렌더를 막지 않도록 호출 즉시가 아니라 requestIdleCallback 뒤에 시작.
 * - Stage A(텍스처 15장 + 잎 카드) 완료 시 바로 소재에 반영하고, 이어서 Stage B(HDRI→PMREM).
 */
export function preloadRealAssets(gl?: THREE.WebGLRenderer): Promise<RealAssets> {
  if (loadPromise) return loadPromise;
  loadLog.scheduled = typeof performance !== "undefined" ? performance.now() : Date.now();
  loadPromise = new Promise<RealAssets>((resolve) => {
    idle(() => {
      void runStaged(gl).then(resolve);
    });
  });
  return loadPromise;
}

async function runStaged(gl?: THREE.WebGLRenderer): Promise<RealAssets> {
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const loader = new THREE.TextureLoader();
  const maxAniso = gl ? Math.min(8, gl.capabilities.getMaxAnisotropy()) : 4;
  const load = (url: string) => {
    loadLog.requests += 1;
    return loader.loadAsync(pub(CC0 + url));
  };

  try {
    /* ---------------- Stage A: PBR 텍스처 + 잎 카드 ---------------- */
    loadLog.texturesStart = now();
    const [
      asphaltDiff, asphaltNor, asphaltArm,
      concreteDiff, concreteNor, concreteArm,
      facadeDiff, facadeNor, facadeArm,
      metalDiff, metalNor, metalArm,
      barkDiff, barkNor, barkArm,
      leafCard,
    ] = await Promise.all([
      load(CC0_FILES.asphalt.diff),
      load(CC0_FILES.asphalt.nor),
      load(CC0_FILES.asphalt.arm),
      load(CC0_FILES.concrete.diff),
      load(CC0_FILES.concrete.nor),
      load(CC0_FILES.concrete.arm),
      load(CC0_FILES.facade.diff),
      load(CC0_FILES.facade.nor),
      load(CC0_FILES.facade.arm),
      load(CC0_FILES.metal.diff),
      load(CC0_FILES.metal.nor),
      load(CC0_FILES.metal.arm),
      load(CC0_FILES.bark.diff),
      load(CC0_FILES.bark.nor),
      load(CC0_FILES.bark.arm),
      load(CC0_FILES.leaf),
    ]);

    setTextureDefaults(asphaltDiff, true, maxAniso);
    setTextureDefaults(asphaltNor, false, maxAniso);
    setTextureDefaults(asphaltArm, false, maxAniso);
    setTextureDefaults(concreteDiff, true, maxAniso);
    setTextureDefaults(concreteNor, false, maxAniso);
    setTextureDefaults(concreteArm, false, maxAniso);
    setTextureDefaults(facadeDiff, true, maxAniso);
    setTextureDefaults(facadeNor, false, maxAniso);
    setTextureDefaults(facadeArm, false, maxAniso);
    setTextureDefaults(metalDiff, true, maxAniso);
    setTextureDefaults(metalNor, false, maxAniso);
    setTextureDefaults(metalArm, false, maxAniso);
    setTextureDefaults(barkDiff, true, maxAniso);
    setTextureDefaults(barkNor, false, maxAniso);
    setTextureDefaults(barkArm, false, maxAniso);

    leafCard.colorSpace = THREE.SRGBColorSpace;
    leafCard.wrapS = THREE.ClampToEdgeWrapping;
    leafCard.wrapT = THREE.ClampToEdgeWrapping;
    leafCard.anisotropy = maxAniso;
    leafCard.generateMipmaps = true;
    leafCard.minFilter = THREE.LinearMipmapLinearFilter;
    leafCard.needsUpdate = true;

    snapshot = {
      ...snapshot,
      loaded: true,
      failed: false,
      asphalt: { map: asphaltDiff, normalMap: asphaltNor, armMap: asphaltArm },
      concrete: { map: concreteDiff, normalMap: concreteNor, armMap: concreteArm },
      facade: { map: facadeDiff, normalMap: facadeNor, armMap: facadeArm },
      metal: { map: metalDiff, normalMap: metalNor, armMap: metalArm },
      bark: { map: barkDiff, normalMap: barkNor, armMap: barkArm },
      leafCard,
    };
    loadLog.texturesDone = now();
    emit();

    /* ---------------- Stage B: HDRI 512 → PMREM 환경맵 ---------------- */
    loadLog.hdriStart = now();
    loadLog.requests += 1;
    const hdri = await new RGBELoader().loadAsync(pub(CC0 + CC0_FILES.hdri));
    hdri.mapping = THREE.EquirectangularReflectionMapping;
    hdri.colorSpace = THREE.LinearSRGBColorSpace;
    hdri.needsUpdate = true;

    let envMap: THREE.Texture | null = null;
    if (gl) {
      try {
        const pmrem = new THREE.PMREMGenerator(gl);
        pmrem.compileEquirectangularShader();
        const rt = pmrem.fromEquirectangular(hdri);
        envMap = rt.texture;
        envMap.name = "chacha-hdri-env";
        pmrem.dispose();
      } catch {
        envMap = null;
      }
    }

    snapshot = { ...snapshot, hdri, envMap, hdriLoaded: true };
    loadLog.hdriDone = now();
    emit();
  } catch (err) {
    snapshot = { ...snapshot, loaded: false, failed: true };
    loadLog.failed = true;
    console.warn("[cha] CC0 에셋 로딩 실패 — 절차적 소재로 계속 진행", err);
    emit();
  }
  return snapshot;
}

export { setAniso };
