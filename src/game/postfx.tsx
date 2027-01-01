import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import type { Pass } from "three/examples/jsm/postprocessing/Pass.js";
import { FXAAShader } from "three/examples/jsm/shaders/FXAAShader.js";
import { roadLift, sim } from "@/game/sim";
import { materialStats } from "@/game/theme3d";
import { fxState, groundHide, sharedUniforms, themeLive } from "@/game/fxShared";
import { gfxFrameSample, gfxPerfState, gfxProfile, type GfxLevel } from "@/game/gfx";

/* ------------------------------------------------------------------ */
/* Custom post shaders                                                 */
/* ------------------------------------------------------------------ */

/** 7. Motion Blur — 속도에 비례하는 방사형(Radial) + 도로 방향 스트리치 블러. (높음 품질 전용) */
const MotionBlurShader = {
  name: "ChachaMotionBlur",
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.46) },
    uAspect: { value: 1.777 },
    uCarCenter: { value: new THREE.Vector2(0.5, 0.27) },
    uCarRadius: { value: new THREE.Vector2(0.27, 0.32) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform vec2 uCenter;
    uniform float uAspect;
    uniform vec2 uCarCenter;
    uniform vec2 uCarRadius;
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - uCenter;
      dir.x *= uAspect;
      float dist = length(dir);
      // 가운데(내 차·앞차선)는 또렷하게, 화면 가장자리일수록 크게 번지게
      float edge = smoothstep(0.30, 0.86, dist);
      // 내 차 보호 마스크: 화면 하단 중앙의 차(타원)는 완전히 선명하게 두고(shield=0),
      // 타원 바깥(배경 건물·도로 가장자리)에서만 속도감 있게 번지게 한다(shield=1).
      vec2 carP = (vUv - uCarCenter) * vec2(uAspect, 1.0);
      float carDist = length(carP / uCarRadius);
      float carShield = smoothstep(0.92, 1.34, carDist);
      edge *= carShield;
      vec2 radial = dir * vec2(1.0 / uAspect, 1.0);
      vec3 sum = vec3(0.0);
      float wsum = 0.0;
      const int TAPS = 6;
      for (int i = 0; i < TAPS; i++) {
        float t = float(i) / float(TAPS - 1) - 0.5;
        vec2 off = radial * t * uStrength * 1.7 * edge;
        off.y += t * uStrength * 0.4 * edge; // 도로 진행 방향 스트리치
        vec2 uv = clamp(vUv + off, vec2(0.001), vec2(0.999));
        float w = 1.0 - abs(t) * 0.55;
        sum += texture2D(tDiffuse, uv).rgb * w;
        wsum += w;
      }
      gl_FragColor = vec4(sum / wsum, 1.0);
    }
  `,
};

/** 8. Color Grading — ACES(OutputPass) 뒤 디스플레이 공간에서 대비·채도·split-toning·비네트. (높음 품질 전용) */
const ColorGradeShader = {
  name: "ChachaColorGrade",
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uContrast: { value: 1.1 },
    uSaturation: { value: 1.16 },
    uVignette: { value: 0.42 },
    uShadowTint: { value: new THREE.Vector3(0.9, 0.99, 1.1) },
    uHighlightTint: { value: new THREE.Vector3(1.07, 1.0, 0.9) },
    uWarm: { value: 0.5 },
    uLift: { value: new THREE.Vector3(0.012, 0.016, 0.026) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uWarm;
    uniform vec3 uLift;
    varying vec2 vUv;
    const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      float luma = dot(c, LUMA);
      // split toning: 그림자는 쿨(청록), 하이라이트는 웜(앰버)
      vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.12, 0.82, luma));
      c *= tint;
      // 따뜻한 시티 라이트(페이버·노을) 가산
      c += vec3(0.05, 0.025, 0.0) * uWarm * smoothstep(0.55, 1.0, luma);
      // S-curve 대비(부드러운 필름 톤)
      c = clamp(c, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.22 * (uContrast - 0.9) / 0.2 + 0.1);
      c = (c - 0.5) * uContrast + 0.5;
      // 채도
      luma = dot(c, LUMA);
      c = mix(vec3(luma), c, uSaturation);
      // 블랙 리프트 + 하이라이트 소프트 롤오프(과노출 방지)
      c = c * 0.985 + uLift;
      // 비네트
      vec2 q = vUv - 0.5;
      float vig = smoothstep(0.85, 0.25, length(q * vec2(1.18, 1.0)));
      c *= mix(1.0, 0.78, (1.0 - vig) * uVignette);
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }
  `,
};

/* ------------------------------------------------------------------ */
/* PostFx — 품질별 렌더 파이프라인                                       */
/*  high     : 반사 RT + EffectComposer(Render→Bloom→MotionBlur→Output→Grade→FXAA) */
/*  balanced : 반사 RT 없음 · 컴포저 없음 → 캔버스로 직접 렌더(1패스)            */
/*  low      : balanced 와 같은 경로(+ 더 낮은 픽셀 예산·파티클)               */
/* ------------------------------------------------------------------ */

type FxRefs = {
  composer: EffectComposer | null;
  renderPass: RenderPass | null;
  bloom: UnrealBloomPass | null;
  motion: ShaderPass | null;
  output: OutputPass | null;
  grade: ShaderPass | null;
  fxaa: ShaderPass | null;
  reflectionRT: THREE.WebGLRenderTarget | null;
  virtualCam: THREE.PerspectiveCamera;
  /** composer 에 마지막으로 반영한 픽셀 비율(= gl.getPixelRatio()) — 변경 감지용 */
  pixelRatio: number;
  /** 반사 RT 에 마지막으로 반영한 픽셀 비율 */
  lastReflPr: number;
  /** 이번 품질에서 생성한 패스 수(통계용) */
  passes: number;
};

/**
 * EffectComposer 내부 HalfFloat RT 와 각 패스를 "실제 그리기 버퍼 크기(width * pixelRatio × height * pixelRatio)"
 * 에 정확히 맞춘다. Bloom 은 내부 RT 만 bloomScale 배율(0.5)로 돌아 싸게 유지한다.
 */
/** 마지막으로 씬에 적용한 그림자 맵 상태(품질 전환 시에만 머티리얼 재컴파일) */
let lastShadowEnabled: boolean | null = null;

function syncComposerSize(
  composer: EffectComposer,
  bloom: UnrealBloomPass | null,
  fxaa: ShaderPass | null,
  width: number,
  height: number,
  pixelRatio: number,
  bloomScale: number,
) {
  composer.setPixelRatio(pixelRatio); // 내부 RT·패스 크기 = width*pr × height*pr
  const ew = Math.max(1, width * pixelRatio);
  const eh = Math.max(1, height * pixelRatio);
  if (bloom && bloomScale !== 1) bloom.setSize(ew * bloomScale, eh * bloomScale);
  if (fxaa) fxaa.material.uniforms["resolution"].value.set(1 / ew, 1 / eh);
}

export function PostFx({ level }: { level: GfxLevel }) {
  const { gl, scene, camera, size } = useThree();
  const refs = useRef<FxRefs>({
    composer: null,
    renderPass: null,
    bloom: null,
    motion: null,
    output: null,
    grade: null,
    fxaa: null,
    reflectionRT: null,
    virtualCam: new THREE.PerspectiveCamera(),
    pixelRatio: 0,
    lastReflPr: 0,
    passes: 0,
  });
  const spec = useMemo(() => ({ level }), [level]);

  /* ------- build pipeline for the current quality level ------- */
  useEffect(() => {
    const r = refs.current;
    const prof = gfxProfile(spec.level);
    const isHigh = spec.level === "high";
    fxState.level = spec.level;
    fxState.composer = prof.composer;
    fxState.reflectionEnabled = false;
    fxState.reflectionW = 0;
    fxState.reflectionH = 0;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.info.autoReset = false;

    /* 그림자 맵: 높음 품질에서만. (밸런스·로우는 디렉셔널 512² 섀도 패스를 아예 돌리지 않는다) */
    gl.shadowMap.enabled = prof.shadows;
    gl.shadowMap.autoUpdate = prof.shadows;
    if (lastShadowEnabled !== prof.shadows) {
      lastShadowEnabled = prof.shadows;
      /* 그림자 ON/OFF 는 머티리얼 프로그램 키에 들어간다 — 바뀔 때만 재컴파일 예약 */
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) if (mat) mat.needsUpdate = true;
      });
    }

    let composer: EffectComposer | null = null;
    let reflectionRT: THREE.WebGLRenderTarget | null = null;
    let ordered: Pass[] = [];
    let renderPass: RenderPass | null = null;
    let bloom: UnrealBloomPass | null = null;
    let motion: ShaderPass | null = null;
    let output: OutputPass | null = null;
    let grade: ShaderPass | null = null;
    let fxaa: ShaderPass | null = null;

    if (prof.composer) {
      /* ---------- 고사양 PC: 전체 포스트 체인 ---------- */
      composer = new EffectComposer(gl);
      const pixelRatio = gl.getPixelRatio();

      renderPass = new RenderPass(scene, camera);
      /* 장면(반사 제외) 드로우콜/삼각형 계수는 RenderPass 직후에 캡처 */
      const origRender = renderPass.render.bind(renderPass);
      renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
        origRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
        fxState.stats.sceneCalls = renderer.info.render.calls;
        fxState.stats.sceneTriangles = renderer.info.render.triangles;
      };

      output = new OutputPass();
      ordered = [renderPass];
      if (prof.bloom) {
        bloom = new UnrealBloomPass(new THREE.Vector2(size.width * prof.bloomScale, size.height * prof.bloomScale), 0.22, 0.3, 1.5);
        ordered.push(bloom);
      }
      if (prof.motionBlur) {
        motion = new ShaderPass(MotionBlurShader);
        ordered.push(motion);
      }
      ordered.push(output);
      if (prof.grade) {
        grade = new ShaderPass(ColorGradeShader);
        ordered.push(grade);
      }
      if (prof.fxaa) {
        fxaa = new ShaderPass(FXAAShader);
        ordered.push(fxaa);
      }
      for (const p of ordered) composer.addPass(p);

      /* composer 내부 HalfFloat RT·패스 크기를 그리기 버퍼(width*dpr × height*dpr)에 정확히 맞춘다 */
      syncComposerSize(composer, bloom, fxaa, size.width, size.height, pixelRatio, prof.bloomScale);
      r.pixelRatio = pixelRatio;
      r.lastReflPr = pixelRatio;
    }

    if (prof.reflection) {
      /* planar reflection render target — 반사도 실제 DPR 기준으로 계산하고 품질별로 상한을 둔다 */
      const dpr = gl.getPixelRatio();
      const rw = THREE.MathUtils.clamp(Math.round(size.width * dpr * prof.reflectionScale), prof.reflectionMin, prof.reflectionMax);
      const rh = Math.max(96, Math.round((rw * size.height) / Math.max(1, size.width)));
      reflectionRT = new THREE.WebGLRenderTarget(rw, rh, {
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        depthBuffer: true,
        stencilBuffer: false,
      });
      reflectionRT.texture.name = "chacha-reflection";
      sharedUniforms.tReflection.value = reflectionRT.texture;
      sharedUniforms.uReflectionStrength.value = isHigh ? 0.95 : 0.7;
      fxState.reflectionEnabled = true;
      fxState.reflectionW = rw;
      fxState.reflectionH = rh;
    } else {
      /* 반사 꺼짐: WetRoad 셰이더가 반사 텍스처 샘플링을 건너뛰도록 강도 0 유지 */
      sharedUniforms.uReflectionStrength.value = 0;
    }

    r.composer = composer;
    r.renderPass = renderPass;
    r.bloom = bloom;
    r.motion = motion;
    r.output = output;
    r.grade = grade;
    r.fxaa = fxaa;
    r.reflectionRT = reflectionRT;
    r.passes = prof.composer ? ordered.length : 1;

    return () => {
      fxState.reflectionEnabled = false;
      sharedUniforms.uReflectionStrength.value = 0;
      /* 패스 내부 RT(UnrealBloomPass 10개 등)까지 반드시 해제 — 품질 전환·리사이즈 시 GPU 메모리 누수 방지 */
      for (const p of ordered) {
        try {
          p.dispose?.();
        } catch {
          /* ignore */
        }
      }
      try {
        composer?.dispose();
      } catch {
        /* ignore */
      }
      try {
        reflectionRT?.dispose();
      } catch {
        /* ignore */
      }
      r.composer = null;
      r.renderPass = null;
      r.bloom = null;
      r.motion = null;
      r.output = null;
      r.grade = null;
      r.fxaa = null;
      r.reflectionRT = null;
      r.pixelRatio = 0;
      r.lastReflPr = 0;
      r.passes = 0;
      gl.info.autoReset = true;
    };
  }, [gl, scene, camera, size.width, size.height, spec.level]);

  /* ------- debug probe (window.__fxDebug) ------- */
  useEffect(() => {
    const probe = () => {
      const r = refs.current;
      const prof = gfxProfile(fxState.level);
      let emissiveMeshes = 0;
      let litBasic = 0;
      let meshCount = 0;
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        meshCount++;
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
        for (const mat of mats) {
          if (!mat) continue;
          const m = mat as THREE.MeshStandardMaterial;
          if (m.isMeshStandardMaterial && m.emissiveIntensity > 0.01 && m.emissive && (m.emissive.r > 0 || m.emissive.g > 0 || m.emissive.b > 0)) {
            emissiveMeshes++;
            break;
          }
          if ((mat as THREE.MeshBasicMaterial).isMeshBasicMaterial && (mat as THREE.MeshBasicMaterial).toneMapped === false) {
            litBasic++;
            break;
          }
        }
      });
      return {
        quality: fxState.level,
        profile: {
          composer: prof.composer,
          bloom: prof.bloom,
          motionBlur: prof.motionBlur,
          grade: prof.grade,
          fxaa: prof.fxaa,
          reflection: prof.reflection,
          shadows: prof.shadows,
          rain: prof.rain,
          maxDpr: prof.maxDpr,
          pixelBudget: prof.pixelBudget,
        },
        perf: gfxPerfState(),
        display: {
          pixelRatio: gl.getPixelRatio(),
          devicePixelRatio: typeof window !== "undefined" ? window.devicePixelRatio : 1,
          drawingBufferWidth: gl.domElement.width,
          drawingBufferHeight: gl.domElement.height,
          drawingBufferPixels: gl.domElement.width * gl.domElement.height,
          composerWidth: r.composer?.renderTarget1.width ?? 0,
          composerHeight: r.composer?.renderTarget1.height ?? 0,
          bloomScale: prof.bloomScale,
        },
        render: {
          sceneCalls: fxState.stats.sceneCalls,
          sceneTriangles: fxState.stats.sceneTriangles,
          frameCalls: fxState.stats.frameCalls,
          frameTriangles: fxState.stats.frameTriangles,
          reflectionCalls: fxState.stats.reflectionCalls,
          reflectionTriangles: fxState.stats.reflectionTriangles,
          passes: fxState.stats.passes,
          meshesInScene: meshCount,
          shadowMapEnabled: gl.shadowMap.enabled,
        },
        highPoly: {
          vehicle: fxState.stats.heroVehicle,
          triangles: fxState.stats.highPolyTriangles,
          meshes: fxState.stats.highPolyMeshes,
        },
        city: {
          buildings: fxState.stats.buildings,
          lamps: fxState.stats.lamps,
          signs: fxState.stats.signs,
          trees: fxState.stats.trees,
          poles: fxState.stats.poles,
          trafficLights: fxState.stats.trafficLights,
          rooftopUnits: fxState.stats.rooftopUnits,
        },
        pbr: {
          physicalMaterials: materialStats.physical,
          standardMaterials: materialStats.standard,
          envMap: Boolean(scene.environment),
          environmentIntensity: scene.environmentIntensity,
        },
        reflection: {
          enabled: fxState.reflectionEnabled && Boolean(r.reflectionRT),
          width: fxState.reflectionW,
          height: fxState.reflectionH,
          hasReflectionTexture: Boolean(sharedUniforms.tReflection.value && sharedUniforms.tReflection.value !== null),
          strength: sharedUniforms.uReflectionStrength.value,
          everyOtherFrame: true,
        },
        emissive: {
          litWindows: fxState.stats.litWindows,
          emissiveMeshes: emissiveMeshes + litBasic,
          bloomEnabled: Boolean(r.bloom?.enabled),
          bloomStrength: fxState.bloomStrength,
        },
        particles: {
          rain: fxState.stats.rainDrops,
          sprayAlive: fxState.stats.sprayAlive,
          sparksAlive: fxState.stats.sparksAlive,
          sprayPool: fxState.stats.sprayPool,
          sparksPool: fxState.stats.sparksPool,
        },
        motionBlur: r.motion ? fxState.motionBlur : 0,
        colorGrading: {
          enabled: Boolean(r.grade) || !prof.grade,
          passPresent: Boolean(r.grade),
          toneMapping: gl.toneMapping === THREE.ACESFilmicToneMapping ? "ACESFilmic" : String(gl.toneMapping),
          exposure: gl.toneMappingExposure,
          contrast: r.grade?.uniforms.uContrast?.value ?? 0,
          saturation: r.grade?.uniforms.uSaturation?.value ?? 0,
          vignette: r.grade?.uniforms.uVignette?.value ?? 0,
          fxaa: Boolean(r.fxaa),
        },
        effects: {
          highPoly: fxState.stats.highPolyTriangles > 0,
          proceduralCity: fxState.stats.buildings > 0,
          pbr: materialStats.physical + materialStats.standard > 0 && Boolean(scene.environment),
          /* 품질 프로파일이 끈 효과는 "구현되어 있고 프로파일상 생략"으로 표시한다 */
          planarReflection: fxState.reflectionEnabled || !prof.reflection,
          emissiveLighting: fxState.stats.litWindows > 0,
          particles: fxState.stats.rainDrops > 0,
          motionBlur: Boolean(r.motion) || !prof.motionBlur,
          colorGrading: Boolean(r.grade) || !prof.grade,
        },
        speedKmh: sim.speed * 3.6,
        night: themeLive.night,
      };
    };
    (window as unknown as { __fxDebug?: () => unknown }).__fxDebug = probe;
    return () => {
      delete (window as unknown as { __fxDebug?: () => unknown }).__fxDebug;
    };
  }, [gl, scene]);

  /* ------- per-frame: motion blur strength + reflection + render ------- */
  const tmpV = useMemo(
    () => ({
      camPos: new THREE.Vector3(),
      look: new THREE.Vector3(),
      up: new THREE.Vector3(),
      target: new THREE.Vector3(),
    }),
    [],
  );
  const frameNo = useRef(0);

  useFrame((state, delta) => {
    const r = refs.current;
    const rt = r.reflectionRT;
    const prof = gfxProfile(fxState.level);
    const dt = Math.min(delta, 0.05);
    sharedUniforms.uTime.value += dt;
    sharedUniforms.uNight.value = themeLive.night;

    /* auto 모드 동적 FPS 감지(주행 중에만) — 낮으면 한 단계 자동 강등 */
    gfxFrameSample(delta, sim.status === "play");

    /* DPR 변경(품질 전환·디스플레이 이동)·리사이즈가 R3F 쪽에서 먼저 반영된 경우에도
       composer 의 HalfFloat RT 가 항상 현지 그리기 버퍼(width*dpr × height*dpr)와 일치하도록 동기화한다. */
    const pr = gl.getPixelRatio();
    if (r.composer && Math.abs(pr - r.pixelRatio) > 0.001) {
      syncComposerSize(r.composer, r.bloom, r.fxaa, size.width, size.height, pr, prof.bloomScale);
      r.pixelRatio = pr;
    } else if (!r.composer) {
      r.pixelRatio = pr;
    }
    if (rt && Math.abs(pr - r.lastReflPr) > 0.001) {
      const rw = THREE.MathUtils.clamp(Math.round(size.width * pr * prof.reflectionScale), prof.reflectionMin, prof.reflectionMax);
      const rh = Math.max(96, Math.round((rw * size.height) / Math.max(1, size.width)));
      rt.setSize(rw, rh);
      fxState.reflectionW = rw;
      fxState.reflectionH = rh;
      r.lastReflPr = pr;
    }

    /* ---- 7. motion blur amount from speed/boost/fever (높음 품질 전용) ---- */
    const playing = sim.status === "play";
    const kmh = sim.speed * 3.6;
    const sp = THREE.MathUtils.smoothstep(kmh, 45, 215);
    const boostK = playing ? (sim.boost > 0 || sim.rush > 0 || sim.tank > 0 || sim.sport > 0 ? 1 : 0) : 0;
    const feverK = playing ? Math.max(0, Math.min(1, sim.feverMix)) : 0;
    if (prof.motionBlur || r.motion) {
      const target = playing ? sp * 0.015 + boostK * 0.007 + feverK * 0.004 : 0;
      const k = 1 - Math.exp(-(playing ? 5 : 9) * dt);
      fxState.motionBlur += (target - fxState.motionBlur) * k;
      if (fxState.motionBlur < 0.0004) fxState.motionBlur = 0;
      if (r.motion) {
        r.motion.uniforms.uStrength.value = prof.motionBlur ? fxState.motionBlur : 0;
        r.motion.enabled = prof.motionBlur && fxState.motionBlur > 0.0002;
        r.motion.uniforms.uAspect.value = size.width / Math.max(1, size.height);
      }
    } else {
      fxState.motionBlur = 0;
    }
    if (r.bloom) {
      r.bloom.strength = 0.08 + themeLive.night * 0.11 + feverK * 0.03;
      fxState.bloomStrength = r.bloom.strength;
    }
    gl.toneMappingExposure = 0.98 + feverK * 0.02;

    /* ---- 4. planar reflection: mirrored camera renders scene to RT (높음 품질 전용) ----
       반사 패스를 격프레임(1/2)으로 돌려 드로우콜을 절반으로 — 건너뛰는 프레임에서는 직전 반사 RT·반사 행렬을 재사용. */
    gl.info.reset();
    const prevTarget = gl.getRenderTarget();
    frameNo.current++;
    if (rt) {
      const skipReflection = frameNo.current % 2 === 1;
      if (!skipReflection) {
        const cam = camera as THREE.PerspectiveCamera;
        const vc = r.virtualCam;
        const planeY = roadLift(sim.distance - 5) + 0.02;
        cam.updateMatrixWorld();
        tmpV.camPos.setFromMatrixPosition(cam.matrixWorld);
        tmpV.look.set(0, 0, -1).transformDirection(cam.matrixWorld).add(tmpV.camPos);
        tmpV.up.set(0, 1, 0).transformDirection(cam.matrixWorld);

        vc.fov = cam.fov;
        vc.aspect = cam.aspect;
        vc.near = cam.near;
        vc.far = cam.far;
        vc.updateProjectionMatrix();
        vc.position.set(tmpV.camPos.x, 2 * planeY - tmpV.camPos.y, tmpV.camPos.z);
        tmpV.target.set(tmpV.look.x, 2 * planeY - tmpV.look.y, tmpV.look.z);
        vc.up.set(tmpV.up.x, -tmpV.up.y, tmpV.up.z);
        vc.lookAt(tmpV.target);
        vc.updateMatrixWorld(true);
        vc.matrixWorldInverse.copy(vc.matrixWorld).invert();

        /* texture matrix: [0,1] screen uv of the reflection camera */
        sharedUniforms.uReflectionMatrix.value
          .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
          .multiply(vc.projectionMatrix)
          .multiply(vc.matrixWorldInverse);

        const prevVis: boolean[] = [];
        for (const g of groundHide) {
          if (g.obj) {
            prevVis.push(g.obj.visible);
            g.obj.visible = false;
          }
        }
        const prevXR = gl.xr.enabled;
        gl.xr.enabled = false;
        const prevShadowAuto = gl.shadowMap.autoUpdate;
        gl.shadowMap.autoUpdate = false; // 반사 패스에서 그림자 맵 재렌더 생략
        gl.setRenderTarget(rt);
        gl.render(scene, vc);
        gl.shadowMap.autoUpdate = prevShadowAuto;
        gl.setRenderTarget(prevTarget);
        gl.xr.enabled = prevXR;
        let i = 0;
        for (const g of groundHide) {
          if (g.obj) g.obj.visible = prevVis[i++] ?? true;
        }
        fxState.stats.reflectionCalls = gl.info.render.calls;
        fxState.stats.reflectionTriangles = gl.info.render.triangles;
      }
    } else {
      fxState.stats.reflectionCalls = 0;
      fxState.stats.reflectionTriangles = 0;
    }

    /* ---- main render ---- */
    if (r.composer) {
      /* 고사양: 포스트 체인 (RenderPass → Bloom → MotionBlur → Output → Grade → FXAA) */
      gl.setRenderTarget(prevTarget);
      r.composer.render(dt);
      fxState.stats.frameCalls = gl.info.render.calls;
      fxState.stats.frameTriangles = gl.info.render.triangles;
      fxState.stats.passes = r.passes;
    } else {
      /* 경량 경로: 컴포저 없이 캔버스로 직접 1패스 렌더.
         (Three 는 직접 렌더 시에도 머티리얼 셰이더에서 ACES 톤매핑 + sRGB 출력을 수행한다) */
      gl.setRenderTarget(prevTarget);
      gl.render(scene, camera);
      const calls = gl.info.render.calls;
      const tris = gl.info.render.triangles;
      fxState.stats.sceneCalls = calls;
      fxState.stats.sceneTriangles = tris;
      fxState.stats.frameCalls = calls;
      fxState.stats.frameTriangles = tris;
      fxState.stats.passes = 1;
    }
    fxState.stats.reflectionEveryOther = Boolean(rt);
    void state;
  }, 1);

  return null;
}
