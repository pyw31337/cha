import { useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { roadLift, roadOffset, sim } from "@/game/sim";
import { fxState, themeLive } from "@/game/fxShared";
import type { GfxLevel } from "@/game/gfx";

/* ------------------------------------------------------------------ */
/* 6. Particle System — 비(Rain) : LineSegments 링버퍼                 */
/* ------------------------------------------------------------------ */

export function Rain({ level }: { level: GfxLevel }) {
  const { camera } = useThree();
  const count = level === "high" ? 1400 : 460;
  const data = useMemo(() => {
    const drop = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      drop[i * 3] = (Math.random() - 0.5) * 64;
      drop[i * 3 + 1] = Math.random() * 26;
      drop[i * 3 + 2] = -62 + Math.random() * 84;
    }
    return drop;
  }, [count]);

  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const positions = new Float32Array(count * 2 * 3);
    const alphas = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      alphas[i * 2] = 1;
      alphas[i * 2 + 1] = 0;
    }
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
    return geo;
  }, [count]);

  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.NormalBlending,
        uniforms: {
          uColor: { value: new THREE.Color("#cfe2ff") },
          uOpacity: { value: 0.42 },
        },
        vertexShader: /* glsl */ `
          attribute float aAlpha;
          varying float vA;
          void main() {
            vA = aAlpha;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vA;
          void main() {
            gl_FragColor = vec4(uColor, vA * uOpacity);
          }
        `,
      }),
    [],
  );

  const acc = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    void acc;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const cam = camera.position;
    const speed = sim.speed;
    const playing = sim.status === "play";
    const boostK = playing && (sim.boost > 0 || sim.rush > 0 || sim.sport > 0 || sim.tank > 0) ? 1 : 0;
    const fall = 27 + speed * 0.06;
    const windX = 1.6 + Math.sin(performance.now() / 2600) * 0.9;
    const travelZ = (playing ? speed * 0.2 : 2.5) + boostK * 6;
    const dirLen = Math.hypot(windX, fall, travelZ);
    const dx = windX / dirLen;
    const dy = -fall / dirLen;
    const dz = travelZ / dirLen;
    const streak = THREE.MathUtils.clamp(0.65 + speed * 0.014 + boostK * 0.55, 0.7, 2.6);

    for (let i = 0; i < count; i++) {
      let x = data[i * 3]!;
      let y = data[i * 3 + 1]!;
      let z = data[i * 3 + 2]!;
      y -= fall * dt;
      x += windX * dt;
      if (y < 0.2 || z > cam.z + 18 || z < cam.z - 90 || Math.abs(x - cam.x) > 40) {
        x = cam.x + (Math.random() - 0.5) * 60;
        y = 15 + Math.random() * 13;
        z = cam.z - 66 + Math.random() * 78;
      }
      data[i * 3] = x;
      data[i * 3 + 1] = y;
      data[i * 3 + 2] = z;
      const o = i * 6;
      pa[o] = x;
      pa[o + 1] = y;
      pa[o + 2] = z;
      pa[o + 3] = x - dx * streak;
      pa[o + 4] = y - dy * streak;
      pa[o + 5] = z - dz * streak;
    }
    pos.needsUpdate = true;
    material.uniforms.uOpacity!.value = 0.34 + themeLive.night * 0.16;
    fxState.stats.rainDrops = count;
  });

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} renderOrder={8} />;
}

/* ------------------------------------------------------------------ */
/* Pooled point particles (tire spray + boost/overtake sparks)         */
/* ------------------------------------------------------------------ */

function makePointsMaterial(colorUniform: boolean) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color("#bfe0ff") },
      uScale: { value: 420 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute float aAlpha;
      ${colorUniform ? "" : "attribute vec3 aColor;\n      varying vec3 vColor;"}
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(aSize * (420.0 / max(1.0, -mv.z)), 1.0, 90.0);
        vAlpha = aAlpha * smoothstep(0.4, 2.6, -mv.z);
        ${colorUniform ? "" : "vColor = aColor;"}
        gl_Position = projectionMatrix * mv;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      ${colorUniform ? "" : "varying vec3 vColor;"}
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c);
        if (d > 0.5) discard;
        float a = smoothstep(0.5, 0.05, d);
        vec3 col = ${colorUniform ? "uColor" : "vColor"};
        gl_FragColor = vec4(col * (0.85 + 0.4 * a), a * vAlpha);
      }
    `,
  });
}

/* ---- tire spray / water splash ---- */

const SPRAY_COLOR = new THREE.Color(0.72, 0.85, 1.0);

export function TireSpray({ level }: { level: GfxLevel }) {
  const pool = level === "high" ? 460 : 160;
  const state = useMemo(
    () => ({
      pos: new Float32Array(pool * 3),
      vel: new Float32Array(pool * 3),
      life: new Float32Array(pool),
      maxLife: new Float32Array(pool),
      size: new Float32Array(pool),
      cursor: 0,
    }),
    [pool],
  );
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(pool * 3);
    for (let i = 0; i < pool; i++) pos[i * 3 + 1] = -999;
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(pool), 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(pool), 1));
    return geo;
  }, [pool]);
  const material = useMemo(() => makePointsMaterial(true), []);
  const acc = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const playing = sim.status === "play";
    const speed = sim.speed;
    const s = sim.distance;
    const cx = roadOffset(s) + sim.x;
    const cy = roadLift(s) + sim.y;
    const boostK = sim.boost > 0 || sim.rush > 0 ? 1 : 0;
    const drift = Math.min(1, Math.abs(sim.steerYaw) * 7);
    const grounded = sim.y < 0.35;

    /* emit */
    if (playing && grounded && speed > 8) {
      const rate = (16 + speed * 0.85 + boostK * 70 + drift * 50) * (level === "high" ? 1 : 0.55);
      acc.current += rate * dt;
      let n = Math.floor(acc.current);
      acc.current -= n;
      n = Math.min(n, 14);
      for (let e = 0; e < n; e++) {
        const i = state.cursor;
        state.cursor = (state.cursor + 1) % pool;
        const side = e % 2 === 0 ? -1 : 1;
        const o = i * 3;
        state.pos[o] = cx + side * 0.9 + (Math.random() - 0.5) * 0.25;
        state.pos[o + 1] = cy + 0.08 + Math.random() * 0.12;
        state.pos[o + 2] = 1.4 + (Math.random() - 0.5) * 0.4;
        state.vel[o] = side * (0.5 + Math.random() * 1.4 + drift * 2.2) * -1 + Math.random() * 0.8 - 0.4 - sim.steerYaw * 3;
        state.vel[o + 1] = 0.9 + Math.random() * (1.9 + boostK * 0.8);
        state.vel[o + 2] = 1.4 + Math.random() * (2.4 + boostK * 2.2 + speed * 0.02);
        state.maxLife[i] = 0.42 + Math.random() * 0.5;
        state.life[i] = state.maxLife[i]!;
        state.size[i] = 0.55 + Math.random() * 0.9 + boostK * 0.35;
      }
    }

    /* integrate + write attributes */
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const size = geometry.getAttribute("aSize") as THREE.BufferAttribute;
    const alpha = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const sa = size.array as Float32Array;
    const aa = alpha.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < pool; i++) {
      if (state.life[i]! <= 0) {
        pa[i * 3 + 1] = -999;
        aa[i] = 0;
        continue;
      }
      state.life[i] = state.life[i]! - dt;
      const o = i * 3;
      state.vel[o + 1] = state.vel[o + 1]! - 7.5 * dt;
      state.pos[o] = state.pos[o]! + state.vel[o]! * dt;
      state.pos[o + 1] = state.pos[o + 1]! + state.vel[o + 1]! * dt;
      state.pos[o + 2] = state.pos[o + 2]! + state.vel[o + 2]! * dt;
      pa[o] = state.pos[o]!;
      pa[o + 1] = state.pos[o + 1]!;
      pa[o + 2] = state.pos[o + 2]!;
      const frac = Math.max(0, state.life[i]! / Math.max(0.05, state.maxLife[i]!));
      sa[i] = state.size[i]! * (1.2 - frac * 0.5);
      aa[i] = frac * 0.38;
      alive++;
    }
    pos.needsUpdate = true;
    size.needsUpdate = true;
    alpha.needsUpdate = true;
    material.uniforms.uColor!.value.copy(SPRAY_COLOR);
    fxState.stats.sprayAlive = alive;
    fxState.stats.sprayPool = pool;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={7} />;
}

/* ---- boost embers + overtake sparks ---- */

const SPARK_COLORS = [
  new THREE.Color(1.4, 0.55, 0.15), // orange
  new THREE.Color(1.5, 1.15, 0.3), // gold
  new THREE.Color(0.35, 1.1, 1.4), // cyan
  new THREE.Color(1.5, 1.45, 1.3), // white hot
  new THREE.Color(1.5, 0.35, 0.2), // red-orange
];

export function BoostSparks({ level }: { level: GfxLevel }) {
  const pool = level === "high" ? 300 : 100;
  const state = useMemo(
    () => ({
      pos: new Float32Array(pool * 3),
      vel: new Float32Array(pool * 3),
      life: new Float32Array(pool),
      maxLife: new Float32Array(pool),
      size: new Float32Array(pool),
      col: new Float32Array(pool * 3),
      cursor: 0,
      lastPasses: 0,
    }),
    [pool],
  );
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(pool * 3);
    for (let i = 0; i < pool; i++) pos[i * 3 + 1] = -999;
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(new Float32Array(pool), 1));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(new Float32Array(pool), 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(new Float32Array(pool * 3), 3));
    return geo;
  }, [pool]);
  const material = useMemo(() => makePointsMaterial(false), []);
  const acc = useRef(0);

  const emit = (
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    size: number,
    ci: number,
  ) => {
    const i = state.cursor;
    state.cursor = (state.cursor + 1) % pool;
    const o = i * 3;
    state.pos[o] = x;
    state.pos[o + 1] = y;
    state.pos[o + 2] = z;
    state.vel[o] = vx;
    state.vel[o + 1] = vy;
    state.vel[o + 2] = vz;
    state.maxLife[i] = life;
    state.life[i] = life;
    state.size[i] = size;
    const c = SPARK_COLORS[ci % SPARK_COLORS.length]!;
    state.col[o] = c.r;
    state.col[o + 1] = c.g;
    state.col[o + 2] = c.b;
  };

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const playing = sim.status === "play";
    const s = sim.distance;
    const cx = roadOffset(s) + sim.x;
    const cy = roadLift(s) + sim.y;
    const sportOn = sim.sport > 0;
    const boostOn = sim.boost > 0 || sim.rush > 0;
    const feverOn = sim.fever;
    const hot = playing && (boostOn || feverOn || sportOn || sim.tank > 0);

    /* continuous boost/fever embers from the exhausts */
    if (hot) {
      const rate = (boostOn ? 120 : 70) * (level === "high" ? 1 : 0.5);
      acc.current += rate * dt;
      let n = Math.floor(acc.current);
      acc.current -= n;
      n = Math.min(n, 12);
      for (let e = 0; e < n; e++) {
        const side = e % 2 === 0 ? -1 : 1;
        emit(
          cx + side * (0.45 + Math.random() * 0.15),
          cy + 0.42 + Math.random() * 0.2,
          3.1 + Math.random() * 0.4,
          (Math.random() - 0.5) * 1.6 + side * 0.3,
          0.4 + Math.random() * 1.4,
          3.5 + Math.random() * 5.5 + sim.speed * 0.03,
          0.28 + Math.random() * 0.38,
          0.22 + Math.random() * 0.34,
          sportOn ? 2 : feverOn ? 4 : boostOn ? 1 : 0,
        );
      }
    }

    /* overtake burst: sim.passes 증가 순간 차 옆에서 스파크가 터진다 */
    if (playing && sim.passes > state.lastPasses) {
      const gained = Math.min(3, sim.passes - state.lastPasses);
      for (let g = 0; g < gained; g++) {
        const burst = level === "high" ? 20 : 9;
        for (let e = 0; e < burst; e++) {
          const a = Math.random() * Math.PI * 2;
          const sp = 2.2 + Math.random() * 4.2;
          emit(
            cx + Math.cos(a) * 1.1,
            cy + 0.35 + Math.random() * 0.9,
            -0.4 + Math.random() * 1.6,
            Math.cos(a) * sp,
            1.0 + Math.random() * 3.0,
            1.6 + Math.random() * sp * 0.8,
            0.3 + Math.random() * 0.35,
            0.28 + Math.random() * 0.4,
            e % 3 === 0 ? 2 : e % 3 === 1 ? 1 : 3,
          );
        }
      }
    }
    state.lastPasses = sim.passes;

    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const size = geometry.getAttribute("aSize") as THREE.BufferAttribute;
    const alpha = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    const color = geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const sa = size.array as Float32Array;
    const aa = alpha.array as Float32Array;
    const ca = color.array as Float32Array;
    let alive = 0;
    for (let i = 0; i < pool; i++) {
      if (state.life[i]! <= 0) {
        pa[i * 3 + 1] = -999;
        aa[i] = 0;
        continue;
      }
      state.life[i] = state.life[i]! - dt;
      const o = i * 3;
      state.vel[o + 1] = state.vel[o + 1]! - 4.5 * dt;
      state.pos[o] = state.pos[o]! + state.vel[o]! * dt;
      state.pos[o + 1] = state.pos[o + 1]! + state.vel[o + 1]! * dt;
      state.pos[o + 2] = state.pos[o + 2]! + state.vel[o + 2]! * dt;
      pa[o] = state.pos[o]!;
      pa[o + 1] = state.pos[o + 1]!;
      pa[o + 2] = state.pos[o + 2]!;
      const frac = Math.max(0, state.life[i]! / Math.max(0.05, state.maxLife[i]!));
      sa[i] = state.size[i]! * (0.7 + frac * 0.7);
      aa[i] = Math.min(1, frac * 1.6);
      ca[o] = state.col[o]!;
      ca[o + 1] = state.col[o + 1]!;
      ca[o + 2] = state.col[o + 2]!;
      alive++;
    }
    pos.needsUpdate = true;
    size.needsUpdate = true;
    alpha.needsUpdate = true;
    color.needsUpdate = true;
    fxState.stats.sparksAlive = alive;
    fxState.stats.sparksPool = pool;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={7} />;
}
