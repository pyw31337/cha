import * as THREE from "three";
import type { GfxLevel } from "@/game/gfx";

/**
 * 8대 그래픽 효과 파이프라인이 공유하는 라이브 상태/유니폼.
 * - WetRoad(평면 반사) · City(발광 창문) · Weather(파티클) · PostFx(반사 RT + 포스트 프로세싱)가 함께 읽는다.
 */
export const fxState = {
  level: "high" as GfxLevel,
  /** EffectComposer 포스트 체인 사용 여부(경량 직접 렌더면 false) */
  composer: false,
  reflectionEnabled: false,
  reflectionW: 0,
  reflectionH: 0,
  motionBlur: 0,
  bloomStrength: 0,
  exposure: 1,
  night: 0.7,
  stats: {
    sceneCalls: 0,
    sceneTriangles: 0,
    frameCalls: 0,
    frameTriangles: 0,
    reflectionCalls: 0,
    reflectionTriangles: 0,
    reflectionEveryOther: false,
    passes: 0,
    litWindows: 0,
    buildings: 0,
    lamps: 0,
    signs: 0,
    trees: 0,
    poles: 0,
    trafficLights: 0,
    highPolyTriangles: 0,
    highPolyMeshes: 0,
    roadTiles: 0,
    rooftopUnits: 0,
    rainDrops: 0,
    sprayAlive: 0,
    sparksAlive: 0,
    sprayPool: 0,
    sparksPool: 0,
    heroVehicle: "gv80",
  },
};

/** 월드 테마 블렌드(밤 정도) 라이브 값 — City·Weather·PostFx 가 읽는다. */
export const themeLive = {
  night: 0.7,
  wetness: 1,
};

export const sharedUniforms = {
  tReflection: { value: null as THREE.Texture | null },
  uReflectionMatrix: { value: new THREE.Matrix4() },
  uReflectionStrength: { value: 1 },
  uTime: { value: 0 },
  uNight: { value: 0.7 },
  uCityFade: { value: 1 },
};

/** 평면 반사 패스 동안 숨길 지면 메시들(반사 피드백 방지). */
export const groundHide: { obj: THREE.Object3D | null; restore: boolean }[] = [];

export function registerGround(obj: THREE.Object3D | null) {
  if (!obj) return;
  groundHide.push({ obj, restore: true });
  return () => {
    const i = groundHide.findIndex((g) => g.obj === obj);
    if (i >= 0) groundHide.splice(i, 1);
  };
}
