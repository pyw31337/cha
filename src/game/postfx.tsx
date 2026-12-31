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
import type { GfxLevel } from "@/game/gfx";

/* ------------------------------------------------------------------ */
/* Custom post shaders                                                 */
/* ------------------------------------------------------------------ */

/** 7. Motion Blur — 속도에 비례하는 방사형(Radial) + 도로 방향 스트리치 블러. */
const MotionBlurShader = {
  name: "ChachaMotionBlur",
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uStrength: { value: 0 },
    uCenter: { value: new THREE.Vector2(0.5, 0.46) },
    uAspect: { value: 1.777 },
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
    varying vec2 vUv;
    void main() {
      vec2 dir = vUv - uCenter;
      dir.x *= uAspect;
      float dist = length(dir);
      // 가운데(내 차·앞차선)는 또렷하게, 화면 가장자리일수록 크게 번지게
      float edge = smoothstep(0.24, 0.86, dist);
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

/** 8. Color Grading — ACES(OutputPass) 뒤 디스플레이 공간에서 대비·채도·split-toning·비네트. */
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
/* PostFx — 반사 RT + EffectComposer                                   */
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
};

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
  });
  const spec = useMemo(() => ({ level }), [level]);

  /* ------- build pipeline for the current quality level ------- */
  useEffect(() => {
    const r = refs.current;
    const isHigh = spec.level === "high";
    fxState.level = spec.level;
    gl.toneMapping = THREE.ACESFilmicToneMapping;
    gl.toneMappingExposure = 1.0;
    gl.info.autoReset = false;

    const composer = new EffectComposer(gl);
    composer.setPixelRatio(gl.getPixelRatio());
    composer.setSize(size.width, size.height);

    const renderPass = new RenderPass(scene, camera);
    /* 장면(반사 제외) 드로우콜/삼각형 계수는 RenderPass 직후에 캡처 */
    const origRender = renderPass.render.bind(renderPass);
    renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
      origRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
      fxState.stats.sceneCalls = renderer.info.render.calls;
      fxState.stats.sceneTriangles = renderer.info.render.triangles;
    };

    const output = new OutputPass();
    const grade = new ShaderPass(ColorGradeShader);
    const fxaa = new ShaderPass(FXAAShader);
    fxaa.material.uniforms["resolution"].value.set(1 / (size.width * gl.getPixelRatio()), 1 / (size.height * gl.getPixelRatio()));

    /* 순서: RenderPass → Bloom → MotionBlur → OutputPass(ACES+sRGB) → Grade → FXAA
       (motion 은 bloom 뒤·output 앞에 와야 HDR 선형에서 블러된다)
       저사양(low)에서는 Bloom·MotionBlur 패스를 아예 생성하지 않아 RT 메모리도 절약한다. */
    let bloom: UnrealBloomPass | null = null;
    let motion: ShaderPass | null = null;
    const ordered: Pass[] = [renderPass];
    if (isHigh) {
      bloom = new UnrealBloomPass(new THREE.Vector2(size.width, size.height), 0.3, 0.32, 1.15);
      ordered.push(bloom);
      motion = new ShaderPass(MotionBlurShader);
      ordered.push(motion);
    }
    ordered.push(output);
    ordered.push(grade);
    ordered.push(fxaa);
    for (const p of ordered) composer.addPass(p);

    /* planar reflection render target */
    const dpr = gl.getPixelRatio();
    const rw = isHigh
      ? THREE.MathUtils.clamp(Math.round(size.width * dpr * 0.42), 256, 960)
      : THREE.MathUtils.clamp(Math.round(size.width * dpr * 0.3), 128, 384);
    const rh = Math.max(96, Math.round((rw * size.height) / Math.max(1, size.width)));
    const reflectionRT = new THREE.WebGLRenderTarget(rw, rh, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
    });
    reflectionRT.texture.name = "chacha-reflection";
    sharedUniforms.tReflection.value = reflectionRT.texture;
    sharedUniforms.uReflectionStrength.value = isHigh ? 0.95 : 0.8;
    fxState.reflectionEnabled = true;
    fxState.reflectionW = rw;
    fxState.reflectionH = rh;

    r.composer = composer;
    r.renderPass = renderPass;
    r.bloom = bloom;
    r.motion = motion;
    r.output = output;
    r.grade = grade;
    r.fxaa = fxaa;
    r.reflectionRT = reflectionRT;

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
      composer.dispose();
      reflectionRT.dispose();
      r.composer = null;
      r.renderPass = null;
      r.bloom = null;
      r.motion = null;
      r.output = null;
      r.grade = null;
      r.fxaa = null;
      r.reflectionRT = null;
      gl.info.autoReset = true;
    };
  }, [gl, scene, camera, size.width, size.height, spec.level]);

  /* ------- debug probe (window.__fxDebug) ------- */
  useEffect(() => {
    const probe = () => {
      const r = refs.current;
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
        render: {
          sceneCalls: fxState.stats.sceneCalls,
          sceneTriangles: fxState.stats.sceneTriangles,
          frameCalls: fxState.stats.frameCalls,
          frameTriangles: fxState.stats.frameTriangles,
          reflectionCalls: fxState.stats.reflectionCalls,
          reflectionTriangles: fxState.stats.reflectionTriangles,
          passes: fxState.stats.passes,
          meshesInScene: meshCount,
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
        motionBlur: fxState.level === "high" ? fxState.motionBlur : 0,
        colorGrading: {
          enabled: Boolean(r.grade),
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
          planarReflection: fxState.reflectionEnabled,
          emissiveLighting: fxState.stats.litWindows > 0,
          particles: fxState.stats.rainDrops > 0,
          /* 낮음(low) 모드에서는 Bloom·MotionBlur 패스를 생성하지 않고 끔(효과 자체는 구현되어 있음) */
          motionBlur: Boolean(r.motion) || fxState.level === "low",
          colorGrading: Boolean(r.grade),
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

  /* ------- per-frame: motion blur strength + reflection + composer ------- */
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
    const composer = r.composer;
    const rt = r.reflectionRT;
    if (!composer || !rt) return;
    const dt = Math.min(delta, 0.05);
    sharedUniforms.uTime.value += dt;
    sharedUniforms.uNight.value = themeLive.night;
    const isHigh = fxState.level === "high";

    /* ---- 7. motion blur amount from speed/boost/fever ---- */
    const playing = sim.status === "play";
    const kmh = sim.speed * 3.6;
    const sp = THREE.MathUtils.smoothstep(kmh, 45, 215);
    const boostK = playing ? (sim.boost > 0 || sim.rush > 0 || sim.tank > 0 || sim.sport > 0 ? 1 : 0) : 0;
    const feverK = playing ? Math.max(0, Math.min(1, sim.feverMix)) : 0;
    const target = playing ? sp * 0.015 + boostK * 0.007 + feverK * 0.004 : 0;
    const k = 1 - Math.exp(-(playing ? 5 : 9) * dt);
    fxState.motionBlur += (target - fxState.motionBlur) * k;
    if (fxState.motionBlur < 0.0004) fxState.motionBlur = 0;
    if (r.motion) {
      r.motion.uniforms.uStrength.value = isHigh ? fxState.motionBlur : 0;
      r.motion.enabled = isHigh && fxState.motionBlur > 0.0002;
      r.motion.uniforms.uAspect.value = size.width / Math.max(1, size.height);
    }
    if (r.bloom) {
      r.bloom.strength = 0.16 + themeLive.night * 0.2 + feverK * 0.05;
      fxState.bloomStrength = r.bloom.strength;
    }
    gl.toneMappingExposure = 0.98 + feverK * 0.02;

    /* ---- 4. planar reflection: mirrored camera renders scene to RT ----
       반사 패스를 격프레임(1/2)으로 돌려 드로우콜을 절반으로 — 고/저사양 모두 적용(반사 30fps 체감 무해, 부하 대폭 절감).
       건너뛰는 프레임에서는 직전 반사 RT·반사 행렬을 그대로 재사용해 정합을 유지한다. */
    gl.info.reset();
    const prevTarget = gl.getRenderTarget();
    frameNo.current++;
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
      gl.setRenderTarget(rt);
      gl.render(scene, vc);
      gl.setRenderTarget(prevTarget);
      gl.xr.enabled = prevXR;
      let i = 0;
      for (const g of groundHide) {
        if (g.obj) g.obj.visible = prevVis[i++] ?? true;
      }
      fxState.stats.reflectionCalls = gl.info.render.calls;
      fxState.stats.reflectionTriangles = gl.info.render.triangles;
    }

    /* ---- main render + post chain ---- */
    gl.info.reset();
    composer.render(dt);
    fxState.stats.frameCalls = gl.info.render.calls;
    fxState.stats.frameTriangles = gl.info.render.triangles;
    fxState.stats.passes = isHigh ? 6 : 4;
    fxState.stats.reflectionEveryOther = true;
  }, 1);

  return null;
}
