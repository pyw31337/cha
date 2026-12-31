import { useSyncExternalStore } from "react";
import * as THREE from "three";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { pub } from "@/game/publicUrl";

/**
 * 실사 CC0 에셋 로더 (Poly Haven · ambientCG — public/cc0, CREDITS.md 참고).
 *
 * - HDRI(야간 도시, Poly Haven `vignaioli_night` 2K) → PMREM 환경맵 + 스카이돔 배경
 * - 아스팔트/콘크리트/파사드/금속/나무껍질 PBR 세트(diff·nor_gl·arm 1K)
 * - ambientCG `Leaf001`·`Leaf003`을 합성한 잎 클러스터 알파 카드
 *
 * 에셋은 로컬 번들이며 로딩이 끝나면 구독 중인 컴포넌트(소재)가 즉시 교체한다.
 * 로딩 전·실패 시에는 기존 절차적 소재가 그대로 동작한다.
 */

export type PbrSet = {
  map: THREE.Texture | null;
  normalMap: THREE.Texture | null;
  armMap: THREE.Texture | null;
};

export type RealAssets = {
  loaded: boolean;
  failed: boolean;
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

export function preloadRealAssets(gl?: THREE.WebGLRenderer): Promise<RealAssets> {
  if (loadPromise) return loadPromise;
  loadPromise = (async () => {
    try {
      const loader = new THREE.TextureLoader();
      const maxAniso = gl ? Math.min(8, gl.capabilities.getMaxAnisotropy()) : 4;
      const load = (url: string) => loader.loadAsync(pub(CC0 + url));

      const [
        hdri,
        asphaltDiff, asphaltNor, asphaltArm,
        concreteDiff, concreteNor, concreteArm,
        facadeDiff, facadeNor, facadeArm,
        metalDiff, metalNor, metalArm,
        barkDiff, barkNor, barkArm,
        leafCard,
      ] = await Promise.all([
        new RGBELoader().loadAsync(pub(CC0 + "hdri/vignaioli_night_2k.hdr")),
        load("asphalt_02/asphalt_02_diff_1k.jpg"),
        load("asphalt_02/asphalt_02_nor_gl_1k.jpg"),
        load("asphalt_02/asphalt_02_arm_1k.jpg"),
        load("concrete_pavement_02/concrete_pavement_02_diff_1k.jpg"),
        load("concrete_pavement_02/concrete_pavement_02_nor_gl_1k.jpg"),
        load("concrete_pavement_02/concrete_pavement_02_arm_1k.jpg"),
        load("concrete_tile_facade/concrete_tile_facade_diff_1k.jpg"),
        load("concrete_tile_facade/concrete_tile_facade_nor_gl_1k.jpg"),
        load("concrete_tile_facade/concrete_tile_facade_arm_1k.jpg"),
        load("corrugated_iron_02/corrugated_iron_02_diff_1k.jpg"),
        load("corrugated_iron_02/corrugated_iron_02_nor_gl_1k.jpg"),
        load("corrugated_iron_02/corrugated_iron_02_arm_1k.jpg"),
        load("bark_brown_01/bark_brown_01_diff_1k.jpg"),
        load("bark_brown_01/bark_brown_01_nor_gl_1k.jpg"),
        load("bark_brown_01/bark_brown_01_arm_1k.jpg"),
        load("foliage/leaf_cluster_card.png"),
      ]);

      hdri.mapping = THREE.EquirectangularReflectionMapping;
      hdri.colorSpace = THREE.LinearSRGBColorSpace;
      hdri.needsUpdate = true;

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

      snapshot = {
        loaded: true,
        failed: false,
        hdri,
        envMap,
        asphalt: { map: asphaltDiff, normalMap: asphaltNor, armMap: asphaltArm },
        concrete: { map: concreteDiff, normalMap: concreteNor, armMap: concreteArm },
        facade: { map: facadeDiff, normalMap: facadeNor, armMap: facadeArm },
        metal: { map: metalDiff, normalMap: metalNor, armMap: metalArm },
        bark: { map: barkDiff, normalMap: barkNor, armMap: barkArm },
        leafCard,
      };
      emit();
    } catch (err) {
      snapshot = { ...snapshot, loaded: false, failed: true };
      console.warn("[cha] CC0 에셋 로딩 실패 — 절차적 소재로 계속 진행", err);
      emit();
    }
    return snapshot;
  })();
  return loadPromise;
}

export { setAniso };
