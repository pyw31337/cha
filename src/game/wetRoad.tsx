import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ROAD_HALF, roadLift, roadOffset, sim } from "@/game/sim";
import { stagePalette } from "@/game/difficulty";
import { asphaltNormalTexture, ROAD_TILE, roadAlbedoTexture, roadAlbedoTextureReal, wetMapTexture } from "@/game/env";
import { useRealAssets } from "@/game/realAssets";
import { fxState, registerGround, sharedUniforms } from "@/game/fxShared";

const ROAD_ROWS = 96;
const Z_NEAR = 36;
const Z_FAR = -252;
const ROW_STEP = (Z_NEAR - Z_FAR) / (ROAD_ROWS - 1);

let _dummyRefl: THREE.DataTexture | null = null;
function dummyReflection() {
  if (!_dummyRefl) {
    const data = new Uint8Array([8, 10, 16, 255]);
    _dummyRefl = new THREE.DataTexture(data, 1, 1, THREE.RGBAFormat);
    _dummyRefl.needsUpdate = true;
  }
  return _dummyRefl;
}

/**
 * v8 WetRoad: 젖은 아스팔트(PBR) + 평면 반사(Planar Reflection).
 * - MeshStandardMaterial(알베도 맵 + 절차적 노면 노멀맵)에 onBeforeCompile 로
 *   반사 RT 를 화면 투영 좌표(vReflCoord)로 샘플링해 웅덩이(puddle)·프레넬 비율로 블렌딩한다.
 * - 반사 RT 는 PostFx 가 매 프레임(반전 카메라)으로 렌더한다.
 */
export function WetRoad() {
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(ROAD_ROWS * 2 * 3);
    const uvs = new Float32Array(ROAD_ROWS * 2 * 2);
    const normals = new Float32Array(ROAD_ROWS * 2 * 3);
    for (let i = 0; i < ROAD_ROWS * 2; i++) normals[i * 3 + 1] = 1;
    const indices: number[] = [];
    for (let i = 0; i < ROAD_ROWS - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  }, []);

  const material = useMemo(() => {
    const normalMap = asphaltNormalTexture();
    normalMap.repeat.set(1, 1);
    const mat = new THREE.MeshStandardMaterial({
      map: roadAlbedoTexture(ROAD_HALF),
      normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.52,
      metalness: 0.08,
      envMapIntensity: 0.55,
      color: new THREE.Color("#e8edf5"),
    });
    mat.name = "wet-road-pbr";
    mat.userData.pbr = true;
    const wetMap = wetMapTexture();
    if (!sharedUniforms.tReflection.value) sharedUniforms.tReflection.value = dummyReflection();
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uReflectionMatrix = sharedUniforms.uReflectionMatrix;
      shader.uniforms.tReflection = sharedUniforms.tReflection;
      shader.uniforms.uReflectionStrength = sharedUniforms.uReflectionStrength;
      shader.uniforms.uTime = sharedUniforms.uTime;
      shader.uniforms.uNight = sharedUniforms.uNight;
      shader.uniforms.uWetMap = { value: wetMap };

      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          `#include <common>
           uniform mat4 uReflectionMatrix;
           varying vec4 vReflCoord;
           varying vec3 vWPos;`,
        )
        .replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
           vec4 wetWp = modelMatrix * vec4(transformed, 1.0);
           vWPos = wetWp.xyz;
           vReflCoord = uReflectionMatrix * wetWp;`,
        );

      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
           uniform sampler2D tReflection;
           uniform sampler2D uWetMap;
           uniform float uReflectionStrength;
           uniform float uTime;
           uniform float uNight;
           varying vec4 vReflCoord;
           varying vec3 vWPos;`,
        )
        .replace(
          "#include <map_fragment>",
          `#include <map_fragment>
           float wetPuddleColor = texture2D(uWetMap, vWPos.xz * 0.018).r;
           /* 물 고인 곳은 아스팔트가 젖어 더 어둡고 짙게 보인다 */
           diffuseColor.rgb *= mix(1.0, 0.5, wetPuddleColor);`,
        )
        .replace(
          "#include <opaque_fragment>",
          `#include <opaque_fragment>
           /* 평면 반사는 높음 품질에서만 켜진다(uReflectionStrength > 0).
              경량 품질에서는 반사 텍스처 샘플 3회와 잔물결 텍스처 2회를 아예 건너뛴다. */
           if (uReflectionStrength > 0.001) {
             /* ---- Planar Reflection (wet asphalt mirror) ---- */
             float puddle = texture2D(uWetMap, vWPos.xz * 0.018).r;
             vec2 reflUv = vReflCoord.xy / max(vReflCoord.w, 1e-4);
             vec2 ripple = vec2(0.0);
             vec4 rp1 = texture2D(uWetMap, vWPos.xz * 0.07 + vec2(uTime * 0.011, uTime * 0.019));
             vec4 rp2 = texture2D(uWetMap, vWPos.xz * 0.16 + vec2(-uTime * 0.016, uTime * 0.012));
             ripple = (vec2(rp1.g, rp2.g) - 0.5) * mix(0.055, 0.014, puddle);
             reflUv += ripple;
             reflUv = clamp(reflUv, vec2(0.002), vec2(0.998));
             vec3 reflA = texture2D(tReflection, reflUv).rgb;
             vec3 reflB = texture2D(tReflection, clamp(reflUv + vec2(0.0, 0.008), vec2(0.002), vec2(0.998))).rgb;
             vec3 reflC = texture2D(tReflection, clamp(reflUv - vec2(0.0, 0.008), vec2(0.002), vec2(0.998))).rgb;
             vec3 reflCol = reflA * 0.5 + reflB * 0.25 + reflC * 0.25;
             float ndv = saturate(dot(normal, geometryViewDir));
             float fres = pow(1.0 - ndv, 3.0);
             float wetBase = mix(0.22, 0.92, puddle);
             float reflK = clamp(uReflectionStrength * wetBase * (0.24 + 0.76 * fres), 0.0, 1.0);
             reflK *= step(0.0, vReflCoord.w);
             /* 반사광이 너무 밝지 않게 아스팔트 색에 곱해진 비율로 섞는다(과노출 방지) */
             gl_FragColor.rgb = mix(gl_FragColor.rgb, gl_FragColor.rgb * 0.35 + reflCol * 0.85, reflK);
           }`,
        );
    };
    mat.customProgramCacheKey = () => "wet-road-pbr-refl-v2";
    return mat;
  }, []);

  const mesh = useRef<THREE.Mesh>(null);
  const materialRef = useRef(material);
  materialRef.current = material;
  const real = useRealAssets();

  /* 실사 CC0 아스팔트 PBR(사진 알베도+차선 합성 · 노멀 · 러프니스) — 로딩 완료 시 교체 */
  useEffect(() => {
    if (!real.asphalt.map) return;
    const img = real.asphalt.map.image as CanvasImageSource | undefined;
    if (img) {
      material.map = roadAlbedoTextureReal(ROAD_HALF, img);
      material.map.needsUpdate = true;
    }
    const repX = (ROAD_HALF * 2) / ROAD_TILE;
    if (real.asphalt.normalMap) {
      real.asphalt.normalMap.repeat.set(repX, 1);
      material.normalMap = real.asphalt.normalMap;
      material.normalScale.set(0.85, 0.85);
    }
    if (real.asphalt.armMap) {
      real.asphalt.armMap.repeat.set(repX, 1);
      material.roughnessMap = real.asphalt.armMap;
    }
    material.roughness = 0.72; // roughnessMap(G) × 0.72 → 젖은 노면 광택
    material.metalness = 0.06;
    material.needsUpdate = true;
  }, [real.asphalt, material]);

  useEffect(() => {
    const unregister = registerGround(mesh.current);
    return () => unregister?.();
  }, []);

  useFrame(() => {
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const uv = geometry.getAttribute("uv") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const ua = uv.array as Float32Array;
    for (let i = 0; i < ROAD_ROWS; i++) {
      const z = Z_NEAR - i * ROW_STEP;
      const s = sim.distance - z;
      const cx = roadOffset(s);
      const y = roadLift(s);
      const o = i * 6;
      pa[o] = cx - ROAD_HALF;
      pa[o + 1] = y;
      pa[o + 2] = z;
      pa[o + 3] = cx + ROAD_HALF;
      pa[o + 4] = y;
      pa[o + 5] = z;
      const uo = i * 4;
      ua[uo] = 0;
      ua[uo + 1] = s / ROAD_TILE;
      ua[uo + 2] = 1;
      ua[uo + 3] = s / ROAD_TILE;
    }
    pos.needsUpdate = true;
    uv.needsUpdate = true;
    /* recompute normals only when geometry changes shape? road is nearly flat → keep up normals */
    const m = materialRef.current;
    const f = sim.feverMix;
    const zk = Math.max(0, Math.min(1, Math.max(sim.darkMix * 0.92, sim.zeroMix)));
    const pal = stagePalette(sim.stage);
    if (f > 0.002) {
      m.emissive.setRGB(1, 0.34, 0.06);
      m.emissiveIntensity = f * 0.05;
    } else if (zk > 0.002) {
      m.emissive.set(pal.main);
      m.emissiveIntensity = zk * 0.07;
    } else {
      m.emissiveIntensity = 0;
    }
    /* 비 오는 어두운 도시: 노면 색은 유지하고 저녁엔 살짝 차갑게 */
    m.color.setRGB(0.58 + f * 0.05 + zk * 0.04, 0.62 + zk * 0.02, 0.7 + zk * 0.03);
    fxState.stats.roadTiles = ROAD_ROWS;
  });

  return <mesh ref={mesh} geometry={geometry} material={material} receiveShadow frustumCulled={false} renderOrder={0} />;
}

export { ROAD_ROWS, Z_NEAR, Z_FAR, ROW_STEP };
