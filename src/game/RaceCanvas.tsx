import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LANE_W, isVehicleKind, roadLift, roadOffset, roadYaw, sim, type ActorKind } from "@/game/sim";
import { SPARK_PALETTE } from "@/game/theme3d";
import { vehicleById, useGarage } from "@/game/vehicles";
import {
  BarrierModel,
  BlobShadow,
  BoxModel,
  CoinModel,
  FuelModel,
  HeroVehicle,
  OilModel,
  RingModel,
  StripeModel,
  TrafficVehicle,
} from "@/game/models";
import { World } from "@/game/world";

/* ------------------------------------------------------------------ */
/* Player                                                              */
/* ------------------------------------------------------------------ */

function PlayerCar() {
  const vehicleId = useGarage((s) => s.vehicleId);
  const colorIdx = useGarage((s) => s.colorIdx);
  const def = vehicleById(vehicleId);
  const color = def.colors[Math.min(colorIdx, def.colors.length - 1)] ?? def.colors[0]!;

  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const wheels = useRef<(THREE.Group | null)[]>([]);
  const spin = useRef(0);
  const flames = useRef<THREE.Group>(null);
  const flameMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff9a2a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const slipMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#5fd0ff",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const ribbons = useRef<THREE.Group>(null);

  useEffect(() => {
    wheels.current = [];
  }, [vehicleId]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const g = root.current;
    const b = body.current;
    if (!g || !b) return;
    const s = sim.distance;
    const cx = roadOffset(s);
    const cy = roadLift(s);
    const wreckSpin = sim.wreck > 0 ? (1 - sim.wreck / 0.72) * Math.PI * 2 : 0;
    const hop = sim.wreck > 0 ? Math.sin(Math.min(1, 1 - sim.wreck / 0.72) * Math.PI) * 0.9 : 0;
    g.position.set(cx + sim.x, cy + sim.y + hop, 0);
    g.rotation.set(0, roadYaw(s) + sim.steerYaw, sim.roll + wreckSpin * (sim.roll >= 0 ? 1 : -1));

    // squash & stretch
    const stretch = 1 + THREE.MathUtils.clamp(sim.vy * 0.012, -0.06, 0.09);
    const sy = Math.max(0.6, sim.squash * stretch);
    const sx = 1 / Math.sqrt(sy);
    b.scale.set(sx, sy, 1 / sy);

    // wheels
    spin.current += (sim.speed / 0.4) * dt;
    for (const w of wheels.current) {
      if (w) w.rotation.x = spin.current;
    }

    // blob shadow
    if (shadow.current) {
      const m = shadow.current;
      m.position.set(cx + sim.x, cy + 0.04, 0.1);
      m.rotation.set(-Math.PI / 2, 0, 0);
      const mat = m.material as THREE.MeshBasicMaterial;
      mat.opacity = THREE.MathUtils.clamp(0.72 - sim.y * 0.2, 0.18, 0.72);
      const sc = THREE.MathUtils.clamp(1 - sim.y * 0.12, 0.6, 1);
      m.scale.set(1.5 * sc, 2.7 * sc, 1);
    }

    // turbo flames
    const fl = flames.current;
    if (fl) {
      const on = sim.status === "play" && (sim.boost > 0 || sim.rush > 0);
      fl.visible = on;
      if (on) {
        const t = performance.now() / 1000;
        flameMat.opacity = 0.7 + Math.sin(t * 38) * 0.25;
        const flick = 0.75 + Math.abs(Math.sin(t * 27)) * 0.55;
        fl.scale.set(1, flick, 1);
      } else {
        flameMat.opacity = 0;
      }
    }

    // slipstream ribbons
    const rb = ribbons.current;
    if (rb) {
      const on = sim.status === "play" && sim.slip;
      rb.visible = on;
      if (on) {
        const t = performance.now() / 1000;
        slipMat.opacity = 0.34 + Math.sin(t * 14) * 0.14;
        rb.rotation.z = Math.sin(t * 9) * 0.05;
        rb.scale.z = 0.85 + Math.sin(t * 18) * 0.15;
      } else {
        slipMat.opacity = 0;
      }
    }
  });

  return (
    <>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
        <planeGeometry args={[2, 2]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent opacity={0.72} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={root}>
        <group ref={body}>
          <HeroVehicle
            vehicleId={vehicleId}
            body={color.body}
            accent={color.accent}
            onWheel={(w, i) => {
              wheels.current[i] = w;
            }}
          />
          {/* exhaust flames */}
          <group ref={flames} visible={false}>
            <mesh position={[0.46, 0.44, 3.5]} rotation={[-Math.PI / 2, 0, 0]} material={flameMat}>
              <coneGeometry args={[0.3, 2.0, 8]} />
            </mesh>
            <mesh position={[-0.46, 0.44, 3.5]} rotation={[-Math.PI / 2, 0, 0]} material={flameMat}>
              <coneGeometry args={[0.3, 2.0, 8]} />
            </mesh>
          </group>
        </group>
        {/* blue wind ribbons beside the car */}
        <group ref={ribbons} visible={false}>
          <mesh position={[1.38, 0.95, 3.0]} rotation={[-Math.PI / 2, 0, 0]} material={slipMat}>
            <planeGeometry args={[0.3, 7.5]} />
          </mesh>
          <mesh position={[-1.38, 0.95, 3.0]} rotation={[-Math.PI / 2, 0, 0]} material={slipMat}>
            <planeGeometry args={[0.3, 7.5]} />
          </mesh>
          <mesh position={[1.0, 1.45, 1.2]} rotation={[-Math.PI / 2, 0, 0]} material={slipMat}>
            <planeGeometry args={[0.18, 4.2]} />
          </mesh>
          <mesh position={[-1.0, 1.45, 1.2]} rotation={[-Math.PI / 2, 0, 0]} material={slipMat}>
            <planeGeometry args={[0.18, 4.2]} />
          </mesh>
        </group>
      </group>
    </>
  );
}

let _blobTex: THREE.Texture | null = null;
function blobShadowTexture() {
  if (!_blobTex) {
    const c = document.createElement("canvas");
    c.width = 64;
    c.height = 64;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createRadialGradient(32, 32, 3, 32, 32, 32);
      grad.addColorStop(0, "rgba(0,0,0,0.75)");
      grad.addColorStop(0.6, "rgba(0,0,0,0.4)");
      grad.addColorStop(1, "rgba(0,0,0,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }
    _blobTex = new THREE.CanvasTexture(c);
  }
  return _blobTex;
}

/* ------------------------------------------------------------------ */
/* Actors                                                              */
/* ------------------------------------------------------------------ */

type RenderInfo = { kind: ActorKind; color: number };

function ActorItem({ index }: { index: number }) {
  const root = useRef<THREE.Group>(null);
  const model = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const wheels = useRef<(THREE.Group | null)[]>([]);
  const spin = useRef(0);
  const [info, setInfo] = useState<RenderInfo | null>(null);
  const infoRef = useRef<RenderInfo | null>(null);

  useFrame((_, delta) => {
    const a = sim.actors[index];
    const g = root.current;
    if (!a || !g) return;
    const visible = a.alive && a.z > -110 && a.z < 9;
    g.visible = visible;
    if (!visible) return;

    if (a.kind !== infoRef.current?.kind || a.color !== infoRef.current?.color) {
      infoRef.current = { kind: a.kind, color: a.color };
      setInfo(infoRef.current);
      wheels.current = [];
    }

    const dt = Math.min(delta, 0.05);
    const s = sim.distance - a.z;
    const cx = roadOffset(s) + a.lane * LANE_W;
    const cy = roadLift(s);
    const lift = a.kind === "coin" && a.y === 0 ? 0.74 : 0;
    g.position.set(cx, cy + a.y + lift, a.z);
    const yaw = roadYaw(s);
    if (a.fly > 0) {
      const prog = 1.45 - a.fly;
      g.rotation.set(prog * a.flySpin * 0.55, yaw + prog * 1.2, prog * a.flySpin);
    } else {
      g.rotation.set(0, yaw, 0);
    }

    // collectible idle animation
    const t = performance.now() / 1000;
    const m = model.current;
    if (m) {
      if (a.kind === "coin") {
        m.rotation.y = t * 3.2 + a.seed;
        m.position.y = Math.sin(t * 3 + a.seed) * 0.12;
      } else if (a.kind === "fuel" || a.kind === "box") {
        m.rotation.y = t * 1.9 + a.seed;
        m.position.y = Math.sin(t * 2.6 + a.seed) * 0.14;
      } else {
        m.rotation.y = 0;
        m.position.y = 0;
      }
    }

    if (isVehicleKind(a.kind)) {
      spin.current += ((sim.speed - 8) / 0.36) * dt;
      for (const w of wheels.current) {
        if (w) w.rotation.x = spin.current;
      }
    }

    if (shadow.current) {
      const sh = shadow.current;
      const ground = a.y < 0.25 && a.fly <= 0 && a.kind !== "ring";
      sh.visible = ground;
      if (ground) {
        sh.position.set(cx, cy + 0.045, a.z + 0.1);
        sh.rotation.set(-Math.PI / 2, 0, 0);
        const scale = a.kind === "truck" ? 2.0 : a.kind === "coin" || a.kind === "barrier" ? 0.7 : 1.15;
        sh.scale.set(scale * 1.3, scale * (a.kind === "truck" ? 3.6 : 1.9), 1);
      }
    }
  });

  const onWheel = (w: THREE.Group | null, i: number) => {
    wheels.current[i] = w;
  };

  let content: React.ReactNode = null;
  if (info) {
    const k = info.kind;
    if (isVehicleKind(k)) {
      content = <TrafficVehicle kind={k} colorIdx={info.color} onWheel={onWheel} />;
    } else if (k === "coin") content = <CoinModel />;
    else if (k === "fuel") content = <FuelModel />;
    else if (k === "box") content = <BoxModel />;
    else if (k === "barrier") content = <BarrierModel />;
    else if (k === "stripe") content = <StripeModel />;
    else if (k === "oil") content = <OilModel />;
    else if (k === "ring") content = <RingModel />;
  }

  return (
    <group ref={root} visible={false}>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} visible={false}>
        <planeGeometry args={[2, 2]} />
        <meshBasicMaterial map={blobShadowTexture()} transparent opacity={0.6} depthWrite={false} toneMapped={false} />
      </mesh>
      <group ref={model}>{content}</group>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Particles                                                           */
/* ------------------------------------------------------------------ */

function SparkParticles() {
  const { camera } = useThree();
  const count = sim.sparks.length;
  const geometry = useMemo(() => {
    const geo = new THREE.BufferGeometry();
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) pos[i * 3 + 1] = -999;
    const size = new Float32Array(count);
    const color = new Float32Array(count * 3);
    const alpha = new Float32Array(count);
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("aSize", new THREE.BufferAttribute(size, 1));
    geo.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
    geo.setAttribute("aAlpha", new THREE.BufferAttribute(alpha, 1));
    return geo;
  }, [count]);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        vertexShader: `
          attribute float aSize;
          attribute vec3 aColor;
          attribute float aAlpha;
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vColor = aColor;
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = clamp(aSize * (340.0 / max(1.0, -mv.z)), 1.0, 90.0);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: `
          varying vec3 vColor;
          varying float vAlpha;
          void main() {
            vec2 c = gl_PointCoord - 0.5;
            float d = length(c);
            if (d > 0.5) discard;
            float a = smoothstep(0.5, 0.05, d);
            gl_FragColor = vec4(vColor, a * vAlpha);
          }
        `,
      }),
    [],
  );
  const palette = useMemo(() => SPARK_PALETTE.map((c) => new THREE.Color(c)), []);
  const tmp = useMemo(() => new THREE.Color(), []);

  useFrame(() => {
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    const size = geometry.getAttribute("aSize") as THREE.BufferAttribute;
    const color = geometry.getAttribute("aColor") as THREE.BufferAttribute;
    const alpha = geometry.getAttribute("aAlpha") as THREE.BufferAttribute;
    const pa = pos.array as Float32Array;
    const sa = size.array as Float32Array;
    const ca = color.array as Float32Array;
    const aa = alpha.array as Float32Array;
    for (let i = 0; i < count; i++) {
      const sp = sim.sparks[i];
      if (!sp || sp.life <= 0) {
        pa[i * 3 + 1] = -999;
        aa[i] = 0;
        continue;
      }
      const sAbs = sim.distance - sp.z;
      pa[i * 3] = sp.x + roadOffset(sAbs);
      pa[i * 3 + 1] = sp.y + roadLift(sAbs);
      pa[i * 3 + 2] = sp.z;
      const frac = THREE.MathUtils.clamp(sp.life / Math.max(0.05, sp.maxLife), 0, 1);
      sa[i] = sp.size * (sp.smoke ? 1 + (1 - frac) * 1.2 : 0.6 + frac * 0.5);
      const base = palette[sp.color % palette.length] ?? palette[0]!;
      tmp.copy(base);
      ca[i * 3] = tmp.r;
      ca[i * 3 + 1] = tmp.g;
      ca[i * 3 + 2] = tmp.b;
      aa[i] = sp.smoke ? frac * 0.5 : Math.min(1, frac * 1.5);
    }
    pos.needsUpdate = true;
    size.needsUpdate = true;
    color.needsUpdate = true;
    alpha.needsUpdate = true;
    void camera;
  });

  return <points geometry={geometry} material={material} frustumCulled={false} renderOrder={6} />;
}

/* ------------------------------------------------------------------ */
/* Turbo speed streaks (3D sides)                                      */
/* ------------------------------------------------------------------ */

function SpeedStreaks() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = 28;
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const on = sim.status === "play" && sim.boost > 0;
    mesh.visible = on;
    if (!on) return;
    const t = performance.now() / 1000;
    const cx = roadOffset(sim.distance);
    const cy = roadLift(sim.distance);
    const boost = 1;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const k = Math.floor(i / 2);
      const laneOff = 4.4 + (k % 4) * 1.5;
      const cycle = ((t * (34 + boost * 30) + k * 13.7) % 90) - 74;
      dummy.position.set(cx + side * laneOff, cy + 0.6 + (k % 5) * 0.55, cycle);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 2 + boost * 2.5);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]} visible={false} frustumCulled={false}>
      <boxGeometry args={[0.05, 0.05, 4.4]} />
      <meshBasicMaterial color="#cfefff" transparent opacity={0.38} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </instancedMesh>
  );
}

/* ------------------------------------------------------------------ */
/* Camera rig                                                          */
/* ------------------------------------------------------------------ */

function Rig() {
  const { camera } = useThree();
  const desired = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const zoom = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = performance.now() / 1000;
    const s = sim.distance;
    const roadX = roadOffset(s);
    const roadY = roadLift(s);

    if (sim.status === "menu") {
      const orbit = t * 0.24;
      desired.set(
        roadX + sim.x * 0.4 + Math.sin(orbit) * 4.2,
        roadY + 3.6 + Math.sin(t * 0.31) * 0.45,
        11.6 + Math.cos(orbit) * 1.6,
      );
      camera.position.lerp(desired, 1 - Math.exp(-2.6 * dt));
      look.set(roadX + sim.x * 0.7, roadY - 1.15, -14);
      camera.lookAt(look);
      if (camera instanceof THREE.PerspectiveCamera) {
        const target = 54;
        if (Math.abs(target - camera.fov) > 0.2) {
          camera.fov += (target - camera.fov) * (1 - Math.exp(-3 * dt));
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    const pace = THREE.MathUtils.smoothstep(sim.speed, 24, 62);
    const boosting = sim.boost > 0 ? 1 : 0;
    zoom.current += (boosting - zoom.current) * (1 - Math.exp(-4 * dt));

    const height = THREE.MathUtils.lerp(7.7, 9.2, pace) - zoom.current * 0.8;
    const back = THREE.MathUtils.lerp(13.6, 15.6, pace) + zoom.current * 2.8;
    desired.set(roadX + sim.x * 0.74, roadY + height + sim.y * 0.28, back);
    if (sim.shake > 0) {
      desired.x += (Math.random() - 0.5) * sim.shake * 0.5;
      desired.y += (Math.random() - 0.5) * sim.shake * 0.28;
    }
    const camK = sim.status === "over" ? 1.6 : 6.5;
    camera.position.lerp(desired, 1 - Math.exp(-camK * dt));

    const ahead = THREE.MathUtils.lerp(23, 35, pace);
    const sAhead = s + ahead;
    look.set(roadOffset(sAhead) + sim.x * 0.5, roadLift(sAhead) + 1.5 + sim.y * 0.3, -ahead);
    camera.lookAt(look);

    if (camera instanceof THREE.PerspectiveCamera) {
      const target = THREE.MathUtils.lerp(50, 57, pace) + zoom.current * 10 + (sim.slip ? 2 : 0);
      if (Math.abs(target - camera.fov) > 0.15) {
        camera.fov += (target - camera.fov) * (1 - Math.exp(-4.5 * dt));
        camera.updateProjectionMatrix();
      }
    }
  });
  return null;
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

function Scene() {
  return (
    <>
      <color attach="background" args={["#6fbdf7"]} />
      <World />
      <PlayerCar />
      {sim.actors.map((_, i) => (
        <ActorItem key={i} index={i} />
      ))}
      <SparkParticles />
      <SpeedStreaks />
      <Rig />
    </>
  );
}

export function RaceCanvas() {
  return (
    <Canvas
      shadows
      dpr={[1, 1.35]}
      camera={{ position: [0, 6.5, 12], fov: 54, near: 0.1, far: 900 }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance", stencil: false }}
    >
      <Scene />
    </Canvas>
  );
}
