import { useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import {
  ROAD_HALF,
  CHECKPOINT_GAP,
  roadLift,
  roadOffset,
  roadYaw,
  sim,
} from "@/game/sim";
import { THEMES, softGlowTexture, sunGlowTexture, toonGradient, toonMaterial } from "@/game/theme3d";
import { stagePalette } from "@/game/difficulty";
import {
  ArchGate,
  CloudPuff,
  HotelBuilding,
  PalmTree,
  Parasol,
  Sailboat,
  ShopBuilding,
  StreetLamp,
  hotelLitRef,
} from "@/game/models";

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
const tmpColor2 = new THREE.Color();
const ZERO_DARK = new THREE.Color("#03040c");

function zeroMix() {
  return Math.max(0, Math.min(1, sim.zeroMix));
}
/** Combined surrounding dimness: darkMix ramps dering combo 3→6, zeroMix takes over to full black */
function dimMix() {
  return Math.max(0, Math.min(1, Math.max(sim.darkMix * 0.92, sim.zeroMix)));
}
/** Smooth fade of roadside props as the zero zone takes over. */
function zeroFade() {
  return 1 - THREE.MathUtils.smoothstep(dimMix(), 0.12, 0.82);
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
/* Road texture (procedural canvas)                                    */
/* ------------------------------------------------------------------ */

const ROAD_TILE = 12; // metres per vertical tile

function makeRoadTexture() {
  const w = 512;
  const h = 512;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    /* v4 vivid cartoon asphalt: cleaner blue-grey block colour, less noise */
    g.fillStyle = "#4a5366";
    g.fillRect(0, 0, w, h);
    // rough brush sweeps (ink-wash asphalt) — softened for a calmer road surface
    for (let i = 0; i < 16; i++) {
      const y0 = Math.random() * h;
      const x0 = Math.random() * w;
      const len = 40 + Math.random() * 150;
      const th = 6 + Math.random() * 22;
      const dark = Math.random() < 0.55;
      g.strokeStyle = dark
        ? `rgba(20,24,36,${0.05 + Math.random() * 0.06})`
        : `rgba(170,186,214,${0.04 + Math.random() * 0.05})`;
      g.lineWidth = th;
      g.lineCap = "round";
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo(x0 + len * 0.5, y0 + (Math.random() - 0.5) * 30, x0 + len, y0 + (Math.random() - 0.5) * 16);
      g.stroke();
    }
    // asphalt speckle
    for (let i = 0; i < 1200; i++) {
      const shade = 60 + Math.floor(Math.random() * 70);
      g.fillStyle = `rgba(${shade},${shade + 4},${shade + 12},${0.08 + Math.random() * 0.1})`;
      const x = Math.random() * w;
      const y = Math.random() * h;
      const s = 1 + Math.random() * 2.4;
      g.fillRect(x, y, s, s);
    }
    // halftone dot clusters in the shadows (v3: intensity cut to <50% of v2)
    for (let i = 0; i < 520; i++) {
      const x = Math.random() * w;
      const y = Math.random() * h;
      const edge = Math.min(x, w - x) / w;
      const r = 0.7 + Math.random() * 1.4 + (0.2 - Math.min(0.2, edge)) * 5;
      g.fillStyle = `rgba(12,13,18,${0.05 + Math.random() * 0.08})`;
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
    // ink scratches (subtle)
    g.strokeStyle = "rgba(10,11,15,0.16)";
    for (let i = 0; i < 18; i++) {
      g.lineWidth = 0.8 + Math.random() * 1.2;
      const x0 = Math.random() * w;
      const y0 = Math.random() * h;
      g.beginPath();
      g.moveTo(x0, y0);
      g.lineTo(x0 + (Math.random() - 0.5) * 60, y0 + 14 + Math.random() * 46);
      g.stroke();
    }
    // faint darker tire tracks along each lane center
    const half = ROAD_HALF;
    const toU = (x: number) => ((x + half) / (2 * half)) * w;
    for (let lane = -2; lane <= 2; lane++) {
      for (const off of [-0.55, 0.55]) {
        const u = toU(lane * 2.45 + off);
        const grad = g.createLinearGradient(u - 18, 0, u + 18, 0);
        grad.addColorStop(0, "rgba(0,0,0,0)");
        grad.addColorStop(0.5, "rgba(18,20,24,0.3)");
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fillRect(u - 18, 0, 36, h);
      }
    }
    /* v5 center fix: lane dividers are FLAT, thin painted dashes in the asphalt texture only.
       v4 stacked 7px brush rows with per-row wobble, which read as raised white slats / a
       "ladder" running down the middle of the road. Keep them 4px crisp, no wobble, no 3D bars. */
    const dashH = h * 0.24;
    const dashGap = h * 0.26;
    for (const bx of [-1.5 * 2.45, -0.5 * 2.45, 0.5 * 2.45, 1.5 * 2.45]) {
      const u = Math.round(toU(bx));
      g.fillStyle = "rgba(236,242,250,0.72)";
      for (let y = 0; y < h; y += dashH + dashGap) {
        /* one flat rounded dash per tile — ~0.11 m wide, 2.9 m long */
        g.fillRect(u - 2, y, 4, dashH);
        g.fillRect(u - 1, y - 1, 2, dashH + 2);
      }
    }
    // solid yellow edge lines at ±2.5 lanes (flat paint, 6px)
    g.fillStyle = "rgba(255,216,74,0.92)";
    for (const bx of [-2.5 * 2.45, 2.5 * 2.45]) {
      const u = Math.round(toU(bx));
      g.fillRect(u - 3, 0, 6, h);
    }
    // bold ink gutters along the road shoulders only — no cross-road seams at tile borders
    g.fillStyle = "#0d0e13";
    g.fillRect(0, 0, 7, h);
    g.fillRect(w - 7, 0, 7, h);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

let _halftoneTex: THREE.CanvasTexture | null = null;
function halftoneTexture() {
  if (_halftoneTex) return _halftoneTex;
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#f6f6f6";
    g.fillRect(0, 0, s, s);
    // halftone dots + light hatch strokes (v3: much gentler terrain texture)
    for (let y = 16; y < s; y += 32) {
      for (let x = (y / 32) % 2 === 0 ? 16 : 32; x < s; x += 32) {
        g.fillStyle = "rgba(90,95,105,0.16)";
        g.beginPath();
        g.arc(x, y, 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }
    g.strokeStyle = "rgba(60,64,72,0.12)";
    for (let i = 0; i < 7; i++) {
      g.lineWidth = 0.8 + Math.random() * 1.2;
      const x = Math.random() * s;
      const y = Math.random() * s;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (Math.random() - 0.5) * 26, y + (Math.random() - 0.5) * 26);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 2;
  _halftoneTex = tex;
  return tex;
}

/* ------------------------------------------------------------------ */
/* Sky dome + sun + clouds + fog + lights                              */
/* ------------------------------------------------------------------ */

function SkyDome({ blend }: { blend: Blend }) {
  const { camera } = useThree();
  const mesh = useRef<THREE.Mesh>(null);
  const uniforms = useMemo(
    () => ({
      uTop: { value: new THREE.Color(THEMES[0]!.skyTop) },
      uMid: { value: new THREE.Color(THEMES[0]!.skyMid) },
      uHorizon: { value: new THREE.Color(THEMES[0]!.skyHorizon) },
      uSun: { value: new THREE.Color("#fff6cf") },
      uSunDir: { value: new THREE.Vector3(-0.32, 0.14, -1).normalize() },
      uNight: { value: 0 },
      uTime: { value: 0 },
      /* v5 beyond-max tiers */
      uOmega: { value: 0 },
      uInfinity: { value: 0 },
      uGod: { value: 0 },
      uMilestone: { value: 0 },
      uMain: { value: new THREE.Color("#b026ff") },
      uAlt: { value: new THREE.Color("#ff2bd6") },
    }),
    [],
  );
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
          varying vec3 vDir;

          float hash(vec2 p) {
            return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
          }
          void main() {
            vec3 d = normalize(vDir);
            float h = clamp(d.y, -1.0, 1.0);
            vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.3, h));
            col = mix(col, uTop, smoothstep(0.24, 0.9, h));
            col = mix(col, uHorizon * 0.8, smoothstep(0.0, -0.2, h));
            float sd = max(dot(d, normalize(uSunDir)), 0.0);
            col += uSun * pow(sd, 520.0) * 1.1;
            col += uSun * pow(sd, 14.0) * 0.17;
            col += uSun * pow(sd, 3.0) * 0.045;
            if (uNight > 0.01) {
              vec2 uv = d.xz / max(0.18, d.y + 0.4) * 7.0;
              float s = hash(floor(uv * 14.0));
              float tw = 0.65 + 0.35 * sin(uTime * 3.0 + s * 50.0);
              float star = step(0.9962, s) * smoothstep(0.04, 0.4, d.y) * tw;
              col += vec3(0.92, 0.96, 1.0) * star * uNight * 1.5;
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
    uniforms.uSun.value.copy(blend.sun).multiplyScalar(1 - z * 0.8);
    uniforms.uNight.value = Math.max(blend.night, z);
    uniforms.uOmega.value = Math.max(0, Math.min(1, sim.omegaMix));
    uniforms.uInfinity.value = Math.max(0, Math.min(1, sim.infinityMix));
    uniforms.uGod.value = Math.max(0, Math.min(1, sim.godMix));
    uniforms.uMilestone.value = Math.max(0, Math.min(1, sim.milestonePulse));
    uniforms.uMain.value.set(pal.main);
    uniforms.uAlt.value.set(pal.alt);
  });
  return (
    <mesh ref={mesh} material={material} renderOrder={-10} frustumCulled={false}>
      <sphereGeometry args={[520, 32, 18]} />
    </mesh>
  );
}

function SunSprite({ blend }: { blend: Blend }) {
  const { camera } = useThree();
  const sprite = useRef<THREE.Sprite>(null);
  const dir = useMemo(() => new THREE.Vector3(-0.32, 0.14, -1).normalize(), []);
  const pos = useMemo(() => new THREE.Vector3(), []);
  const material = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: sunGlowTexture(),
        color: "#ffd98a",
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        depthTest: false,
        fog: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  useFrame(() => {
    const s = sprite.current;
    if (!s) return;
    pos.copy(camera.position).addScaledVector(dir, 440);
    s.position.copy(pos);
    const size = THREE.MathUtils.lerp(128, 104, blend.night) * (1 - dimMix() * 0.7);
    s.scale.set(size, size, 1);
    material.color.copy(blend.sunGlow);
    material.opacity = THREE.MathUtils.lerp(0.52, 0.44, blend.night) * (1 - dimMix());
  });
  return <sprite ref={sprite} material={material} renderOrder={-9} />;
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
        y: 34 + hash1(i * 5.7) * 58,
        z: -230 - hash1(i * 7.3) * 190,
        scale: 1.1 + hash1(i * 2.9) * 1.7,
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

function Lights({ blend }: { blend: Blend }) {
  const hemi = useRef<THREE.HemisphereLight>(null);
  const dir = useRef<THREE.DirectionalLight>(null);
  const target = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    if (hemi.current) {
      hemi.current.color.copy(blend.hemiSky);
      hemi.current.groundColor.copy(blend.hemiGround);
      /* zero zone: slightly moodier scene light — traffic & hero stay readable */
      hemi.current.intensity = blend.hemiIntensity * (1 - dimMix() * 0.3);
    }
    if (dir.current) {
      dir.current.color.copy(blend.dirColor);
      dir.current.intensity = blend.dirIntensity * (1 - dimMix() * 0.22);
    }
  });
  return (
    <>
      <primitive object={target} position={[0, 0, -18]} />
      <hemisphereLight ref={hemi} args={["#d6efff", "#b79a6c", 1.15]} />
      <ambientLight intensity={0.25} color="#ffffff" />
      <directionalLight
        ref={dir}
        castShadow
        position={[-26, 46, 22]}
        intensity={2.5}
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
/* Sea                                                                 */
/* ------------------------------------------------------------------ */

function Sea({ blend }: { blend: Blend }) {
  const { camera } = useThree();
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(THEMES[0]!.seaDeep) },
      uShallow: { value: new THREE.Color(THEMES[0]!.seaShallow) },
      uFoam: { value: new THREE.Color(THEMES[0]!.foam) },
      uFog: { value: new THREE.Color(THEMES[0]!.fog) },
      uFogNear: { value: THEMES[0]!.fogNear },
      uFogFar: { value: THEMES[0]!.fogFar },
      uSun: { value: new THREE.Color(THEMES[0]!.sunGlow) },
      uNight: { value: 0 },
    }),
    [],
  );
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        uniforms,
        fog: false,
        vertexShader: `
          uniform float uTime;
          varying vec3 vWorld;
          void main() {
            vec3 p = position;
            float wave = sin(p.x * 0.11 + uTime * 1.1) * 0.2 + sin(p.y * 0.16 - uTime * 0.85) * 0.16;
            p.z += wave;
            vWorld = (modelMatrix * vec4(p, 1.0)).xyz;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uDeep;
          uniform vec3 uShallow;
          uniform vec3 uFoam;
          uniform vec3 uFog;
          uniform float uFogNear;
          uniform float uFogFar;
          uniform vec3 uSun;
          uniform float uNight;
          varying vec3 vWorld;

          void main() {
            vec2 p = vWorld.xz;
            float w1 = sin(p.x * 0.16 + p.y * 0.06 + uTime * 1.15);
            float w2 = sin(p.x * 0.07 - p.y * 0.2 + uTime * 0.8);
            float w3 = sin((p.x + p.y) * 0.33 + uTime * 1.7);
            float w = (w1 + w2 + w3) / 3.0;
            // 4-band cel shading
            float band = floor(clamp(w * 0.5 + 0.5, 0.0, 0.999) * 4.0) / 3.0;
            vec3 col = mix(uDeep, uShallow, 0.12 + band * 0.78);
            // halftone dots in the shadow bands (softened: 18% strength)
            vec2 hp = fract(vWorld.xz * 0.85) - 0.5;
            float dots = smoothstep(0.36, 0.24, length(hp));
            col = mix(col, col * 0.84, dots * (1.0 - band) * 0.2);
            float crest = smoothstep(0.6, 0.98, w);
            // faint ink line tracing the wave crests
            float inkLine = smoothstep(0.76, 0.8, w) * (1.0 - smoothstep(0.8, 0.86, w));
            float glint = pow(max(0.0, sin(p.x * 2.1 + uTime * 2.2) * sin(p.y * 1.7 - uTime * 1.9)), 6.0);
            col += uSun * glint * (0.28 + uNight * 0.1);
            col = mix(col, uFoam, crest * 0.4 + glint * 0.22);
            col = mix(col, uDeep * 0.55, inkLine * 0.28);
            float dist = length(vWorld - cameraPosition);
            float f = smoothstep(uFogNear, uFogFar, dist);
            col = mix(col, uFog, f);
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      }),
    [uniforms],
  );
  void camera;
  useFrame((_, delta) => {
    uniforms.uTime.value += Math.min(delta, 0.05);
    const z = dimMix();
    uniforms.uDeep.value.copy(blend.seaDeep).lerp(ZERO_DARK, z * 0.985);
    uniforms.uShallow.value.copy(blend.seaShallow).lerp(tmpColor.set("#1a0c2a"), z * 0.96);
    uniforms.uFoam.value.copy(blend.foam).lerp(tmpColor.set("#401a3a"), z * 0.92);
    uniforms.uFog.value.copy(blend.fog);
    uniforms.uFogNear.value = blend.fogNear;
    uniforms.uFogFar.value = blend.fogFar;
    uniforms.uSun.value.copy(blend.sunGlow).multiplyScalar(1 - z * 0.85);
    uniforms.uNight.value = Math.max(blend.night, z);
    const pal = stagePalette(sim.stage);
    const tierMix = Math.max(sim.omegaMix, sim.infinityMix, sim.godMix);
    if (tierMix > 0.002) {
      uniforms.uShallow.value.lerp(tmpColor.set(pal.main), Math.min(1, tierMix) * 0.3);
      uniforms.uFoam.value.lerp(tmpColor.set(pal.alt), Math.min(1, tierMix) * 0.45);
      uniforms.uDeep.value.lerp(tmpColor.set(pal.main).multiplyScalar(0.25), Math.min(1, tierMix) * 0.4);
    }
  });
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[320, -0.08, -360]} material={material} frustumCulled={false}>
      <planeGeometry args={[640, 900, 24, 24]} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/* Road ribbon + terrain ribbons                                       */
/* ------------------------------------------------------------------ */

const ROAD_ROWS = 96;
const Z_NEAR = 36;
const Z_FAR = -252;
const ROW_STEP = (Z_NEAR - Z_FAR) / (ROAD_ROWS - 1);

/**
 * Distance fade for recycled roadside objects (v4-fix):
 * fade IN across the foggy far zone, fade OUT only behind the camera so nothing
 * ever pops in or gets clipped while still inside the viewport.
 */
function propFade(z: number, far = -250, farIn = -150, nearOut = 24, nearGone = 40) {
  const inK = THREE.MathUtils.smoothstep(z, far, farIn); // 0 far → 1 closer
  const outK = 1 - THREE.MathUtils.smoothstep(z, nearOut, nearGone); // 1 until nearOut → 0 behind camera
  return inK * outK;
}

function RoadRibbon() {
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
  const material = useMemo(() => toonMaterial({ map: makeRoadTexture() }), []);
  const mesh = useRef<THREE.Mesh>(null);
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
    const f = sim.feverMix;
    const z = dimMix();
    const pal = stagePalette(sim.stage);
    /* fever = warm amber; stage 3+ = stage-coloured ember; zero zone = crimson underglow */
    if (f > 0.002) {
      material.emissive.setRGB(1, 0.34, 0.06);
      material.emissiveIntensity = f * 0.09;
    } else if (z > 0.002) {
      tmpColor2.set(pal.main);
      material.emissive.setRGB(tmpColor2.r, tmpColor2.g, tmpColor2.b);
      material.emissiveIntensity = z * 0.14;
    } else {
      material.emissiveIntensity = 0;
    }
    material.color.setRGB(1 + f * 0.035 + z * 0.08, 1 - f * 0.005 + z * 0.02, 1 - f * 0.035 + z * 0.02);
  });
  return <mesh ref={mesh} geometry={geometry} material={material} receiveShadow frustumCulled={false} />;
}

/* ------------------------------------------------------------------ */
/* Zero-zone road edge glow strips (stage 3+ subtle, stage 6+ blazing)  */
/* ------------------------------------------------------------------ */

function ZeroZoneRails() {
  const STRIP_W = 0.24;
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    /* 2 strips × ROAD_ROWS × 2 verts */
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

type TerrainSpec = {
  columns: { dx: number; shade: number }[];
  ys: (L: number, idx: number, dx: number) => number;
};

function makeTerrainGeometry(spec: TerrainSpec) {
  const geo = new THREE.BufferGeometry();
  const cols = spec.columns.length;
  const positions = new Float32Array(ROAD_ROWS * cols * 3);
  const colors = new Float32Array(ROAD_ROWS * cols * 3);
  const uvs = new Float32Array(ROAD_ROWS * cols * 2);
  const normals = new Float32Array(ROAD_ROWS * cols * 3);
  for (let i = 0; i < ROAD_ROWS * cols; i++) normals[i * 3 + 1] = 1;
  const indices: number[] = [];
  for (let i = 0; i < ROAD_ROWS - 1; i++) {
    for (let c = 0; c < cols - 1; c++) {
      const a = i * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, b, d, b, e, d);
    }
  }
  spec.columns.forEach((col, c) => {
    for (let i = 0; i < ROAD_ROWS; i++) {
      const o = (i * cols + c) * 3;
      const shade = col.shade;
      colors[o] = shade;
      colors[o + 1] = shade;
      colors[o + 2] = shade;
    }
  });
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function updateTerrain(geo: THREE.BufferGeometry, spec: TerrainSpec) {
  const cols = spec.columns.length;
  const pos = geo.getAttribute("position") as THREE.BufferAttribute;
  const uv = geo.getAttribute("uv") as THREE.BufferAttribute;
  const pa = pos.array as Float32Array;
  const ua = uv.array as Float32Array;
  for (let i = 0; i < ROAD_ROWS; i++) {
    const z = Z_NEAR - i * ROW_STEP;
    const s = sim.distance - z;
    const cx = roadOffset(s);
    const L = roadLift(s);
    for (let c = 0; c < cols; c++) {
      const col = spec.columns[c]!;
      const o = (i * cols + c) * 3;
      pa[o] = cx + col.dx;
      pa[o + 1] = spec.ys(L, c, col.dx);
      pa[o + 2] = z;
      const uo = (i * cols + c) * 2;
      ua[uo] = c * 1.5;
      ua[uo + 1] = s / 14;
    }
  }
  pos.needsUpdate = true;
  uv.needsUpdate = true;
}

function TerrainRibbon({ spec, color }: { spec: TerrainSpec; color: THREE.Color }) {
  const geometry = useMemo(() => makeTerrainGeometry(spec), [spec]);
  const material = useMemo(
    () =>
      toonMaterial({
        vertexColors: true,
        map: halftoneTexture(),
      }),
    [],
  );
  useFrame(() => {
    updateTerrain(geometry, spec);
    /* zero zone: grass / sand fall into darkness (pow curve beats the bright toon light lift) */
    const zk = dimMix();
    material.color.copy(color).multiplyScalar(Math.pow(1 - zk * 0.99, 1.8));
    const f = sim.feverMix;
    material.emissive.setRGB(1, 0.32, 0.06);
    material.emissiveIntensity = f * 0.07 * (1 - zk);
  });
  return <mesh geometry={geometry} material={material} receiveShadow frustumCulled={false} />;
}

function Terrains({ blend }: { blend: Blend }) {
  const leftSpec = useMemo<TerrainSpec>(
    () => ({
      columns: [
        { dx: -(ROAD_HALF + 130), shade: 0.72 },
        { dx: -(ROAD_HALF + 38), shade: 0.9 },
        { dx: -ROAD_HALF, shade: 1.0 },
      ],
      ys: (L, idx) => {
        if (idx === 0) return L * 0.55 - 0.9;
        if (idx === 1) return L - 0.28;
        return L - 0.05;
      },
    }),
    [],
  );
  const rightSpec = useMemo<TerrainSpec>(
    () => ({
      columns: [
        { dx: ROAD_HALF, shade: 1.0 },
        { dx: ROAD_HALF + 10, shade: 0.94 },
        { dx: ROAD_HALF + 26, shade: 0.8 },
        { dx: ROAD_HALF + 60, shade: 0.68 },
      ],
      ys: (L, idx) => {
        if (idx === 0) return L - 0.08;
        if (idx === 1) return L * 0.45 - 0.12;
        if (idx === 2) return -0.25;
        return -1.4;
      },
    }),
    [],
  );
  const leftColor = useRef(new THREE.Color(THEMES[0]!.grass));
  const rightColor = useRef(new THREE.Color(THEMES[0]!.sand));
  useFrame(() => {
    leftColor.current.copy(blend.grass);
    rightColor.current.copy(blend.sand);
  });
  return (
    <>
      <TerrainRibbon spec={leftSpec} color={leftColor.current} />
      <TerrainRibbon spec={rightSpec} color={rightColor.current} />
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Curbs + guardrails (instanced)                                      */
/* ------------------------------------------------------------------ */

function Curbs() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const spacing = 2.4;
  /* cover from behind the camera (+40m) to the far fog (~-256m) */
  const perSide = 126;
  const count = perSide * 2;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colRed = useMemo(() => new THREE.Color("#e5322c"), []);
  const colWhite = useMemo(() => new THREE.Color("#f4f6f8"), []);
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
        mesh.setColorAt(idx, ((k % 2) + 2) % 2 === 0 ? colRed : colWhite);
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    /* zero zone: curbs sink into darkness (instance colours are multiplied by the material colour) */
    (mesh.material as THREE.MeshToonMaterial).color.setScalar(1 - dimMix() * 0.82);
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} frustumCulled={false}>
      <boxGeometry args={[0.4, 0.3, 2.05]} />
      <meshToonMaterial gradientMap={toonGradient()} />
    </instancedMesh>
  );
}

function GuardRails() {
  const posts = useRef<THREE.InstancedMesh>(null);
  const rails = useRef<THREE.InstancedMesh>(null);
  const spacing = 4;
  /* from behind the camera (+44m) to the far fog (~-268m) */
  const perSide = 80;
  const count = perSide * 2;
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const pm = posts.current;
    const rm = rails.current;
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
      }
    }
    pm.instanceMatrix.needsUpdate = true;
    rm.instanceMatrix.needsUpdate = true;
    const dimK = 1 - dimMix() * 0.92;
    (pm.material as THREE.MeshToonMaterial).color.setRGB(0.78 * dimK, 0.82 * dimK, 0.85 * dimK);
    (rm.material as THREE.MeshToonMaterial).color.setRGB(0.93 * dimK, 0.95 * dimK, 0.96 * dimK);
  });
  return (
    <>
      <instancedMesh ref={posts} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.16, 0.66, 0.16]} />
        <meshToonMaterial gradientMap={toonGradient()} color="#c7d0d8" />
      </instancedMesh>
      <instancedMesh ref={rails} args={[undefined, undefined, count]} frustumCulled={false}>
        <boxGeometry args={[0.1, 0.28, 4.15]} />
        <meshToonMaterial gradientMap={toonGradient()} color="#eef2f6" />
      </instancedMesh>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Roadside props                                                      */
/* ------------------------------------------------------------------ */

function Roadside({ blend }: { blend: Blend }) {
  const palmCount = 18;
  const paraCount = 12;
  const shopCount = 8;
  const hotelCount = 5;
  const lampCount = 13;

  const palmRefs = useRef<(THREE.Group | null)[]>([]);
  const paraRefs = useRef<(THREE.Group | null)[]>([]);
  const shopRefs = useRef<(THREE.Group | null)[]>([]);
  const hotelRefs = useRef<(THREE.Group | null)[]>([]);
  const lampRefs = useRef<(THREE.Group | null)[]>([]);

  const lampGlowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#fff2c2", toneMapped: false }), []);
  const haloMat = useMemo(
    () =>
      new THREE.SpriteMaterial({
        map: softGlowTexture(),
        color: "#ffe6a0",
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );

  const paraColors = ["#e07a90", "#4aa3d8", "#e8c24a", "#4dbb8c", "#e8964a", "#9a7ad8", "#e07a90"];

  useFrame(() => {
    lampGlowMat.color.copy(blend.lampGlow);
    haloMat.color.copy(blend.lampGlow);
    haloMat.opacity = 0.08 + blend.night * 0.85;
    hotelLitRef.value = blend.night;
    void blend.windowLight;
    /* zero zone: buildings, palms, parasols, lamps shrink away — only the road & cars remain */
    const zeroFadeK = zeroFade();

    /* palms — recycled far beyond the fog and faded in/out by distance (never pop in view) */
    const pSpace = 17;
    const pBase = Math.floor((sim.distance + 246) / pSpace);
    for (let i = 0; i < palmCount; i++) {
      const g = palmRefs.current[i];
      if (!g) continue;
      const k = pBase - i;
      const s = k * pSpace + hash1(k * 1.37) * 5;
      const z = sim.distance - s;
      const fade = propFade(z, -252, -150, 24, 40) * zeroFadeK;
      if (fade < 0.02) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const L = roadLift(s);
      const right = hash1(k * 3.11) > 0.32;
      let x: number;
      let y: number;
      if (right) {
        const dx = 3.4 + hash1(k * 5.7) * 7;
        x = roadOffset(s) + ROAD_HALF + dx;
        y = beachY(dx, L);
      } else {
        const dx = 4.2 + hash1(k * 5.7) * 5;
        x = roadOffset(s) - ROAD_HALF - dx;
        y = leftY(dx, L) - 0.15;
      }
      g.position.set(x, y, z);
      const sc = (0.85 + hash1(k * 7.9) * 0.55) * fade;
      g.scale.set(sc * (right ? 1 : -1), sc, sc);
      g.rotation.y = roadYaw(s) + hash1(k * 2.3) * 1.2;
    }

    /* parasols on the beach */
    const paraSpace = 21;
    const paraBase = Math.floor((sim.distance + 214) / paraSpace);
    for (let i = 0; i < paraCount; i++) {
      const g = paraRefs.current[i];
      if (!g) continue;
      const k = paraBase - i;
      const s = k * paraSpace + hash1(k * 4.7) * 8;
      const z = sim.distance - s;
      const fade = propFade(z, -218, -140, 24, 40) * zeroFadeK;
      if (fade < 0.02) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const dx = 5.5 + hash1(k * 6.1) * 9;
      const L = roadLift(s);
      g.position.set(roadOffset(s) + ROAD_HALF + dx, beachY(dx, L) + 0.02, z);
      g.rotation.y = hash1(k * 9.1) * 6;
      g.scale.setScalar(fade);
    }

    /* shops on the land side */
    const shopSpace = 36;
    const shopBase = Math.floor((sim.distance + 256) / shopSpace);
    for (let i = 0; i < shopCount; i++) {
      const g = shopRefs.current[i];
      if (!g) continue;
      const k = shopBase - i;
      const s = k * shopSpace + hash1(k * 2.9) * 10;
      const z = sim.distance - s;
      const fade = propFade(z, -258, -150, 26, 42) * zeroFadeK;
      if (fade < 0.02) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const dx = 10 + hash1(k * 4.3) * 6;
      const L = roadLift(s);
      g.position.set(roadOffset(s) - ROAD_HALF - dx, leftY(dx, L) + 0.28, z);
      g.rotation.y = -Math.PI / 2 + roadYaw(s) * 0.6;
      g.scale.setScalar(fade);
    }

    /* hotels behind the shops */
    const hotelSpace = 66;
    const hotelBase = Math.floor((sim.distance + 262) / hotelSpace);
    for (let i = 0; i < hotelCount; i++) {
      const g = hotelRefs.current[i];
      if (!g) continue;
      const k = hotelBase - i;
      const s = k * hotelSpace + hash1(k * 3.7) * 14;
      const z = sim.distance - s;
      const fade = propFade(z, -264, -150, 28, 44) * zeroFadeK;
      if (fade < 0.02) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const dx = 26 + hash1(k * 5.1) * 10;
      const L = roadLift(s);
      g.position.set(roadOffset(s) - ROAD_HALF - dx, leftY(dx, L) + 0.4, z);
      g.rotation.y = -Math.PI / 2 + (hash1(k * 7.7) - 0.5) * 0.3;
      g.scale.setScalar(fade);
    }

    /* street lamps: left every 24m, right offset 12m — from behind the camera to the far fog */
    const lampSpace = 24;
    const lampBase = Math.floor((sim.distance - 44) / lampSpace);
    for (let i = 0; i < lampCount; i++) {
      const g = lampRefs.current[i];
      if (!g) continue;
      const leftSide = i % 2 === 0;
      const k = lampBase + i;
      const s = k * lampSpace + (leftSide ? 0 : lampSpace * 0.5);
      const z = sim.distance - s;
      const fade = propFade(z, -268, -150, 26, 42) * zeroFadeK;
      if (fade < 0.02) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const L = roadLift(s);
      if (leftSide) {
        g.position.set(roadOffset(s) - ROAD_HALF - 1.3, L - 0.05, z);
      } else {
        g.position.set(roadOffset(s) + ROAD_HALF + 1.3, beachY(1.3, L) + 0.02, z);
      }
      g.rotation.y = roadYaw(s);
      g.scale.setScalar(fade);
    }
  });

  return (
    <>
      {Array.from({ length: palmCount }, (_, i) => (
        <group
          key={`palm-${i}`}
          ref={(g) => {
            palmRefs.current[i] = g;
          }}
          visible={false}
        >
          <PalmTree scale={1} tone={i % 3} />
        </group>
      ))}
      {Array.from({ length: paraCount }, (_, i) => (
        <group
          key={`para-${i}`}
          ref={(g) => {
            paraRefs.current[i] = g;
          }}
          visible={false}
        >
          <Parasol color={paraColors[i % paraColors.length] ?? "#ff5a7a"} />
        </group>
      ))}
      {Array.from({ length: shopCount }, (_, i) => (
        <group
          key={`shop-${i}`}
          ref={(g) => {
            shopRefs.current[i] = g;
          }}
          visible={false}
        >
          <ShopBuilding variant={i} />
        </group>
      ))}
      {Array.from({ length: hotelCount }, (_, i) => (
        <group
          key={`hotel-${i}`}
          ref={(g) => {
            hotelRefs.current[i] = g;
          }}
          visible={false}
        >
          <HotelBuilding variant={i} />
        </group>
      ))}
      {Array.from({ length: lampCount }, (_, i) => (
        <group
          key={`lamp-${i}`}
          ref={(g) => {
            lampRefs.current[i] = g;
          }}
          visible={false}
        >
          <StreetLamp side={i % 2 === 0 ? 1 : -1} glowMat={lampGlowMat} haloMat={haloMat} />
        </group>
      ))}
    </>
  );
}

function leftY(distFromEdge: number, L: number) {
  if (distFromEdge <= 38) return L - 0.05 - (distFromEdge / 38) * 0.23;
  const t = Math.min(1, (distFromEdge - 38) / 92);
  return L - 0.28 + (L * 0.55 - 0.9 - (L - 0.28)) * t;
}

function beachY(distFromEdge: number, L: number) {
  const inner = L - 0.08;
  const mid = L * 0.45 - 0.12;
  if (distFromEdge <= 10) return inner + (mid - inner) * (distFromEdge / 10);
  if (distFromEdge <= 26) return mid + (-0.25 - mid) * ((distFromEdge - 10) / 16);
  const t = Math.min(1, (distFromEdge - 26) / 34);
  return -0.25 + (-1.4 + 0.25) * t;
}

/* ------------------------------------------------------------------ */
/* Checkpoint arch + islands + boats                                   */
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

function Islands({ blend }: { blend: Blend }) {
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#7fa7c9", fog: true }), []);
  const items = useMemo(
    () => [
      { x: -170, z: -430, r: 70, h: 26 },
      { x: -40, z: -470, r: 90, h: 34 },
      { x: 150, z: -460, r: 80, h: 24 },
      { x: 320, z: -400, r: 100, h: 30 },
    ],
    [],
  );
  useFrame(() => {
    mat.color.copy(blend.skyHorizon).lerp(blend.skyMid, 0.55).multiplyScalar(0.86);
    mat.color.lerp(ZERO_DARK, dimMix() * 0.95);
  });
  return (
    <>
      {items.map((it, i) => (
        <mesh key={i} position={[it.x, -0.3, it.z]} material={mat} scale={[1, it.h / it.r, 1]}>
          <coneGeometry args={[it.r, it.r, 7]} />
        </mesh>
      ))}
    </>
  );
}

function Boats({ blend }: { blend: Blend }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  const colors = ["#e5322c", "#2f7df6", "#ffd21a"];
  const spots = useMemo(
    () => [
      { x: 70, z: -70 },
      { x: 120, z: -130 },
      { x: 48, z: -150 },
    ],
    [],
  );
  useFrame(({ clock }) => {
    const z = dimMix();
    refs.current.forEach((g, i) => {
      if (!g) return;
      g.visible = z < 0.6;
      const spot = spots[i];
      if (!spot) return;
      const t = clock.elapsedTime;
      g.position.set(spot.x + Math.sin(t * 0.05 + i) * 8, -0.3 + Math.sin(t * 1.1 + i) * 0.16, spot.z);
      g.rotation.z = Math.sin(t * 0.9 + i) * 0.05;
      g.rotation.y = 0.4 + Math.sin(t * 0.07 + i) * 0.3;
    });
    void blend;
  });
  return (
    <>
      {spots.map((_, i) => (
        <group
          key={i}
          ref={(g) => {
            refs.current[i] = g;
          }}
        >
          <Sailboat color={colors[i] ?? "#e5322c"} />
        </group>
      ))}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* World root                                                          */
/* ------------------------------------------------------------------ */

export function World() {
  const blend = useMemo(() => createBlend(), []);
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
  });
  return (
    <>
      <Atmosphere blend={blend} />
      <Lights blend={blend} />
      <SkyDome blend={blend} />
      <SunSprite blend={blend} />
      <Clouds blend={blend} />
      <Islands blend={blend} />
      <Sea blend={blend} />
      <Boats blend={blend} />
      <Terrains blend={blend} />
      <RoadRibbon />
      <ZeroZoneRails />
      <Curbs />
      <GuardRails />
      <Roadside blend={blend} />
      <CheckpointArch />
    </>
  );
}

export { CHECKPOINT_GAP };
