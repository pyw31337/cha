import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ROAD_HALF, roadLift, roadOffset, roadYaw, sim } from "@/game/sim";
import { billboardTexture, concreteTexture, SIGN_SPECS, signTexture } from "@/game/env";
import { fxState, sharedUniforms } from "@/game/fxShared";
import { useRealAssets } from "@/game/realAssets";

/* ------------------------------------------------------------------ */
/* Layout constants                                                    */
/* ------------------------------------------------------------------ */

const LOTS = 24;
const LOT_SP = 13.5;
const ROWS = 4; // 0 left-near, 1 right-near, 2 left-tower, 3 right-tower
const BUILD_CAP = LOTS * ROWS * 2; // setback 건물은 슬롯 2개(하부+상부)
const ROOF_CAP = BUILD_CAP;
const ANTENNA_CAP = 40;
const BEACON_CAP = 40;
const LAMP_PER_SIDE = 14;
const LAMP_CAP = LAMP_PER_SIDE * 2;
const POLE_CAP = 12;
const TL_CAP = 8;
const TL_LIGHT_CAP = TL_CAP * 3;
const TREE_CAP = 44;
const CANOPY_CARDS = 6; // 나무 1그루당 잎 알파 카드 장수
const CANOPY_CAP = TREE_CAP * CANOPY_CARDS;
const SIGN_CAP_PER_TEX = 5;
const BILLBOARD_CAP = 8;

const SIDEWALK_W = 5.4;
const FRONT_NEAR = ROAD_HALF + SIDEWALK_W + 0.9; // 13.675
const FRONT_TOWER = ROAD_HALF + SIDEWALK_W + 16.5;

function hash1(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}
function dimMixNow() {
  return Math.max(0, Math.min(1, Math.max(sim.darkMix * 0.92, sim.zeroMix)));
}
function zeroFadeNow() {
  return 1 - THREE.MathUtils.smoothstep(dimMixNow(), 0.12, 0.82);
}

/** rotation-Y + scale + translation → column-major 4x4 (three instanceMatrix 배열에 직접 기록). */
function writeMatrix(arr: Float32Array, idx: number, x: number, y: number, z: number, yaw: number, sx: number, sy: number, sz: number) {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const o = idx * 16;
  arr[o] = c * sx;
  arr[o + 1] = 0;
  arr[o + 2] = -s * sx;
  arr[o + 3] = 0;
  arr[o + 4] = 0;
  arr[o + 5] = sy;
  arr[o + 6] = 0;
  arr[o + 7] = 0;
  arr[o + 8] = s * sz;
  arr[o + 9] = 0;
  arr[o + 10] = c * sz;
  arr[o + 11] = 0;
  arr[o + 12] = x;
  arr[o + 13] = y;
  arr[o + 14] = z;
  arr[o + 15] = 1;
}

function zeroMatrix(arr: Float32Array, idx: number) {
  const o = idx * 16;
  for (let i = 0; i < 16; i++) arr[o + i] = 0;
  arr[o + 15] = 1;
}

/* ------------------------------------------------------------------ */
/* Building material — 인스턴스 단위 절차적 창문 그리드 + 발광(Emissive) */
/* ------------------------------------------------------------------ */

function makeBuildingMaterial() {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0.18,
    envMapIntensity: 0.5,
  });
  mat.name = "city-building-emissive-windows";
  mat.customProgramCacheKey = () => "city-building-windows-v2";
  /* 실사 CC0 파사드(콘크리트 타일) 텍스처 — 로딩 후 RealAssetsEffect 가 채운다 */
  const uFacadeMap = { value: null as THREE.Texture | null };
  const uFacadeMix = { value: 0 };
  mat.userData.uFacadeMap = uFacadeMap;
  mat.userData.uFacadeMix = uFacadeMix;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = sharedUniforms.uNight;
    shader.uniforms.uTime = sharedUniforms.uTime;
    shader.uniforms.uCityFade = sharedUniforms.uCityFade;
    shader.uniforms.uFacadeMap = uFacadeMap;
    shader.uniforms.uFacadeMix = uFacadeMix;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
         attribute float aSeed;
         varying vec3 vBPos;
         varying vec3 vBScale;
         varying vec3 vBNormal;
         varying float vSeed;`,
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
         vec3 bScale = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
         vBScale = bScale;
         vBPos = position * bScale;
         vBNormal = normal;
         vSeed = aSeed;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
         uniform float uNight;
         uniform float uTime;
         uniform float uCityFade;
         uniform sampler2D uFacadeMap;
         uniform float uFacadeMix;
         varying vec3 vBPos;
         varying vec3 vBScale;
         varying vec3 vBNormal;
         varying float vSeed;
         /* sin 대형 인자 노이즈 제거: 정수 해시(Dave Hoskins) — 셀 단위로만 변해 지글거리지 않는다 */
         float h21(vec2 p) {
           vec3 p3 = fract(vec3(p.xyx) * 0.1031);
           p3 += dot(p3, p3.yzx + 33.33);
           return fract((p3.x + p3.y) * p3.z);
         }
         vec3 neonTint(float h) {
           if (h < 0.25) return vec3(2.1, 0.5, 1.35);
           if (h < 0.5) return vec3(0.35, 1.75, 2.1);
           if (h < 0.75) return vec3(2.15, 1.3, 0.45);
           return vec3(2.1, 1.85, 1.45);
         }
         /* 픽셀 폭(e)만큼 경계를 부드럽게 만든 사각형 마스크 — step 하드 엣지(계단·모아레) 제거 */
         float aaBox(vec2 p, vec2 lo, vec2 hi, vec2 e) {
           vec2 a = smoothstep(lo - e, lo + e, p) * (1.0 - smoothstep(hi - e, hi + e, p));
           return a.x * a.y;
         }
         /* 창문 셀: 반환 = (유리 마스크, 상점 마스크, 셀 해시, 파사드 id, 셀 id, 셀 내부 좌표, 원경 블러) */
         void buildingCell(out float winMask, out float storeMask, out float litH, out float facadeId,
                            out vec2 cellId, out vec2 f, out float blur, out float glassMask) {
           float vert = step(abs(vBNormal.y), 0.5);
           float hm = abs(vBNormal.x) > 0.5 ? vBPos.z : vBPos.x;
           float colW = 3.4;
           float floorH = 3.6;
           vec2 cp = vec2(hm / colW, vBPos.y / floorH);
           cellId = floor(cp);
           f = fract(cp);
           /* 픽셀 발자국(셀 단위) — 셀보다 픽셀이 커지면 평균 발광으로 부드럽게 전환 */
           vec2 fw = fwidth(cp);
           float px = max(fw.x, fw.y);
           blur = smoothstep(0.32, 0.85, px) * vert;
           vec2 e = vec2(clamp(px * 0.9, 0.0015, 0.22));
           float upper = step(0.5, cellId.y); // 0층 = 상점 쇼윈도, 1층 이상 = 사무실 창
           /* 상층 창: 크게 뚫린 유리 + 두꺼운 멀리언(세로 1개·가로 1개) — 부드러운 AA */
           float win = aaBox(f, vec2(0.15, 0.2), vec2(0.85, 0.84), e) * vert * upper;
           float mullX = 1.0 - (1.0 - smoothstep(0.0, 0.02 + e.x * 0.5, abs(f.x - 0.5))) * 0.9;
           float mullY = 1.0 - (1.0 - smoothstep(0.0, 0.012 + e.y * 0.5, abs(f.y - 0.55))) * 0.7;
           winMask = win * mullX * mullY;
           /* 지상층 상점 쇼윈도: 3분할 큰 유리 + 상단 트랜섬 */
           float store = aaBox(f, vec2(0.06, 0.09), vec2(0.94, 0.88), e) * vert * (1.0 - upper);
           float sMul = 1.0;
           sMul *= 1.0 - (1.0 - smoothstep(0.0, 0.012 + e.x * 0.8, abs(f.x - 0.335))) * 0.9;
           sMul *= 1.0 - (1.0 - smoothstep(0.0, 0.012 + e.x * 0.8, abs(f.x - 0.665))) * 0.9;
           sMul *= 1.0 - (1.0 - smoothstep(0.0, 0.016 + e.y * 0.8, abs(f.y - 0.8))) * 0.85;
           storeMask = store * sMul;
           glassMask = max(winMask, storeMask);
           facadeId = vBNormal.x > 0.5 ? 1.0 : (vBNormal.x < -0.5 ? 2.0 : (vBNormal.z > 0.5 ? 3.0 : 4.0));
           litH = h21(cellId * vec2(1.37, 2.11) + vec2(vSeed * 13.1, facadeId * 7.3));
         }`,
      )
      .replace(
        "#include <map_fragment>",
        `#include <map_fragment>
         float bWinMask, bStoreMask, bLitH, bFacade, bBlur, bGlass; vec2 bCell; vec2 bF;
         buildingCell(bWinMask, bStoreMask, bLitH, bFacade, bCell, bF, bBlur, bGlass);
         /* 실사 파사드 PBR(콘크리트 타일) 트라이플래너 샘플 — 로딩 전에는 기존 어두운 외벽 */
         vec3 bAlb = vec3(0.0);
         if (uFacadeMix > 0.001) {
           vec3 bp = vBPos * 0.27;
           vec3 abn = abs(vBNormal);
           if (abn.x > 0.5) bAlb = texture2D(uFacadeMap, bp.zy).rgb;
           else if (abn.z > 0.5) bAlb = texture2D(uFacadeMap, bp.xy).rgb;
           else bAlb = texture2D(uFacadeMap, bp.xz).rgb;
           bAlb *= diffuseColor.rgb;
         }
         diffuseColor.rgb = mix(diffuseColor.rgb * 0.24, bAlb, uFacadeMix);
         /* 유리면: 어둡고 매끈한 반사 유리 + 부드러운 세로 그라데이션/대각선 광택(고주파 노이즈 없음) */
         float glassK = bGlass * (1.0 - bBlur);
         vec3 glassCol = mix(vec3(0.016, 0.028, 0.055), vec3(0.06, 0.095, 0.16), smoothstep(0.2, 0.86, bF.y));
         diffuseColor.rgb = mix(diffuseColor.rgb, glassCol, glassK * 0.94);
         float band = smoothstep(0.35, 0.95, bF.x * 0.55 + (0.9 - bF.y) * 0.75) * 0.55;
         diffuseColor.rgb += vec3(0.035, 0.06, 0.1) * band * glassK;`,
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         {
           /* 5. Emissive Lighting: 층 단위 점등 + 셀별 점등 + 색온도(웜/쿨/중성), 밝기 편차는 절제 */
           float floorThr = mix(0.6, 0.34, uNight);
           float floorH = h21(vec2(vSeed * 7.13, bCell.y * 1.7 + bFacade * 2.3));
           float floorOn = step(floorThr, floorH);
           float cellH = h21(bCell * vec2(2.77, 1.31) + vec2(vSeed * 5.3, bFacade * 3.1));
           float cellOn = step(0.2, cellH);
           float lit = floorOn * cellOn;
           float h2 = h21(bCell * vec2(3.13, 1.71) + vec2(vSeed * 9.7, bFacade * 1.3));
           vec3 warm = vec3(1.0, 0.74, 0.42);
           vec3 cool = vec3(0.62, 0.82, 1.0);
           vec3 neutral = vec3(1.0, 0.92, 0.78);
           vec3 winCol = mix(warm, cool, step(0.74, h2));
           winCol = mix(winCol, neutral, step(0.45, h2) * step(h2, 0.74));
           float flick = 0.96 + 0.04 * sin(uTime * 0.9 + floorH * 24.0);
           /* 창 내부 그라데이션: 천장 조명 쪽이 밝고 아래로 갈수록 은은하게 어둡게 */
           float inner = 0.84 + 0.16 * smoothstep(0.2, 0.8, bF.y) + 0.08 * smoothstep(0.6, 0.84, bF.y);
           vec3 emisCrisp = winCol * bWinMask * lit * (0.88 + h2 * 0.18) * inner * flick;
           /* 상점 쇼윈도: 점포별 네온 색온도, 부드러운 진열창 그라데이션 */
           float shopHue = h21(vec2(bCell.x * 0.91 + vSeed * 3.7, bFacade * 1.9));
           /* 과한 파스텔 네온 대신 웜 화이트 인테리어 조명 위주(일부 점포만 네온 컬러) */
           float tintSel = h21(vec2(vSeed * 4.1 + bCell.x * 0.37, bFacade * 2.7));
           vec3 warmShop = vec3(1.42, 1.24, 0.95);
           vec3 shopCol = mix(warmShop, neonTint(shopHue), step(0.74, tintSel) * 0.6);
           float storeGrad = 0.4 + 0.52 * smoothstep(0.1, 0.8, bF.y);
           /* 진열대/카운터 실루엣(수평 밴드) — 밋밋한 판때기 인상 제거 */
           float shelf = 0.86 + 0.14 * smoothstep(0.34, 0.4, bF.y) * (1.0 - smoothstep(0.4, 0.46, bF.y));
           shelf *= 0.88 + 0.12 * smoothstep(0.56, 0.62, bF.y) * (1.0 - smoothstep(0.62, 0.68, bF.y));
           emisCrisp += shopCol * bStoreMask * 0.27 * (0.5 + 0.5 * uNight) * storeGrad * shelf;
           /* 상점 상단 얇은 네온 띠 (지상층 상단) — 부드러운 밴드 */
           float groundBand = (1.0 - step(0.5, bCell.y)) * step(abs(vBNormal.y), 0.5);
           float neonBand = smoothstep(3.08, 3.22, vBPos.y) * (1.0 - smoothstep(3.3, 3.44, vBPos.y)) * groundBand;
           emisCrisp += neonTint(h21(vec2(vSeed * 7.7, bFacade))) * neonBand * 0.28;
           /* 원경 평균 발광(창문 패턴이 픽셀보다 작아질 때 노이즈 대신 은은한 불빛 덩어리로) */
           float litRatio = (1.0 - floorThr) * 0.8;
           vec3 avgWin = mix(warm, mix(cool, neutral, 0.5), 0.3) * 0.49 * litRatio * 0.95;
           vec3 avgStore = vec3(1.45, 1.22, 1.05) * 0.26 * (0.5 + 0.5 * uNight);
           vec3 emisAvg = (avgWin + avgStore) * 0.85;
           vec3 emis = mix(emisCrisp, emisAvg, bBlur);
           /* 점등 비율: 낮/밤(테마 블렌드)과 제로존 페이드 반영 */
           float nightGain = 0.42 + uNight * 0.85;
           totalEmissiveRadiance += emis * nightGain * uCityFade;
         }`,
      );
  };
  return mat;
}

/* ------------------------------------------------------------------ */
/* City components                                                     */
/* ------------------------------------------------------------------ */

export function City({ lampLights = 3 }: { lampLights?: number } = {}) {
  /* ---- geometries ---- */
  const geos = useMemo(() => {
    const building = new THREE.BoxGeometry(1, 1, 1);
    building.translate(0, 0.5, 0);
    const seeds = new Float32Array(BUILD_CAP);
    for (let i = 0; i < BUILD_CAP; i++) seeds[i] = hash1(i * 3.77 + 1.3) * 100;
    building.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 1));

    const roofUnit = new THREE.BoxGeometry(1, 1, 1);
    roofUnit.translate(0, 0.5, 0);
    const antenna = new THREE.BoxGeometry(1, 1, 1);
    antenna.translate(0, 0.5, 0);
    const beacon = new THREE.SphereGeometry(0.28, 10, 8);
    const lampPole = new THREE.CylinderGeometry(0.09, 0.14, 6.4, 10);
    lampPole.translate(0, 3.2, 0);
    const lampArm = new THREE.BoxGeometry(2.0, 0.1, 0.12);
    const lampHead = new THREE.BoxGeometry(0.85, 0.16, 0.32);
    const poleGeom = new THREE.CylinderGeometry(0.11, 0.17, 8.6, 8);
    poleGeom.translate(0, 4.3, 0);
    const crossArm = new THREE.BoxGeometry(1.9, 0.12, 0.12);
    const tlPole = new THREE.CylinderGeometry(0.09, 0.13, 5.7, 8);
    tlPole.translate(0, 2.85, 0);
    const tlArm = new THREE.BoxGeometry(1, 0.11, 0.11);
    tlArm.translate(0.5, 0, 0);
    const tlHousing = new THREE.BoxGeometry(0.4, 1.12, 0.36);
    const tlLight = new THREE.SphereGeometry(0.115, 10, 8);
    const trunk = new THREE.CylinderGeometry(0.09, 0.19, 3.7, 9);
    trunk.translate(0, 1.85, 0);
    const foliage = new THREE.PlaneGeometry(1, 1);
    const signPlane = new THREE.PlaneGeometry(1, 1);
    return {
      building, roofUnit, antenna, beacon, lampPole, lampArm, lampHead, poleGeom, crossArm,
      tlPole, tlArm, tlHousing, tlLight, trunk, foliage, signPlane,
    };
  }, []);

  /* ---- materials ---- */
  const mats = useMemo(() => {
    const building = makeBuildingMaterial();
    const roofMat = new THREE.MeshStandardMaterial({ color: "#2b303b", roughness: 0.72, metalness: 0.35, envMapIntensity: 0.6 });
    const antennaMat = new THREE.MeshStandardMaterial({ color: "#3a4250", roughness: 0.45, metalness: 0.7 });
    const beaconMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.22, 0.15), toneMapped: false });
    const lampPoleMat = new THREE.MeshStandardMaterial({ color: "#39404c", roughness: 0.4, metalness: 0.75, envMapIntensity: 0.9 });
    const lampHeadMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.95, 1.55, 0.95), toneMapped: false });
    const poleMat = new THREE.MeshStandardMaterial({ color: "#2b2622", roughness: 0.85, metalness: 0.1 });
    const tlMat = new THREE.MeshStandardMaterial({ color: "#252a33", roughness: 0.5, metalness: 0.5 });
    const tlLightMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    const trunkMat = new THREE.MeshStandardMaterial({ color: "#8a7a6c", roughness: 0.88, metalness: 0.02, envMapIntensity: 0.35 });
    const leafMat = new THREE.MeshStandardMaterial({
      color: "#7d8f78",
      roughness: 0.82,
      metalness: 0.0,
      envMapIntensity: 0.45,
      side: THREE.DoubleSide,
      alphaTest: 0.32,
      transparent: false,
    });
    const signMats = SIGN_SPECS.map((_, i) => {
      const m = new THREE.MeshBasicMaterial({ map: signTexture(i), toneMapped: false, color: new THREE.Color(1.28, 1.2, 1.18), side: THREE.DoubleSide });
      return m;
    });
    const billboardMat = new THREE.MeshBasicMaterial({ map: billboardTexture(), toneMapped: false, color: new THREE.Color(1.3, 1.22, 1.22), side: THREE.DoubleSide });
    return { building, roofMat, antennaMat, beaconMat, lampPoleMat, lampHeadMat, poleMat, tlMat, tlLightMat, trunkMat, leafMat, signMats, billboardMat };
  }, []);

  /* ---- refs ---- */
  const buildingRef = useRef<THREE.InstancedMesh>(null);
  const roofRef = useRef<THREE.InstancedMesh>(null);
  const antennaRef = useRef<THREE.InstancedMesh>(null);
  const beaconRef = useRef<THREE.InstancedMesh>(null);
  const lampAnchorRef = useRef<THREE.InstancedMesh>(null);
  const lampArmRef = useRef<THREE.InstancedMesh>(null);
  const lampHeadRef = useRef<THREE.InstancedMesh>(null);
  const poleRef = useRef<THREE.InstancedMesh>(null);
  const crossArmRef = useRef<THREE.InstancedMesh>(null);
  const tlPoleRef = useRef<THREE.InstancedMesh>(null);
  const tlArmRef = useRef<THREE.InstancedMesh>(null);
  const tlHousingRef = useRef<THREE.InstancedMesh>(null);
  const tlLightRef = useRef<THREE.InstancedMesh>(null);
  const trunkRef = useRef<THREE.InstancedMesh>(null);
  const leafRef = useRef<THREE.InstancedMesh>(null);
  const canopyDummy = useMemo(() => new THREE.Object3D(), []);
  const real = useRealAssets();

  /* 실사 CC0 에셋(파사드·나무껍질·잎 카드)을 로딩 완료 시 소재에 연결 */
  useEffect(() => {
    const ud = mats.building.userData as { uFacadeMap?: { value: THREE.Texture | null }; uFacadeMix?: { value: number } };
    if (real.facade.map) {
      if (ud.uFacadeMap) ud.uFacadeMap.value = real.facade.map;
      if (ud.uFacadeMix) ud.uFacadeMix.value = 1;
    }
    if (real.bark.map) {
      mats.trunkMat.map = real.bark.map;
      mats.trunkMat.normalMap = real.bark.normalMap;
      mats.trunkMat.roughnessMap = real.bark.armMap;
      mats.trunkMat.aoMap = null;
      mats.trunkMat.map.repeat.set(1, 2);
      if (mats.trunkMat.normalMap) mats.trunkMat.normalMap.repeat.set(1, 2);
      mats.trunkMat.color.set("#9a8c7e");
      mats.trunkMat.needsUpdate = true;
    }
    if (real.leafCard) {
      mats.leafMat.map = real.leafCard;
      mats.leafMat.alphaTest = 0.3;
      mats.leafMat.needsUpdate = true;
    }
    if (real.concrete.map) {
      /* 1층 상점 벽/옥상 등 콘크리트 계열은 파사드 텍스처 그대로 유지 */
    }
  }, [real, mats]);
  const signRefs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const billboardRef = useRef<THREE.InstancedMesh>(null);
  const lightRefs = useRef<(THREE.PointLight | null)[]>([]);

  const tmpColor = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    const D = sim.distance;
    const zf = zeroFadeNow();
    const bm = buildingRef.current;
    const rm = roofRef.current;
    const am = antennaRef.current;
    const bcm = beaconRef.current;
    if (!bm || !rm || !am || !bcm) return;
    const bArr = (bm.instanceMatrix.array as Float32Array);
    const rArr = (rm.instanceMatrix.array as Float32Array);
    const aArr = (am.instanceMatrix.array as Float32Array);
    const bcArr = (bcm.instanceMatrix.array as Float32Array);
    if (!bArr.length) return;

    if (!bm.instanceColor) {
      for (let i = 0; i < BUILD_CAP; i++) {
        const h = hash1(i * 5.13 + 2.7);
        /* 실사 파사드 텍스처를 곱하는 틴트(차가운 회청·회갈 계열) — 텍스처가 없을 때는 아래 셰이더가 0.24배로 어둡게 처리 */
        tmpColor.setRGB(0.58 + h * 0.3, 0.62 + h * 0.26, 0.7 + h * 0.24);
        bm.setColorAt(i, tmpColor);
      }
      const ic = bm.instanceColor as THREE.InstancedBufferAttribute | null;
      if (ic) ic.needsUpdate = true;
    }
    if (!rm.instanceColor) {
      for (let i = 0; i < ROOF_CAP; i++) rm.setColorAt(i, tmpColor.setRGB(0.16, 0.18, 0.22));
      const ic = rm.instanceColor as THREE.InstancedBufferAttribute | null;
      if (ic) ic.needsUpdate = true;
    }

    let roofIdx = 0;
    let antIdx = 0;
    let bcIdx = 0;
    let buildIdx = 0;
    let litWindows = 0;
    let usedBuildings = 0;
    const kBase = Math.floor((D - 46) / LOT_SP);
    const signCounters = new Array(SIGN_SPECS.length).fill(0);
    const signRefsArr = signRefs.current;
    let billboardIdx = 0;

    for (let row = 0; row < ROWS; row++) {
      const side = row === 0 || row === 2 ? -1 : 1;
      const isTower = row >= 2;
      for (let i = 0; i < LOTS; i++) {
        const k = kBase + i;
        const s = k * LOT_SP + (hash1(k * 3.31 + row * 7.7 + 0.9) - 0.5) * 2.2;
        const z = D - s;
        const cx = roadOffset(s);
        const yaw = roadYaw(s);
        const baseY = roadLift(s) - 0.06;

        const r1 = hash1(k * 1.91 + row * 31.3 + 4.1);
        const r2 = hash1(k * 4.77 + row * 11.9 + 8.3);
        const r3 = hash1(k * 7.03 + row * 17.1 + 2.6);
        const r4 = hash1(k * 9.41 + row * 3.7 + 6.2);

        const width = LOT_SP * (0.58 + r1 * 0.3);
        const depth = isTower ? 14 + r2 * 6 : 10 + r2 * 5;
        const front = isTower ? FRONT_TOWER + r3 * 6 : FRONT_NEAR + r3 * 1.2;
        const hBase = isTower ? 24 + Math.pow(r4, 1.25) * 58 : 7.5 + Math.pow(r4, 1.5) * 26;
        const setback = !isTower && r2 > 0.62;
        const hPodium = setback ? 6.5 + r1 * 5.5 : hBase;
        const hUpper = setback ? hBase * (0.85 + r3 * 0.5) : 0;

        const visible = z < 44 && z > -286;
        const scaleFade = visible ? zf * THREE.MathUtils.smoothstep(z, -286, -238) : 0;

        /* ---- 슬롯 A: 기본(또는 상점 포디엄) ---- */
        let idx = buildIdx++;
        if (scaleFade < 0.01) {
          zeroMatrix(bArr, idx);
        } else {
          const cxB = cx + side * (front + depth / 2);
          writeMatrix(bArr, idx, cxB, baseY, z, yaw, depth, hPodium * scaleFade, width);
          usedBuildings++;
          const floors = Math.max(1, Math.floor(hPodium / 3.25));
          const cols = Math.max(1, Math.floor(width / 2.35));
          litWindows += Math.round(floors * cols * 2 * 0.42);
        }
        /* ---- 슬롯 B: 세트백 상부 타워 (또는 빈 슬롯) ---- */
        idx = buildIdx++;
        if (setback && scaleFade >= 0.01) {
          const dT = depth * 0.72;
          const wT = width * 0.74;
          const cxT = cx + side * (front + depth - dT / 2 - 0.6);
          writeMatrix(bArr, idx, cxT, baseY + hPodium * scaleFade, z, yaw, dT, hUpper * scaleFade, wT);
          usedBuildings++;
          const floors = Math.max(1, Math.floor(hUpper / 3.25));
          const cols = Math.max(1, Math.floor(wT / 2.35));
          litWindows += Math.round(floors * cols * 2 * 0.42);
        } else {
          zeroMatrix(bArr, idx);
        }

        /* ---- 옥상 구조물 + 안테나 + 경광등 ---- */
        const totalH = setback ? hPodium + hUpper : hPodium;
        const cxMid = cx + side * (front + depth / 2);
        if (scaleFade >= 0.01) {
          if (roofIdx < ROOF_CAP) {
            // 물탱크 / 계단탑 / 실외기 박스
            const uH = 1.6 + r1 * 2.2;
            const uW = depth * (0.16 + r2 * 0.16);
            const uD = width * (0.16 + r3 * 0.16);
            const offX = side * (r2 - 0.5) * depth * 0.35;
            const offZ = (r3 - 0.5) * width * 0.4;
            writeMatrix(rArr, roofIdx, cxMid + offX, baseY + totalH * scaleFade, z + offZ, yaw, uW, uH * scaleFade, uD);
            roofIdx++;
          }
          if (totalH > 26 && antIdx < ANTENNA_CAP && r4 > 0.35) {
            const aH = 5 + r2 * 7;
            writeMatrix(aArr, antIdx, cxMid + side * depth * 0.12, baseY + totalH * scaleFade, z + (r1 - 0.5) * width * 0.3, yaw, 0.18, aH, 0.18);
            antIdx++;
            if (bcIdx < BEACON_CAP) {
              writeMatrix(bcArr, bcIdx, cxMid + side * depth * 0.12, baseY + (totalH + aH) * scaleFade, z + (r1 - 0.5) * width * 0.3, yaw, 1, 1, 1);
              bcIdx++;
            }
          }
        }

        /* ---- 네온 간판(근접 열 건물의 도로 쪽 파사드) ---- */
        if (!isTower && scaleFade >= 0.99 && r4 > 0.3) {
          const texIdx = Math.floor(hash1(k * 6.71 + row * 13.3 + 5.5) * SIGN_SPECS.length) % SIGN_SPECS.length;
          const slot = signCounters[texIdx] as number;
          if (slot < SIGN_CAP_PER_TEX) {
            const mesh = signRefsArr[texIdx];
            if (mesh) {
              const arr = mesh.instanceMatrix.array as Float32Array;
              const signW = 3.0 + r1 * 1.2;
              const signH = signW * 0.375;
              const sy = baseY + 4.1 + r2 * 1.4;
              const sxg = cx + side * (front - 0.28);
              const faceYaw = yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
              writeMatrix(arr, slot, sxg, sy, z + (r3 - 0.5) * width * 0.3, faceYaw, signW, signH, 1);
              signCounters[texIdx] = slot + 1;
            }
          }
        }
        /* ---- 타워 옥상 전광판 ---- */
        if (isTower && scaleFade >= 0.99 && totalH > 34 && r3 > 0.45 && billboardIdx < BILLBOARD_CAP) {
          const bbm = billboardRef.current;
          if (bbm) {
            const arr = bbm.instanceMatrix.array as Float32Array;
            const faceYaw = yaw + (side > 0 ? -Math.PI / 2 : Math.PI / 2);
            writeMatrix(arr, billboardIdx, cx + side * (front + 0.4), baseY + totalH - 4.5, z, faceYaw, 11, 5.5, 1);
            billboardIdx++;
          }
        }
      }
    }

    /* 사용하지 않은 인스턴스 0 처리 */
    for (let i = roofIdx; i < ROOF_CAP; i++) zeroMatrix(rArr, i);
    for (let i = antIdx; i < ANTENNA_CAP; i++) zeroMatrix(aArr, i);
    for (let i = bcIdx; i < BEACON_CAP; i++) zeroMatrix(bcArr, i);
    for (let t = 0; t < SIGN_SPECS.length; t++) {
      const mesh = signRefsArr[t];
      if (!mesh) continue;
      const arr = mesh.instanceMatrix.array as Float32Array;
      for (let i = (signCounters[t] as number); i < SIGN_CAP_PER_TEX; i++) zeroMatrix(arr, i);
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (billboardRef.current) {
      const arr = billboardRef.current.instanceMatrix.array as Float32Array;
      for (let i = billboardIdx; i < BILLBOARD_CAP; i++) zeroMatrix(arr, i);
      billboardRef.current.instanceMatrix.needsUpdate = true;
    }
    bm.instanceMatrix.needsUpdate = true;
    rm.instanceMatrix.needsUpdate = true;
    am.instanceMatrix.needsUpdate = true;
    bcm.instanceMatrix.needsUpdate = true;

    /* 깜박이는 빨간 항공 장애등 */
    const blink = 0.55 + 0.45 * Math.sin(performance.now() / 320);
    (mats.beaconMat as THREE.MeshBasicMaterial).color.setRGB(1.9 * blink, 0.24 * blink, 0.16 * blink);

    /* ---------------- 가로등 ---------------- */
    const lp = lampAnchorRef.current;
    const la = lampArmRef.current;
    const lh = lampHeadRef.current;
    if (lp && la && lh) {
      const pArr = lp.instanceMatrix.array as Float32Array;
      const aArrL = la.instanceMatrix.array as Float32Array;
      const hArr = lh.instanceMatrix.array as Float32Array;
      const LAMP_SP = 22;
      const kL = Math.floor((D - 46) / LAMP_SP);
      let li = 0;
      let lightSlot = 0;
      for (let i = 0; i < LAMP_PER_SIDE; i++) {
        const k = kL + i;
        const s = k * LAMP_SP;
        const z = D - s;
        const cx = roadOffset(s);
        const yaw = roadYaw(s);
        const y0 = roadLift(s) - 0.05;
        const vis = z < 44 && z > -272 ? zf * THREE.MathUtils.smoothstep(z, -272, -230) : 0;
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1;
          const idxL = li++;
          if (vis < 0.01) {
            zeroMatrix(pArr, idxL);
            zeroMatrix(aArrL, idxL);
            zeroMatrix(hArr, idxL);
            continue;
          }
          const px = cx + side * (ROAD_HALF + 1.55);
          writeMatrix(pArr, idxL, px, y0, z, yaw, 1, vis, 1);
          const ax = px - side * 0.98;
          writeMatrix(aArrL, idxL, ax, y0 + 6.34, z, yaw, 1, vis, 1);
          const hx = px - side * 1.86;
          writeMatrix(hArr, idxL, hx, y0 + 6.2, z, yaw, 1, vis, 1);
          // 가장 가까운 앞쪽 가로등에 실제 포인트 라이트 풀 (품질별 개수: 높음 3 · balanced 1 · low 0)
          if (lampLights > 0 && z < 8 && z > -60 && lightSlot < lampLights) {
            const light = lightRefs.current[lightSlot];
            if (light) {
              light.position.set(hx, y0 + 5.6, z);
              light.intensity = (lightSlot === 0 ? 26 : 18) * zf;
              lightSlot++;
            }
          }
        }
      }
      // 남은 라이트 끄기
      for (let i = lightSlot; i < lightRefs.current.length; i++) {
        const light = lightRefs.current[i];
        if (light) light.intensity = 0;
      }
      lp.instanceMatrix.needsUpdate = true;
      la.instanceMatrix.needsUpdate = true;
      lh.instanceMatrix.needsUpdate = true;
    }

    /* ---------------- 전봇대 (왼쪽 인도) ---------------- */
    const pp = poleRef.current;
    const ca = crossArmRef.current;
    if (pp && ca) {
      const pArr = pp.instanceMatrix.array as Float32Array;
      const cArr = ca.instanceMatrix.array as Float32Array;
      const POLE_SP = 28;
      const kP = Math.floor((D - 46) / POLE_SP);
      for (let i = 0; i < POLE_CAP; i++) {
        const k = kP + i;
        const s = k * POLE_SP;
        const z = D - s;
        const vis = z < 44 && z > -272 ? zf * THREE.MathUtils.smoothstep(z, -272, -230) : 0;
        if (vis < 0.01) {
          zeroMatrix(pArr, i);
          zeroMatrix(cArr, i);
          continue;
        }
        const cx = roadOffset(s);
        const yaw = roadYaw(s);
        const y0 = roadLift(s) - 0.05;
        const px = cx - (ROAD_HALF + SIDEWALK_W - 0.5);
        writeMatrix(pArr, i, px, y0, z, yaw, 1, vis, 1);
        writeMatrix(cArr, i, px, y0 + 7.9 * vis, z, yaw, 1, 1, 1);
      }
      pp.instanceMatrix.needsUpdate = true;
      ca.instanceMatrix.needsUpdate = true;
    }

    /* ---------------- 신호등 ---------------- */
    const tp = tlPoleRef.current;
    const ta = tlArmRef.current;
    const th = tlHousingRef.current;
    const tl = tlLightRef.current;
    if (tp && ta && th && tl) {
      const pArr = tp.instanceMatrix.array as Float32Array;
      const aArrT = ta.instanceMatrix.array as Float32Array;
      const hArr = th.instanceMatrix.array as Float32Array;
      const lArr = tl.instanceMatrix.array as Float32Array;
      const TL_SP = 78;
      const kT = Math.floor((D - 46) / TL_SP);
      // 신호 주기: 12초 (초록 5.5 → 노랑 1.5 → 빨강 5)
      const phase = (performance.now() / 1000) % 12;
      const active = phase < 5.5 ? 2 : phase < 7 ? 1 : 0;
      for (let i = 0; i < TL_CAP; i++) {
        const k = kT + i;
        const s = k * TL_SP;
        const z = D - s;
        const side = k % 2 === 0 ? -1 : 1;
        const vis = z < 36 && z > -250 ? zf * THREE.MathUtils.smoothstep(z, -250, -215) : 0;
        if (vis < 0.01) {
          zeroMatrix(pArr, i);
          zeroMatrix(aArrT, i);
          zeroMatrix(hArr, i);
          for (let c = 0; c < 3; c++) {
            zeroMatrix(lArr, i * 3 + c);
            tl.setColorAt(i * 3 + c, tmpColor.setRGB(0.02, 0.02, 0.02));
          }
          continue;
        }
        const cx = roadOffset(s);
        const yaw = roadYaw(s);
        const y0 = roadLift(s) - 0.05;
        const px = cx + side * (ROAD_HALF + 1.05);
        writeMatrix(pArr, i, px, y0, z, yaw, 1, vis, 1);
        // 팔: 도로 쪽(반대편)으로 5.2m
        const armYaw = yaw + (side > 0 ? Math.PI : 0);
        writeMatrix(aArrT, i, px, y0 + 5.5, z, armYaw, 5.2, vis, 1);
        const hx = px - side * 4.6;
        const hy = y0 + 4.95;
        writeMatrix(hArr, i, hx, hy, z + 0.02, yaw, 1, 1, 1);
        const cols = [
          [1.9, 0.22, 0.16],
          [1.9, 1.35, 0.18],
          [0.22, 1.7, 0.5],
        ];
        for (let c = 0; c < 3; c++) {
          const ly = hy + 0.33 - c * 0.33;
          writeMatrix(lArr, i * 3 + c, hx, ly, z + 0.22, 0, 1, 1, 1);
          const on = c === active ? 1 : 0.06;
          const col = cols[c]!;
          tl.setColorAt(i * 3 + c, tmpColor.setRGB(col[0] * on, col[1] * on, col[2] * on));
        }
      }
      tp.instanceMatrix.needsUpdate = true;
      ta.instanceMatrix.needsUpdate = true;
      th.instanceMatrix.needsUpdate = true;
      tl.instanceMatrix.needsUpdate = true;
      if (tl.instanceColor) tl.instanceColor.needsUpdate = true;
    }

    /* ---------------- 가로수 (실사형: 나무껍질 원통 + 잎 클러스터 알파 카드 다층 수관) ---------------- */
    const tr = trunkRef.current;
    const lf = leafRef.current;
    if (tr && lf) {
      const tArr = tr.instanceMatrix.array as Float32Array;
      const fArr = lf.instanceMatrix.array as Float32Array;
      const TREE_SP = 15;
      const kTr = Math.floor((D - 46) / TREE_SP);
      let ti = 0;
      for (let i = 0; i < TREE_CAP / 2; i++) {
        const k = kTr + i;
        const s = k * TREE_SP + hash1(k * 2.9) * 3;
        const z = D - s;
        const vis = z < 44 && z > -270 ? zf * THREE.MathUtils.smoothstep(z, -270, -228) : 0;
        for (let sIdx = 0; sIdx < 2; sIdx++) {
          const side = sIdx === 0 ? -1 : 1;
          const idx = ti++;
          if (idx >= TREE_CAP) continue;
          if (vis < 0.01) {
            zeroMatrix(tArr, idx);
            for (let c = 0; c < CANOPY_CARDS; c++) zeroMatrix(fArr, idx * CANOPY_CARDS + c);
            continue;
          }
          const cx = roadOffset(s);
          const yaw = roadYaw(s);
          const y0 = roadLift(s) - 0.03;
          const px = cx + side * (ROAD_HALF + 3.0 + hash1(k * 4.3 + sIdx) * 0.9);
          const sc = (0.86 + hash1(k * 6.7 + sIdx) * 0.4) * vis;
          writeMatrix(tArr, idx, px, y0, z, yaw, sc, sc, sc);
          /* 수관: 위로 갈수록 좁아지는 타원형으로 6장의 잎 카드를 여러 각도로 교차 배치 */
          const seedT = hash1(k * 8.1 + sIdx * 3.3);
          const cy = y0 + 3.5 * sc;
          const cards: [number, number, number, number, number, number, number][] = [
            // [offsetX, offsetY, offsetZ, rotY, rotX, width, height] (로컬)
            [0, 0.25, 0, 0.35 + seedT * 2.0, 0.18, 2.9, 2.7],
            [0, 0.15, 0, 0.35 + seedT * 2.0 + Math.PI / 2, -0.12, 2.8, 2.6],
            [-0.42, -0.55, 0.1, 1.1 + seedT, 0.75, 2.5, 2.0],
            [0.45, -0.5, -0.12, 2.4 + seedT, -0.7, 2.4, 2.0],
            [0.1, 0.68, -0.1, 0.8 + seedT * 0.5, 1.05, 2.2, 1.9],
            [-0.1, 0.95, 0.05, 2.9 + seedT * 0.7, -0.35, 1.9, 1.7],
          ];
          for (let c = 0; c < CANOPY_CARDS; c++) {
            const [ox, oy, oz, ry, rx, cw, ch] = cards[c]!;
            const cs = Math.cos(yaw);
            const sn = Math.sin(yaw);
            const wx = px + ox * sc * cs + oz * sc * sn;
            const wz = z - ox * sc * sn + oz * sc * cs;
            const d = canopyDummy;
            d.position.set(wx, cy + oy * sc, wz);
            d.rotation.set(rx, yaw + ry, 0, "YXZ");
            d.scale.set(cw * sc, ch * sc, 1);
            d.updateMatrix();
            d.matrix.toArray(fArr, (idx * CANOPY_CARDS + c) * 16);
          }
        }
      }
      /* 남는 슬롯 정리 */
      for (let idx = ti; idx < TREE_CAP; idx++) {
        for (let c = 0; c < CANOPY_CARDS; c++) zeroMatrix(fArr, idx * CANOPY_CARDS + c);
      }
      tr.instanceMatrix.needsUpdate = true;
      lf.instanceMatrix.needsUpdate = true;
    }

    /* ---- stats ---- */
    sharedUniforms.uCityFade.value = zf;
    fxState.stats.litWindows = litWindows;
    fxState.stats.buildings = usedBuildings;
    fxState.stats.lamps = LAMP_CAP;
    fxState.stats.poles = POLE_CAP;
    fxState.stats.trafficLights = TL_CAP;
    fxState.stats.trees = TREE_CAP;
    fxState.stats.signs = 12 * SIGN_CAP_PER_TEX;
    fxState.stats.rooftopUnits = ROOF_CAP;
  });

  return (
    <>
      <instancedMesh ref={buildingRef} args={[geos.building, mats.building, BUILD_CAP]} frustumCulled={false} castShadow receiveShadow />
      <instancedMesh ref={roofRef} args={[geos.roofUnit, mats.roofMat, ROOF_CAP]} frustumCulled={false} />
      <instancedMesh ref={antennaRef} args={[geos.antenna, mats.antennaMat, ANTENNA_CAP]} frustumCulled={false} />
      <instancedMesh ref={beaconRef} args={[geos.beacon, mats.beaconMat, BEACON_CAP]} frustumCulled={false} />
      <instancedMesh ref={lampAnchorRef} args={[geos.lampPole, mats.lampPoleMat, LAMP_CAP]} frustumCulled={false} />
      <instancedMesh ref={lampArmRef} args={[geos.lampArm, mats.lampPoleMat, LAMP_CAP]} frustumCulled={false} />
      <instancedMesh ref={lampHeadRef} args={[geos.lampHead, mats.lampHeadMat, LAMP_CAP]} frustumCulled={false} />
      <instancedMesh ref={poleRef} args={[geos.poleGeom, mats.poleMat, POLE_CAP]} frustumCulled={false} />
      <instancedMesh ref={crossArmRef} args={[geos.crossArm, mats.poleMat, POLE_CAP]} frustumCulled={false} />
      <instancedMesh ref={tlPoleRef} args={[geos.tlPole, mats.tlMat, TL_CAP]} frustumCulled={false} />
      <instancedMesh ref={tlArmRef} args={[geos.tlArm, mats.tlMat, TL_CAP]} frustumCulled={false} />
      <instancedMesh ref={tlHousingRef} args={[geos.tlHousing, mats.tlMat, TL_CAP]} frustumCulled={false} />
      <instancedMesh ref={tlLightRef} args={[geos.tlLight, mats.tlLightMat, TL_LIGHT_CAP]} frustumCulled={false} />
      <instancedMesh ref={trunkRef} args={[geos.trunk, mats.trunkMat, TREE_CAP]} frustumCulled={false} />
      <instancedMesh ref={leafRef} args={[geos.foliage, mats.leafMat, CANOPY_CAP]} frustumCulled={false} />
      {SIGN_SPECS.map((_, i) => (
        <instancedMesh
          key={i}
          ref={(m) => {
            signRefs.current[i] = m;
          }}
          args={[geos.signPlane, mats.signMats[i]!, SIGN_CAP_PER_TEX]}
          frustumCulled={false}
        />
      ))}
      <instancedMesh ref={billboardRef} args={[geos.signPlane, mats.billboardMat, BILLBOARD_CAP]} frustumCulled={false} />
      {/* 가로등 포인트라이트 풀 (가장 가까운 앞쪽, 품질별 0~3개) */}
      {Array.from({ length: Math.max(0, lampLights) }, (_, i) => (
        <pointLight
          key={i}
          ref={(l) => {
            lightRefs.current[i] = l;
          }}
          color="#ffb868"
          intensity={0}
          distance={24}
          decay={2}
        />
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Sidewalk terrain (city ground)                                      */
/* ------------------------------------------------------------------ */

export function CityGround() {
  const rows = 96;
  const Z_NEAR = 36;
  const Z_FAR = -252;
  const step = (Z_NEAR - Z_FAR) / (rows - 1);
  const columns = useMemo(
    () => ({
      left: [
        { dx: -76, h: -0.6 },
        { dx: -24, h: -0.12 },
        { dx: -(ROAD_HALF + SIDEWALK_W), h: -0.02 },
        { dx: -ROAD_HALF, h: -0.01 },
      ],
      right: [
        { dx: ROAD_HALF, h: -0.01 },
        { dx: ROAD_HALF + SIDEWALK_W, h: -0.02 },
        { dx: ROAD_HALF + 24, h: -0.12 },
        { dx: ROAD_HALF + 76, h: -0.6 },
      ],
    }),
    [],
  );

  const makeGeo = (cols: { dx: number; h: number }[]) => {
    const geo = new THREE.BufferGeometry();
    const n = rows * cols.length;
    const positions = new Float32Array(n * 3);
    const uvs = new Float32Array(n * 2);
    const normals = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) normals[i * 3 + 1] = 1;
    const indices: number[] = [];
    for (let i = 0; i < rows - 1; i++) {
      for (let c = 0; c < cols.length - 1; c++) {
        const a = i * cols.length + c;
        const b = a + 1;
        const d = a + cols.length;
        const e = d + 1;
        indices.push(a, b, d, b, e, d);
      }
    }
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  };

  const geoL = useMemo(() => makeGeo(columns.left), [columns]);
  const geoR = useMemo(() => makeGeo(columns.right), [columns]);
  const mat = useMemo(() => {
    const tex = concreteTexture();
    return new THREE.MeshStandardMaterial({
      map: tex,
      color: new THREE.Color("#8f98ab"),
      roughness: 0.62,
      metalness: 0.1,
      envMapIntensity: 0.5,
    });
  }, []);
  const refL = useRef<THREE.Mesh>(null);
  const refR = useRef<THREE.Mesh>(null);
  const real = useRealAssets();

  /* 실사 CC0 보도블록(concrete_pavement_02) PBR — 보도 uv 는 6.5m 타일 기준 */
  useEffect(() => {
    if (!real.concrete.map) return;
    mat.map = real.concrete.map;
    mat.normalMap = real.concrete.normalMap;
    mat.normalScale = new THREE.Vector2(0.7, 0.7);
    mat.roughnessMap = real.concrete.armMap;
    mat.roughness = 0.9;
    mat.metalness = 0.02;
    mat.color.setRGB(0.95, 0.98, 1.05);
    mat.needsUpdate = true;
  }, [real.concrete, mat]);

  useFrame(() => {
    const update = (geo: THREE.BufferGeometry, cols: { dx: number; h: number }[]) => {
      const pos = geo.getAttribute("position") as THREE.BufferAttribute;
      const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
      const pa = pos.array as Float32Array;
      const ua = uv.array as Float32Array;
      const n = cols.length;
      for (let i = 0; i < rows; i++) {
        const z = Z_NEAR - i * step;
        const s = sim.distance - z;
        const cx = roadOffset(s);
        const L = roadLift(s);
        for (let c = 0; c < n; c++) {
          const col = cols[c]!;
          const o = (i * n + c) * 3;
          pa[o] = cx + col.dx;
          pa[o + 1] = L + col.h;
          pa[o + 2] = z;
          const uo = (i * n + c) * 2;
          ua[uo] = col.dx / 6.5;
          ua[uo + 1] = s / 6.5;
        }
      }
      pos.needsUpdate = true;
      uv.needsUpdate = true;
    };
    update(geoL, columns.left);
    update(geoR, columns.right);
    const zk = dimMixNow();
    /* 텍스처 로딩 전 절차적 콘크리트용 색, 로딩 후에는 밝은 중성 틴트(제로존 페이드 반영) */
    const base = 0.92;
    mat.color.setRGB(base * (1 - zk * 0.9), base * 1.02 * (1 - zk * 0.9), base * 1.1 * (1 - zk * 0.9));
  });

  return (
    <>
      <mesh ref={refL} geometry={geoL} material={mat} receiveShadow frustumCulled={false} />
      <mesh ref={refR} geometry={geoR} material={mat} receiveShadow frustumCulled={false} />
    </>
  );
}
