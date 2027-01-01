import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { ROAD_HALF, CHECKPOINT_GAP, roadLift, roadOffset, roadYaw, sim } from "@/game/sim";
import { THEMES } from "@/game/theme3d";
import { stagePalette } from "@/game/difficulty";
import { ArchGate, CloudPuff } from "@/game/models";
import { getEnvMap } from "@/game/env";
import { preloadRealAssets, useRealAssets } from "@/game/realAssets";
import { City, CityGround } from "@/game/city";
import { WetRoad } from "@/game/wetRoad";
import { fxState, sharedUniforms, themeLive } from "@/game/fxShared";
import { gfxProfile, useGfxLevel } from "@/game/gfx";

/* ------------------------------------------------------------------ */
/* Theme blending state (mutable, updated per frame)                   */
/* ------------------------------------------------------------------ */

const COLOR_KEYS = [
  "skyTop",
  "skyMid",
  "skyHorizon",
  "sun",
  "sunGlow",
  "fog",
  "hemiSky",
  "hemiGround",
  "dirColor",
  "seaDeep",
  "seaShallow",
  "foam",
  "cloud",
  "grass",
  "grassDark",
  "sand",
  "sandWet",
  "lampGlow",
  "windowLight",
  "neonA",
  "neonB",
] as const;

type ColorKey = (typeof COLOR_KEYS)[number];

type Blend = Record<ColorKey, THREE.Color> & {
  night: number;
  hemiIntensity: number;
  dirIntensity: number;
  fogNear: number;
  fogFar: number;
  cloudOpacity: number;
  ambient: number;
};

function createBlend(): Blend {
  const t = THEMES[0]!;
  const colors = {} as Record<ColorKey, THREE.Color>;
  for (const key of COLOR_KEYS) colors[key] = new THREE.Color(t[key]);
  return {
    ...colors,
    night: t.night,
    hemiIntensity: t.hemiIntensity,
    dirIntensity: t.dirIntensity,
    fogNear: t.fogNear,
    fogFar: t.fogFar,
    cloudOpacity: t.cloudOpacity,
    ambient: t.ambient,
  };
}

const tmpColor = new THREE.Color();
const ZERO_DARK = new THREE.Color("#03040c");

function zeroMix() {
  return Math.max(0, Math.min(1, sim.zeroMix));
}
/** Combined surrounding dimness: darkMix ramps during combo 3→6, zeroMix takes over to full black */
function dimMix() {
  return Math.max(0, Math.min(1, Math.max(sim.darkMix * 0.92, sim.zeroMix)));
}

function updateBlend(b: Blend, themeIdx: number, dt: number) {
  const tgt = THEMES[((themeIdx % THEMES.length) + THEMES.length) % THEMES.length]!;
  const k = 1 - Math.exp(-1.25 * dt);
  for (const key of COLOR_KEYS) b[key].lerp(tmpColor.set(tgt[key]), k);
  b.night += (tgt.night - b.night) * k;
  b.hemiIntensity += (tgt.hemiIntensity - b.hemiIntensity) * k;
  b.dirIntensity += (tgt.dirIntensity - b.dirIntensity) * k;
  b.fogNear += (tgt.fogNear - b.fogNear) * k;
  b.fogFar += (tgt.fogFar - b.fogFar) * k;
  b.cloudOpacity += (tgt.cloudOpacity - b.cloudOpacity) * k;
  b.ambient += (tgt.ambient - b.ambient) * k;
}

function hash1(n: number) {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/* ------------------------------------------------------------------ */
/* Sky dome + clouds + fog + lights                                    */
/* ------------------------------------------------------------------ */

function SkyDome({ blend }: { blend: Blend }) {
  const { camera } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color(THEMES[0]!.skyTop) },
      uMid: { value: new THREE.Color(THEMES[0]!.skyMid) },
      uHorizon: { value: new THREE.Color(THEMES[0]!.skyHorizon) },
      uSun: { value: new THREE.Color("#ffd9a0") },
      uSunDir: { value: new THREE.Vector3(-0.32, 0.14, -1).normalize() },
      uNight: { value: 0.7 },
      uTime: { value: 0 },
      /* v5 beyond-max tiers */
      uOmega: { value: 0 },
      uInfinity: { value: 0 },
      uGod: { value: 0 },
      uMilestone: { value: 0 },
      uMain: { value: new THREE.Color("#b026ff") },
      uAlt: { value: new THREE.Color("#ff2bd6") },
      /* 실사 CC0 야간 도시 HDRI (Poly Haven vignaioli_night) 배경 하늘 */
      uHdri: { value: null as THREE.Texture | null },
      uHdriMix: { value: 0 },
      uHdriGain: { value: 0.4 },
      uHdriRot: { value: 2.35 },
      uDim: { value: 0 },
    }),
    [],
  );
  const real = useRealAssets();
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = position;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          uniform vec3 uTop;
          uniform vec3 uMid;
          uniform vec3 uHorizon;
          uniform vec3 uSun;
          uniform vec3 uSunDir;
          uniform float uNight;
          uniform float uTime;
          uniform float uOmega;
          uniform float uInfinity;
          uniform float uGod;
          uniform float uMilestone;
          uniform vec3 uMain;
          uniform vec3 uAlt;
          uniform sampler2D uHdri;
          uniform float uHdriMix;
          uniform float uHdriGain;
          uniform float uHdriRot;
          uniform float uDim;
          varying vec3 vDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y, -1.0, 1.0);
            vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, h));
            col = mix(col, uTop, smoothstep(0.24, 0.9, h));
            col = mix(col, uHorizon * 0.7, smoothstep(0.0, -0.2, h));
            /* 실사 HDRI 하늘: 구면 이퀴렉탱귤러 샘플 + 지평선 안개색과 부드럽게 섞는다 */
            if (uHdriMix > 0.001) {
              float u = atan(d.z, d.x) * 0.15915494 + 0.5 + uHdriRot;
              float v = asin(clamp(d.y, -1.0, 1.0)) * 0.31830989 + 0.5;
              vec3 hd = texture2D(uHdri, vec2(fract(u), clamp(v, 0.002, 0.998))).rgb * uHdriGain;
              /* 지평선 부근은 거리 안개(uHorizon)와 섞어 건물·도로 끝과 자연스럽게 연결 */
              float hz = smoothstep(0.3, -0.02, h);
              hd = mix(hd, uHorizon * 0.9, hz * 0.55);
              hd = mix(hd, hd * 0.12, uDim * 0.95);
              col = mix(col, hd, uHdriMix);
            }
            float sd = max(dot(d, normalize(uSunDir)), 0.0);
            col += uSun * pow(sd, 520.0) * 0.6;
            col += uSun * pow(sd, 14.0) * 0.11;
            col += uSun * pow(sd, 3.0) * 0.04;
            /* 비구름 낀 밤하늘: 별은 구름 틈으로 아주 옅게만 */
            if (uNight > 0.01) {
              vec2 uv = d.xz / max(0.18, d.y + 0.4) * 7.0;
              float s = hash(floor(uv * 14.0));
              float tw = 0.65 + 0.35 * sin(uTime * 3.0 + s * 50.0);
              float star = step(0.9975, s) * smoothstep(0.04, 0.4, d.y) * tw;
              col += vec3(0.92, 0.96, 1.0) * star * uNight * 0.6;
            }
            /* v5 오메가차: deep purple / electric magenta black-hole vortex sky */
            if (uOmega > 0.01) {
              vec3 c = normalize(vec3(0.0, 0.10, -1.0));
              vec3 rel = d - c;
              float r = length(rel);
              float ang = atan(rel.y, rel.x);
              float swirl = sin(ang * 2.0 + r * 26.0 - uTime * 4.5);
              float spiral = sin(ang * 3.0 - r * 40.0 + uTime * 2.0) * 0.5 + 0.5;
              float ring = smoothstep(0.24, 0.02, abs(r - 0.30)) * (0.65 + 0.35 * swirl);
              float halo = smoothstep(0.72, 0.12, r) * 0.42;
              vec3 vortex = mix(uMain, uAlt, 0.5 + 0.5 * swirl);
              col += vortex * (ring * 0.95 + halo * 0.55) * uOmega;
              col += uAlt * pow(spiral, 5.0) * halo * 0.55 * uOmega;
              col = mix(col, vec3(0.015, 0.0, 0.05), smoothstep(0.11, 0.0, r) * uOmega * 0.92);
            }
            /* v5 인피니티차: gold / white flash overdrive with spinning speed streaks */
            if (uInfinity > 0.01) {
              float band = smoothstep(0.4, 0.0, abs(d.y - 0.05));
              float streak = sin(d.x * 44.0 + d.y * 9.0 + uTime * 13.0) * 0.5 + 0.5;
              float sweep = sin(d.x * 9.0 - uTime * 3.6) * 0.5 + 0.5;
              col = mix(col, vec3(0.8, 0.52, 0.1), uInfinity * 0.24 * (0.45 + 0.55 * band));
              col += vec3(1.0, 0.84, 0.42) * pow(streak, 5.0) * band * uInfinity * 0.22;
              col += vec3(1.0, 0.95, 0.8) * smoothstep(0.78, 1.0, sweep) * uInfinity * 0.26;
              col += vec3(1.0, 0.98, 0.9) * uMilestone * 0.16 * uInfinity;
            }
            /* v5 갓차: aurora prism neon cycle (crimson → cyan → gold → purple) */
            if (uGod > 0.01) {
              float w1 = sin(d.x * 5.0 + uTime * 1.9 + sin(d.y * 11.0 + uTime * 1.3) * 1.6);
              float w2 = sin(d.x * 9.0 - uTime * 1.4 + 1.7 + d.y * 6.0);
              float aur = smoothstep(0.12, 0.92, w1) * smoothstep(-0.04, 0.5, d.y);
              float aur2 = smoothstep(0.3, 0.98, w2) * smoothstep(0.05, 0.7, d.y);
              vec3 acol = mix(uMain, uAlt, 0.5 + 0.5 * sin(uTime * 2.4 + d.x * 4.5));
              col += acol * aur * uGod * 0.26;
              col += mix(uAlt, vec3(1.0, 1.0, 1.0), 0.3) * aur2 * uGod * 0.12;
              col = mix(col, uMain * 0.45, uGod * 0.07);
              col += uMain * uMilestone * 0.14 * uGod;
            }
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [uniforms],
  );
  useFrame((_, delta) => {
    const m = mesh.current;
    if (m) m.position.copy(camera.position);
    uniforms.uTime.value += Math.min(delta, 0.05);
    const z = dimMix();
    const pal = stagePalette(sim.stage);
    uniforms.uTop.value.copy(blend.skyTop).lerp(ZERO_DARK, z * 0.97);
    uniforms.uMid.value.copy(blend.skyMid).lerp(ZERO_DARK, z * 0.97);
    uniforms.uHorizon.value.copy(blend.skyHorizon).lerp(tmpColor.set(pal.main), z * 0.24).lerp(ZERO_DARK, z * 0.8);
    /* 흐린 비구름 뒤로 해가 희미하게 — 밤(테마)일수록 더 가린다 */
    uniforms.uSun.value.copy(blend.sun).multiplyScalar((1 - z * 0.8) * (1 - blend.night * 0.78));
    uniforms.uNight.value = Math.max(blend.night, z);
    uniforms.uOmega.value = Math.max(0, Math.min(1, sim.omegaMix));
    uniforms.uInfinity.value = Math.max(0, Math.min(1, sim.infinityMix));
    uniforms.uGod.value = Math.max(0, Math.min(1, sim.godMix));
    uniforms.uMilestone.value = Math.max(0, Math.min(1, sim.milestonePulse));
    uniforms.uMain.value.set(pal.main);
    uniforms.uAlt.value.set(pal.alt);
    uniforms.uDim.value = z;
    if (real.hdri) {
      if (uniforms.uHdri.value !== real.hdri) uniforms.uHdri.value = real.hdri;
      uniforms.uHdriMix.value = Math.min(1, uniforms.uHdriMix.value + Math.min(delta, 0.05) * 0.8);
    }
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[520, 32, 18]} />
    </mesh>
  );
}

function Clouds({ blend }: { blend: Blend }) {
  const group = useRef<THREE.Group>(null);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.9,
        fog: false,
        depthWrite: false,
      }),
    [],
  );
  const items = useMemo(
    () =>
      Array.from({ length: 6 }, (_, i) => ({
        x: -230 + hash1(i * 3.1) * 460,
        y: 46 + hash1(i * 5.7) * 52,
        z: -230 - hash1(i * 7.3) * 190,
        scale: 1.2 + hash1(i * 2.9) * 1.7,
        seed: i * 1.7,
        drift: 1 + hash1(i * 4.4) * 1.5,
      })),
    [],
  );
  useFrame(({ clock }) => {
    const z = dimMix();
    material.color.copy(blend.cloud).lerp(ZERO_DARK, z * 0.85);
    material.opacity = blend.cloudOpacity * (1 - z);
    const g = group.current;
    if (g) {
      g.children.forEach((child, i) => {
        const item = items[i];
        if (!item) return;
        child.position.x = item.x + Math.sin(clock.elapsedTime * 0.02 * item.drift + i) * 26;
      });
    }
  });
  return (
    <group ref={group}>
      {items.map((item, i) => (
        <group key={i} position={[item.x, item.y, item.z]} scale={[item.scale, item.scale, item.scale]}>
          <CloudPuff seed={item.seed} tint={material} />
        </group>
      ))}
    </group>
  );
}

function Atmosphere({ blend }: { blend: Blend }) {
  const { scene } = useThree();
  useLayoutEffect(() => {
    const fog = new THREE.Fog(THEMES[0]!.fog, THEMES[0]!.fogNear, THEMES[0]!.fogFar);
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene]);
  useFrame(() => {
    const fog = scene.fog;
    if (fog instanceof THREE.Fog) {
      fog.color.copy(blend.fog);
      fog.near = blend.fogNear;
      fog.far = blend.fogFar;
    }
  });
  return null;
}

function Lights({ blend, shadows }: { blend: Blend; shadows: boolean }) {
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dir = useRef<THREE.DirectionalLight>(null);
  const amb = useRef<THREE.AmbientLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    if (hemi.current) {
      hemi.current.color.copy(blend.hemiSky);
      hemi.current.groundColor.copy(blend.hemiGround);
      hemi.current.intensity = blend.hemiIntensity * (1 - dimMix() * 0.3);
    }
    if (dir.current) {
      dir.current.color.copy(blend.dirColor);
      dir.current.intensity = blend.dirIntensity * (1 - dimMix() * 0.22);
    }
    if (amb.current) {
      amb.current.intensity = 0.12 + blend.ambient * 0.5;
    }
  });
  return (
    <>
      <primitive object={target} position={[0, 0, -18]} />
      <hemisphereLight ref={hemi} args={["#9db3e0", "#3a3348", 0.95]} />
      <ambientLight ref={amb} intensity={0.3} color="#c8d4ff" />
      <directionalLight
        ref={dir}
        castShadow={shadows}
        position={[-26, 46, 22]}
        intensity={1.7}
        shadow-mapSize-width={512}
        shadow-mapSize-height={512}
        shadow-camera-left={-15}
        shadow-camera-right={15}
        shadow-camera-top={19}
        shadow-camera-bottom={-19}
        shadow-camera-near={1}
        shadow-camera-far={110}
        shadow-bias={-0.0008}
        target={target}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Zero-zone road edge glow strips (stage 3+ subtle, stage 6+ blazing)  */
/* ------------------------------------------------------------------ */

const ROAD_ROWS = 96;
const Z_NEAR = 36;
const Z_FAR = -252;
const ROW_STEP = (Z_NEAR - Z_FAR) / (ROAD_ROWS - 1);

function ZeroZoneRails() {
  const STRIP_W = 0.24;
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(2 * ROAD_ROWS * 2 * 3);
    const indices: number[] = [];
    for (let s = 0; s < 2; s++) {
      const base = s * ROAD_ROWS * 2;
      for (let i = 0; i < ROAD_ROWS - 1; i++) {
        const a = base + i * 2;
        const b = a + 1;
        const c = a + 2;
        const d = a + 3;
        indices.push(a, b, c, b, d, c);
      }
    }
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setIndex(indices);
    return geo;
  }, []);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff2a1a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  useFrame(() => {
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    for (let s = 0; s < 2; s++) {
      const sign = s === 0 ? -1 : 1;
      for (let i = 0; i < ROAD_ROWS; i++) {
        const z = Z_NEAR - i * ROW_STEP;
        const dist = sim.distance - z;
        const cx = roadOffset(dist) + sign * (ROAD_HALF - 0.12);
        const y = roadLift(dist) + 0.04;
        const o = (s * ROAD_ROWS * 2 + i * 2) * 3;
        pa[o] = cx - STRIP_W / 2;
        pa[o + 1] = y;
        pa[o + 2] = z;
        pa[o + 3] = cx + STRIP_W / 2;
        pa[o + 4] = y;
        pa[o + 5] = z;
      }
    }
    pos.needsUpdate = true;
    const pal = stagePalette(sim.stage);
    material.color.set(pal.main);
    const pulseSpeed = 90 + sim.infinityMix * 70 + sim.godMix * 50;
    const pulse = 0.82 + 0.18 * Math.sin(performance.now() / pulseSpeed);
    const base = sim.darkMix * 0.22 + sim.zeroMix * 0.78;
    const beyondBoost = Math.min(1, sim.omegaMix * 0.12 + sim.infinityMix * 0.18 + sim.godMix * 0.2);
    material.opacity = Math.min(1, Math.max(0, base * pulse + beyondBoost * pulse));
  });
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={3} />;
}

/* ------------------------------------------------------------------ */
/* Curbs + side guardrails (instanced, PBR)                            */
/* ------------------------------------------------------------------ */

function Curbs() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const spacing = 2.4;
  const perSide = 126;
  const count = perSide * 2;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colA = useMemo(() => new THREE.Color("#8e949e"), []);
  const colB = useMemo(() => new THREE.Color("#7c828c"), []);
  const real = useRealAssets();
  /* 실사 CC0 콘크리트 연석 텍스처 */
  useEffect(() => {
    const mesh = ref.current;
    if (!mesh || !real.concrete.map) return;
    const m = mesh.material as THREE.MeshStandardMaterial;
    m.map = real.concrete.map;
    m.normalMap = real.concrete.normalMap;
    m.normalScale = new THREE.Vector2(0.6, 0.6);
    m.roughnessMap = real.concrete.armMap;
    m.roughness = 0.85;
    m.metalness = 0.05;
    m.needsUpdate = true;
  }, [real.concrete]);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const kBase = Math.floor((sim.distance - 40) / spacing);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      for (let i = 0; i < perSide; i++) {
        const k = kBase + i;
        const s = k * spacing;
        const z = sim.distance - s;
        const idx = side * perSide + i;
        if (z > 42 || z < -262) {
          dummy.position.set(0, -50, 0);
          dummy.scale.set(0, 0, 0);
        } else {
          const cx = roadOffset(s) + sign * (ROAD_HALF + 0.18);
          const y = roadLift(s) + 0.08;
          dummy.position.set(cx, y, z);
          dummy.rotation.set(0, roadYaw(s), 0);
          dummy.scale.set(1, 1, 1);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(idx, dummy.matrix);
        mesh.setColorAt(idx, ((k % 2) + 2) % 2 === 0 ? colA : colB);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    (mesh.material as THREE.MeshStandardMaterial).color.setScalar(1 - dimMix() * 0.82);
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[0.4, 0.3, 2.05]} />
      <meshStandardMaterial roughness={0.7} metalness={0.05} envMapIntensity={0.5} />
    </instancedMesh>
  );
}

function GuardRails() {
  const posts = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const leds = useRef<THREE.InstancedMesh>(null);
  const spacing = 4;
  const perSide = 80;
  const count = perSide * 2;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const real = useRealAssets();
  /* 실사 CC0 금속(골판 강판) 텍스처를 다크 메탈릭 가드레일 소재로 사용 */
  useEffect(() => {
    const pm = posts.current;
    const rm = rails.current;
    if (!pm || !rm || !real.metal.map) return;
    const pmM = pm.material as THREE.MeshStandardMaterial;
    pmM.map = real.metal.map;
    pmM.normalMap = real.metal.normalMap;
    pmM.normalScale = new THREE.Vector2(0.8, 0.8);
    pmM.roughnessMap = real.metal.armMap;
    pmM.roughness = 0.55;
    pmM.metalness = 0.72;
    pmM.color.set("#7c8590");
    pmM.needsUpdate = true;
    const rmM = rm.material as THREE.MeshStandardMaterial;
    rmM.map = real.metal.map;
    rmM.normalMap = real.metal.normalMap;
    rmM.normalScale = new THREE.Vector2(0.8, 0.8);
    rmM.roughnessMap = real.metal.armMap;
    rmM.roughness = 0.42;
    rmM.metalness = 0.85;
    rmM.color.set("#8a94a0");
    rmM.needsUpdate = true;
  }, [real.metal]);
  useFrame(() => {
    const pm = posts.current;
    const rm = rails.current;
    const lm = leds.current;
    if (!pm || !rm) return;
    const kBase = Math.floor((sim.distance - 44) / spacing);
    for (let side = 0; side < 2; side++) {
      const sign = side === 0 ? -1 : 1;
      for (let i = 0; i < perSide; i++) {
        const k = kBase + i;
        const s = k * spacing;
        const z = sim.distance - s;
        const idx = side * perSide + i;
        if (z > 46 || z < -272) {
          dummy.position.set(0, -60, 0);
          dummy.scale.set(0, 0, 0);
          dummy.updateMatrix();
          pm.setMatrixAt(idx, dummy.matrix);
          rm.setMatrixAt(idx, dummy.matrix);
          if (lm) lm.setMatrixAt(idx, dummy.matrix);
          continue;
        }
        const cx = roadOffset(s) + sign * (ROAD_HALF + 0.62);
        const base = roadLift(s) - 0.06;
        dummy.rotation.set(0, roadYaw(s), 0);
        dummy.position.set(cx, base + 0.32, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        pm.setMatrixAt(idx, dummy.matrix);
        const sm = s + spacing / 2;
        const zm = sim.distance - sm;
        const cxm = roadOffset(sm) + sign * (ROAD_HALF + 0.62);
        dummy.position.set(cxm, roadLift(sm) - 0.06 + 0.62, zm);
        dummy.rotation.set(0, roadYaw(sm), 0);
        /* 1.45× length → generous overlap so the rail reads as one continuous bar on curves */
        dummy.scale.set(1, 1, 1.45);
        dummy.updateMatrix();
        rm.setMatrixAt(idx, dummy.matrix);
        if (lm) {
          /* 레일 상단 얇은 앰버 LED 스트립 */
          dummy.position.set(cxm, roadLift(sm) - 0.06 + 0.62 + 0.15, zm);
          dummy.updateMatrix();
          lm.setMatrixAt(idx, dummy.matrix);
        }
      }
    }
    pm.instanceMatrix.needsUpdate = true;
    rm.instanceMatrix.needsUpdate = true;
    if (lm) lm.instanceMatrix.needsUpdate = true;
    const dimK = 1 - dimMix() * 0.92;
    (pm.material as THREE.MeshStandardMaterial).color.setRGB(0.78 * dimK, 0.82 * dimK, 0.88 * dimK);
    (rm.material as THREE.MeshStandardMaterial).color.setRGB(0.88 * dimK, 0.92 * dimK, 0.98 * dimK);
    if (lm) (lm.material as THREE.MeshBasicMaterial).color.setRGB(1.35 * dimK, 0.72 * dimK, 0.2 * dimK);
  });
  return (
    <>
      <instancedMesh ref={posts} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.16, 0.66, 0.16]} />
        <meshStandardMaterial roughness={0.42} metalness={0.72} color="#9aa4b0" envMapIntensity={0.9} />
      </instancedMesh>
      <instancedMesh ref={rails} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.1, 0.28, 4.15]} />
        <meshStandardMaterial roughness={0.38} metalness={0.78} color="#d5dde8" envMapIntensity={1.0} />
      </instancedMesh>
      <instancedMesh ref={leds} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.035, 0.03, 4.05]} />
        <meshBasicMaterial color="#ffb040" toneMapped={false} />
      </instancedMesh>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Checkpoint arch                                                     */
/* ------------------------------------------------------------------ */

function CheckpointArch() {
  const group = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    if (sim.status !== "play") {
      g.visible = false;
      return;
    }
    const s = sim.nextCp;
    const z = sim.distance - s;
    g.visible = z < 34 && z > -236;
    g.position.set(roadOffset(s), roadLift(s), z);
    g.rotation.y = roadYaw(s);
  });
  const span = (ROAD_HALF + 1.15) * 2;
  return (
    <group ref={group} visible={false}>
      <ArchGate span={span} night={0.4} />
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* World root                                                          */
/* ------------------------------------------------------------------ */

export function World() {
  const { scene, gl } = useThree();
  const blend = useMemo(() => createBlend(), []);
  const real = useRealAssets();
  const level = useGfxLevel();
  const prof = gfxProfile(level);

  /* 실사 CC0 에셋(HDRI·PBR 텍스처) 비동기 프리로드 — 로컬 번들 */
  useEffect(() => {
    void preloadRealAssets(gl);
  }, [gl]);

  /* 3. PBR: 실사 HDRI PMREM 환경맵(로딩 전에는 절차적 PMREM)을 씬 전체에 적용 */
  useEffect(() => {
    const env = real.envMap ?? getEnvMap(gl);
    scene.environment = env;
    scene.environmentIntensity = real.envMap ? 0.2 : 0.9;
    return () => {
      scene.environment = null;
    };
  }, [scene, gl, real.envMap]);

  useFrame((_, delta) => {
    updateBlend(blend, sim.theme, Math.min(delta, 0.05));
    const f = sim.feverMix;
    const z = dimMix();
    if (f > 0.002) {
      /* v3 restraint: only a gentle warm rim on the horizon — the road and traffic keep their contrast */
      tmpColor.set("#ff6a2a");
      blend.fog.lerp(tmpColor, f * 0.1);
      tmpColor.set("#ffb23a");
      blend.skyHorizon.lerp(tmpColor, f * 0.14);
      tmpColor.set("#ff4a6a");
      blend.skyMid.lerp(tmpColor, f * 0.06);
      tmpColor.set("#ff8a3a");
      blend.hemiGround.lerp(tmpColor, f * 0.12);
    }
    if (z > 0.002) {
      /* zero zone: the whole horizon closes into a dark tunnel — road + traffic stay lit */
      blend.fog.lerp(ZERO_DARK, z * 0.86);
      blend.fogNear = THREE.MathUtils.lerp(blend.fogNear, 12, z);
      blend.fogFar = THREE.MathUtils.lerp(blend.fogFar, 168, z);
    }
    /* v5 beyond-max escalation: omega purple/magenta black-hole sky → infinity gold/white flash → god aurora prism */
    const om = Math.max(0, Math.min(1, sim.omegaMix));
    const inf = Math.max(0, Math.min(1, sim.infinityMix));
    const gd = Math.max(0, Math.min(1, sim.godMix));
    const pal = stagePalette(sim.stage);
    if (om > 0.002) {
      blend.skyTop.lerp(tmpColor.set("#14002f"), om * 0.8);
      blend.skyMid.lerp(tmpColor.set("#4e12c2"), om * 0.9);
      blend.skyHorizon.lerp(tmpColor.set("#ff2bd6"), om * 0.8);
      blend.fog.lerp(tmpColor.set("#17042f"), om * 0.5);
      blend.hemiGround.lerp(tmpColor.set("#2c0a55"), om * 0.6);
      blend.cloudOpacity *= 1 - om * 0.7;
    }
    if (inf > 0.002) {
      blend.skyTop.lerp(tmpColor.set("#2b1c00"), inf * 0.7);
      blend.skyMid.lerp(tmpColor.set("#9a6218"), inf * 0.7);
      blend.skyHorizon.lerp(tmpColor.set("#ffe9a0"), inf * 0.65);
      blend.fog.lerp(tmpColor.set("#2b1d05"), inf * 0.46);
      blend.hemiGround.lerp(tmpColor.set("#6a4810"), inf * 0.5);
      blend.cloudOpacity *= 1 - inf * 0.5;
    }
    if (gd > 0.002) {
      blend.skyTop.lerp(tmpColor.set(pal.main).multiplyScalar(0.55), gd * 0.6);
      blend.skyMid.lerp(tmpColor.set(pal.alt).multiplyScalar(0.5), gd * 0.6);
      blend.skyHorizon.lerp(tmpColor.set(pal.alt).multiplyScalar(0.8), gd * 0.4);
      blend.fog.lerp(tmpColor.set(pal.main).multiplyScalar(0.35), gd * 0.16);
      blend.cloudOpacity *= 1 - gd * 0.4;
    }
    /* 라이브 값 공유(도시 발광·반사·날씨) */
    themeLive.night = Math.max(0, Math.min(1, blend.night));
    themeLive.wetness = 1 - z * 0.75;
    sharedUniforms.uNight.value = blend.night;
    fxState.night = blend.night;
    void zeroMix;
  });

  return (
    <>
      <Atmosphere blend={blend} />
      <Lights blend={blend} shadows={prof.shadows} />
      <SkyDome blend={blend} />
      <Clouds blend={blend} />
      <CityGround />
      <WetRoad />
      <ZeroZoneRails />
      <Curbs />
      <GuardRails />
      <City lampLights={level === "high" ? 3 : level === "balanced" ? 1 : 0} />
      <CheckpointArch />
    </>
  );
}

export { CHECKPOINT_GAP };
