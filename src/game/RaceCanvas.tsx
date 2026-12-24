import { useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LANE_W, sim } from "@/game/sim";
import { pub } from "@/game/publicUrl";
import { inkShell, toon } from "@/game/theme3d";

function Block({
  args,
  position,
  color,
  shell = true,
}: {
  args: [number, number, number];
  position: [number, number, number];
  color: string;
  shell?: boolean;
}) {
  return (
    <group position={position}>
      <mesh material={toon(color)}>
        <boxGeometry args={args} />
      </mesh>
      {shell ? (
        <mesh scale={1.06} material={inkShell}>
          <boxGeometry args={args} />
        </mesh>
      ) : null}
    </group>
  );
}

function Wheel({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={toon("#1b1e22")}>
        <cylinderGeometry args={[0.32, 0.32, 0.28, 10]} />
      </mesh>
      <mesh rotation={[0, 0, Math.PI / 2]} material={toon("#d5d8dc")}>
        <cylinderGeometry args={[0.16, 0.16, 0.3, 8]} />
      </mesh>
    </group>
  );
}

function ChonkCar({
  body,
  cabin,
  truck = false,
  hero = false,
}: {
  body: string;
  cabin: string;
  truck?: boolean;
  hero?: boolean;
}) {
  const paint = hero ? "#ffd000" : body;
  const stripe = hero ? "#e10600" : cabin;
  if (truck) {
    return (
      <group>
        <Block args={[1.55, 1.15, 3.3]} position={[0, 0.95, 0]} color="#2c333a" />
        <Block args={[1.5, 0.85, 1.15]} position={[0, 1.05, 1.15]} color="#c5ccd3" />
        <Block args={[1.35, 0.55, 0.08]} position={[0, 1.15, -1.68]} color="#9aa3ab" />
        <mesh position={[0.42, 0.7, -1.66]} material={toon("#ff2a2a")}>
          <boxGeometry args={[0.28, 0.16, 0.06]} />
        </mesh>
        <mesh position={[-0.42, 0.7, -1.66]} material={toon("#ff2a2a")}>
          <boxGeometry args={[0.28, 0.16, 0.06]} />
        </mesh>
        <Wheel position={[-0.78, 0.32, 1.05]} />
        <Wheel position={[0.78, 0.32, 1.05]} />
        <Wheel position={[-0.78, 0.32, -1.05]} />
        <Wheel position={[0.78, 0.32, -1.05]} />
      </group>
    );
  }
  return (
    <group>
      <Block args={[1.42, 0.36, 2.45]} position={[0, 0.42, 0]} color={paint} />
      <Block args={[1.28, 0.1, 1.7]} position={[0, 0.62, 0.15]} color={stripe} shell={false} />
      <Block args={[1.05, 0.34, 1.05]} position={[0, 0.72, -0.18]} color={cabin} />
      <Block args={[0.92, 0.08, 0.7]} position={[0, 0.9, -0.15]} color="#8fd6ff" shell={false} />
      <Block args={[1.15, 0.08, 0.28]} position={[0, 0.98, -1.05]} color="#1b1e22" />
      <mesh position={[0.48, 0.48, -1.22]} material={toon("#ff2d2d")}>
        <boxGeometry args={[0.28, 0.12, 0.08]} />
      </mesh>
      <mesh position={[-0.48, 0.48, -1.22]} material={toon("#ff2d2d")}>
        <boxGeometry args={[0.28, 0.12, 0.08]} />
      </mesh>
      <mesh position={[0.42, 0.42, 1.22]} material={toon("#fff4c4")}>
        <boxGeometry args={[0.22, 0.1, 0.06]} />
      </mesh>
      <mesh position={[-0.42, 0.42, 1.22]} material={toon("#fff4c4")}>
        <boxGeometry args={[0.22, 0.1, 0.06]} />
      </mesh>
      <Wheel position={[-0.72, 0.3, 0.78]} />
      <Wheel position={[0.72, 0.3, 0.78]} />
      <Wheel position={[-0.72, 0.3, -0.78]} />
      <Wheel position={[0.72, 0.3, -0.78]} />
    </group>
  );
}

const TRAFFIC_SETS = [
  [pub("/sprites/car-blue-r.png"), pub("/sprites/car-blue.png"), pub("/sprites/car-blue-l.png")],
  [pub("/sprites/car-red-r.png"), pub("/sprites/car-red.png"), pub("/sprites/car-red-l.png")],
  [pub("/sprites/car-orange-r.png"), pub("/sprites/car-orange.png"), pub("/sprites/car-orange-l.png")],
];
const TRUCK_ANGLES = [pub("/sprites/truck-r.png"), pub("/sprites/truck.png"), pub("/sprites/truck-l.png")];
const BARRIER_ANGLES = [pub("/sprites/barrier-r.png"), pub("/sprites/barrier.png"), pub("/sprites/barrier-l.png")];
const FUEL_ANGLES = [pub("/sprites/fuel-r.png"), pub("/sprites/fuel.png"), pub("/sprites/fuel-l.png")];
const COIN_ANGLES = [pub("/sprites/coin-r.png"), pub("/sprites/coin.png"), pub("/sprites/coin-l.png")];
const BOX_ANGLES = [pub("/sprites/box-r.png"), pub("/sprites/box.png"), pub("/sprites/box-l.png")];
const PALM_ANGLES = [pub("/sprites/palm-far.png"), pub("/sprites/palm.png"), pub("/sprites/palm-near.png")];
const SHOP_ANGLES = [pub("/sprites/shop-far.png"), pub("/sprites/shop.png"), pub("/sprites/shop-near.png")];
const HOTEL_ANGLES = [pub("/sprites/hotel-far.png"), pub("/sprites/hotel.png"), pub("/sprites/hotel-near.png")];
const LAMP_ANGLES = [pub("/sprites/lamp-far.png"), pub("/sprites/lamp.png"), pub("/sprites/lamp-near.png")];
const SLIP_FX = [pub("/sprites/fx-slip-1.png"), pub("/sprites/fx-slip-2.png"), pub("/sprites/fx-slip-3.png")];
const BOOST_FX = [pub("/sprites/fx-boost-1.png"), pub("/sprites/fx-boost-2.png"), pub("/sprites/fx-boost-3.png")];
const HIT_FX = [pub("/sprites/fx-hit-1.png"), pub("/sprites/fx-hit-2.png"), pub("/sprites/fx-hit-3.png")];
const DUST_FX = [pub("/sprites/fx-dust-1.png"), pub("/sprites/fx-dust-2.png"), pub("/sprites/fx-dust-3.png")];

function fxMaterial(url: string) {
  return new THREE.MeshBasicMaterial({
    map: getTexture(url),
    transparent: true,
    depthWrite: false,
    alphaTest: 0.04,
    side: THREE.FrontSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.DstColorFactor,
    blendDst: THREE.OneFactor,
    toneMapped: false,
  });
}
const textures = new Map<string, THREE.Texture>();

function getTexture(url: string) {
  let map = textures.get(url);
  if (!map) {
    map = new THREE.TextureLoader().load(url);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 1;
    textures.set(url, map);
  }
  return map;
}

function spriteMaterial(url: string) {
  return new THREE.MeshBasicMaterial({
    map: getTexture(url),
    transparent: true,
    depthWrite: false,
    alphaTest: 0.28,
    side: THREE.FrontSide,
    toneMapped: false,
  });
}

function yawFrame(x: number, z: number, camera: THREE.Vector3, steps: number) {
  const yaw = Math.atan2(x - camera.x, Math.max(0.6, camera.z - z));
  const t = THREE.MathUtils.clamp(yaw / 0.48, -1, 1);
  return ((t + 1) / 2) * (steps - 1);
}

function depthFrame(z: number, cameraZ: number, steps: number) {
  const ahead = cameraZ - z;
  const t = 1 - THREE.MathUtils.clamp((ahead - 2.5) / 26, 0, 1);
  return t * (steps - 1);
}

const standAt = new THREE.Vector3();

function standOnRoad(object: THREE.Object3D, camera: THREE.Camera, roll = 0) {
  object.getWorldPosition(standAt);
  const dx = camera.position.x - standAt.x;
  const dz = camera.position.z - standAt.z;
  object.rotation.set(0, Math.atan2(dx, dz), roll);
}

function FxLoop({
  urls,
  active,
  fps,
  size,
  position = [0, 0, 0],
}: {
  urls: string[];
  active: () => boolean;
  fps: number;
  size: [number, number];
  position?: [number, number, number];
}) {
  const mat = useMemo(() => fxMaterial(urls[0]), [urls]);
  const clock = useRef(0);
  const mesh = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    const node = mesh.current;
    if (!node) return;
    if (!active()) {
      node.visible = false;
      return;
    }
    node.visible = true;
    clock.current += Math.min(delta, 0.05) * fps;
    const map = getTexture(urls[Math.floor(clock.current) % urls.length]);
    if (mat.map !== map) mat.map = map;
    mat.opacity = 0.42;
  });
  return (
    <mesh ref={mesh} position={position} material={mat} visible={false} renderOrder={1}>
      <planeGeometry args={size} />
    </mesh>
  );
}

function FxBurst({
  urls,
  pulse,
  fps,
  size,
}: {
  urls: string[];
  pulse: { current: number };
  fps: number;
  size: [number, number];
}) {
  const mat = useMemo(() => fxMaterial(urls[0]), [urls]);
  const seen = useRef(pulse.current);
  const clock = useRef(0);
  const mesh = useRef<THREE.Mesh>(null);
  useFrame((_, delta) => {
    const node = mesh.current;
    if (!node) return;
    if (pulse.current !== seen.current) {
      seen.current = pulse.current;
      clock.current = 0;
      node.visible = true;
    }
    if (!node.visible) return;
    clock.current += Math.min(delta, 0.05) * fps;
    const frame = Math.floor(clock.current);
    if (frame >= urls.length) {
      node.visible = false;
      return;
    }
    const map = getTexture(urls[frame]);
    if (mat.map !== map) mat.map = map;
    mat.opacity = 0.5;
  });
  return (
    <mesh ref={mesh} material={mat} visible={false} renderOrder={4}>
      <planeGeometry args={size} />
    </mesh>
  );
}

function Player() {
  const root = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const mat = useMemo(() => spriteMaterial(pub("/sprites/hero.png")), []);
  const hitPulse = useRef(0);
  const dustPulse = useRef(0);
  const prevShake = useRef(0);
  const wasAir = useRef(false);
  useFrame(() => {
    const body = root.current;
    const card = face.current;
    if (!body || !card) return;
    body.position.set(sim.x, sim.y, 0);
    const flipping = sim.wreck > 0.02;
    card.rotation.set(0, 0, flipping ? (1 - sim.wreck / 0.72) * Math.PI * 2 : 0);
    if (sim.shake > prevShake.current + 0.12) hitPulse.current += 1;
    prevShake.current = sim.shake;
    const airborne = sim.y > 0.3;
    if (wasAir.current && !airborne) dustPulse.current += 1;
    wasAir.current = airborne;
    const shade = shadow.current;
    if (shade) {
      shade.position.x = sim.x;
      const material = shade.material as THREE.MeshBasicMaterial;
      material.opacity = THREE.MathUtils.clamp(0.34 - sim.y * 0.12, 0.12, 0.34);
      shade.scale.setScalar(THREE.MathUtils.clamp(1 - sim.y * 0.18, 0.55, 1));
    }
  });
  return (
    <>
      <mesh ref={shadow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.03, 0.15]}>
        <circleGeometry args={[0.85, 20]} />
        <meshBasicMaterial color="#0c1014" transparent opacity={0.32} depthWrite={false} />
      </mesh>
      <group ref={root}>
        <group ref={face} position={[0, 1.2, 0]}>
          <FxLoop urls={BOOST_FX} active={() => sim.boost > 0 || sim.rush > 0} fps={12} size={[1.7, 2.6]} position={[0, -0.72, 0.85]} />
          <FxLoop urls={SLIP_FX} active={() => sim.slip} fps={14} size={[1.15, 1.8]} position={[0, -0.85, 1.05]} />
          <FxBurst urls={HIT_FX} pulse={hitPulse} fps={12} size={[2.1, 2.1]} />
          <mesh material={mat} renderOrder={2}>
            <planeGeometry args={[3.05, 3.05]} />
          </mesh>
        </group>
      </group>
      <Dust pulse={dustPulse} />
    </>
  );
}

function Dust({ pulse }: { pulse: { current: number } }) {
  const ref = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    group.position.set(sim.x, 0.55, 0.15);
    standOnRoad(group, camera);
  });
  return (
    <group ref={ref}>
      <FxBurst urls={DUST_FX} pulse={pulse} fps={11} size={[2.4, 1.5]} />
    </group>
  );
}

function BoostStreak() {
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#cfe6ff",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.DstColorFactor,
        blendDst: THREE.OneFactor,
        toneMapped: false,
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const on = sim.status === "play" && (sim.boost > 0 || sim.rush > 0 || sim.slip);
    mat.opacity = on ? (sim.boost > 0 ? 0.45 : 0.22) : 0;
    mesh.visible = on;
    mesh.position.set(sim.x, 0.05, 2.4);
  });
  return (
    <mesh ref={ref} rotation={[-Math.PI / 2, 0, 0]} material={mat} visible={false}>
      <planeGeometry args={[1.15, 3.6]} />
    </mesh>
  );
}

const FACE_SIZE: Record<string, [number, number]> = {
  car: [2.3, 2.3],
  truck: [2.25, 2.7],
  barrier: [1.7, 1.35],
  fuel: [0.85, 0.85],
  coin: [0.7, 0.7],
  box: [0.82, 0.82],
};

function faceUrls(kind: string, color: number) {
  if (kind === "car") return TRAFFIC_SETS[color % TRAFFIC_SETS.length];
  if (kind === "truck") return TRUCK_ANGLES;
  if (kind === "barrier") return BARRIER_ANGLES;
  if (kind === "fuel") return FUEL_ANGLES;
  if (kind === "coin") return COIN_ANGLES;
  if (kind === "box") return BOX_ANGLES;
  return null;
}

function Actor({ index }: { index: number }) {
  const root = useRef<THREE.Group>(null);
  const face = useRef<THREE.Mesh>(null);
  const stripe = useRef<THREE.Group>(null);
  const oil = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const mat = useMemo(() => spriteMaterial(TRAFFIC_SETS[0][1]), []);

  useFrame(() => {
    const actor = sim.actors[index];
    const group = root.current;
    const card = face.current;
    if (!actor || !group || !card) return;
    group.visible = actor.alive && actor.z < 6 && actor.z > -72;
    if (!group.visible) return;
    group.position.set(actor.lane * LANE_W, 0, actor.z);
    const urls = faceUrls(actor.kind, actor.color);
    card.visible = urls !== null;
    if (stripe.current) stripe.current.visible = actor.kind === "stripe";
    if (oil.current) oil.current.visible = actor.kind === "oil";
    if (!urls) return;
    const tumble = actor.flip > 0 ? (1 - actor.flip / 0.72) * Math.PI * 2 : 0;
    card.rotation.z = tumble;
    const frame = Math.round(yawFrame(group.position.x, group.position.z, camera.position, urls.length));
    const map = getTexture(urls[frame]);
    if (mat.map !== map) mat.map = map;
    const size = FACE_SIZE[actor.kind] ?? [2, 2];
    card.scale.set(size[0], size[1], 1);
    card.position.y = actor.kind === "truck" ? 1.3 : 1.12;
  });

  return (
    <group ref={root} visible={false}>
      <mesh ref={face} material={mat} visible={false} renderOrder={2}>
        <planeGeometry args={[1, 1]} />
      </mesh>
      <group ref={stripe} visible={false}>
        <Block args={[1.5, 0.04, 0.28]} position={[0, 0.05, 0.7]} color="#ffe14a" shell={false} />
        <Block args={[1.5, 0.04, 0.28]} position={[0, 0.05, 0]} color="#ffe14a" shell={false} />
        <Block args={[1.5, 0.04, 0.28]} position={[0, 0.05, -0.7]} color="#ffe14a" shell={false} />
      </group>
      <group ref={oil} visible={false}>
        <mesh position={[0, 0.04, 0]} rotation={[-Math.PI / 2, 0, 0]} material={toon("#1a1c1f")}>
          <circleGeometry args={[0.7, 12]} />
        </mesh>
      </group>
    </group>
  );
}

function Road() {
  const map = useMemo(() => {
    const tex = new THREE.TextureLoader().load(pub("/sprites/asphalt.jpg"));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(2, 28);
    return tex;
  }, []);
  useFrame(() => {
    map.offset.y = -sim.scroll * 0.18;
  });
  const roadW = LANE_W * 5 + 1.8;
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[22, -0.12, -180]}>
        <planeGeometry args={[80, 520]} />
        <meshBasicMaterial color="#2f9fe0" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-20, -0.06, -180]}>
        <planeGeometry args={[36, 520]} />
        <meshBasicMaterial color="#67b85a" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.01, -160]}>
        <planeGeometry args={[roadW, 480]} />
        <meshBasicMaterial map={map} />
      </mesh>
      <mesh position={[-(roadW / 2 + 0.15), 0.28, -140]}>
        <boxGeometry args={[0.22, 0.42, 420]} />
        <meshBasicMaterial color="#e7eef2" />
      </mesh>
      <mesh position={[roadW / 2 + 0.15, 0.28, -140]}>
        <boxGeometry args={[0.22, 0.42, 420]} />
        <meshBasicMaterial color="#e7eef2" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-(LANE_W * 2.5 - 0.08), 0.03, -160]}>
        <planeGeometry args={[0.1, 460]} />
        <meshBasicMaterial color="#ffe14a" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[LANE_W * 2.5 - 0.08, 0.03, -160]}>
        <planeGeometry args={[0.1, 460]} />
        <meshBasicMaterial color="#ffe14a" />
      </mesh>
    </group>
  );
}

function Dashes() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lines = 4;
  const rows = 28;
  const count = lines * rows;
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const period = 3.4;
    const shift = sim.scroll % period;
    for (let i = 0; i < count; i++) {
      const line = i % lines;
      const row = Math.floor(i / lines);
      const z = -row * period + shift;
      dummy.position.set((line - 1.5) * LANE_W, 0.045, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <boxGeometry args={[0.2, 0.04, 2.4]} />
      <meshBasicMaterial color="#f4f7fb" />
    </instancedMesh>
  );
}

function SpeedStreaks() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = 18;
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const period = 6.5;
    const shift = sim.scroll % period;
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const row = Math.floor(i / 2);
      dummy.position.set(side * (LANE_W * 2.35), 0.05, -row * period + shift);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1 + sim.speed * 0.03);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <boxGeometry args={[0.07, 0.02, 3.2]} />
      <meshBasicMaterial color="#ffffff" transparent opacity={0.9} />
    </instancedMesh>
  );
}

function Ribbon({
  urls,
  count,
  spacing,
  x,
  y,
  size,
  z0 = 18,
}: {
  urls: string[];
  count: number;
  spacing: number;
  x: number;
  y: number;
  size: [number, number];
  z0?: number;
}) {
  const mats = useMemo(() => Array.from({ length: count }, () => spriteMaterial(urls[0])), [urls, count]);
  const ref = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const shift = sim.scroll % spacing;
    group.children.forEach((child, index) => {
      const z = z0 - index * spacing + shift;
      const far = camera.position.z - z;
      child.visible = far > -6 && far < 48;
      if (!child.visible) return;
      child.position.set(x, y, z);
      child.rotation.y = x < 0 ? Math.PI / 2 : -Math.PI / 2;
      const map = getTexture(urls[1] ?? urls[0]);
      const mat = mats[index];
      if (mat.map !== map) mat.map = map;
    });
  });
  return (
    <group ref={ref}>
      {mats.map((mat, index) => (
        <mesh key={index} material={mat} renderOrder={1}>
          <planeGeometry args={size} />
        </mesh>
      ))}
    </group>
  );
}

function Coast() {
  return (
    <>
      <Ribbon urls={PALM_ANGLES} count={6} spacing={26} x={9.2} y={2.1} size={[4.6, 4.2]} />
      <Ribbon urls={SHOP_ANGLES} count={5} spacing={22} x={-8.6} y={1.45} size={[8.2, 3.0]} />
      <Ribbon urls={HOTEL_ANGLES} count={4} spacing={32} x={-13.4} y={3.2} size={[5.4, 6.6]} z0={4} />
      <Ribbon urls={LAMP_ANGLES} count={8} spacing={16} x={-7.15} y={1.7} size={[0.7, 3.3]} z0={8} />
    </>
  );
}

function Sparks() {
  const geom = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    const positions = new Float32Array(sim.sparks.length * 3);
    for (let i = 0; i < sim.sparks.length; i++) positions[i * 3 + 1] = -40;
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    return geometry;
  }, []);
  const mat = useMemo(
    () => new THREE.PointsMaterial({ color: "#fff6d0", size: 0.18, sizeAttenuation: true }),
    [],
  );
  useFrame(() => {
    const attr = geom.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    let hot = false;
    sim.sparks.forEach((spark, i) => {
      if (spark.life <= 0) {
        arr[i * 3 + 1] = -40;
        return;
      }
      hot = true;
      arr[i * 3] = spark.x;
      arr[i * 3 + 1] = spark.y;
      arr[i * 3 + 2] = spark.z;
    });
    mat.color.set(sim.flare > 0.05 ? "#ff9a1a" : "#fff6d0");
    mat.size = sim.flare > 0.05 ? 0.36 : 0.18;
    if (!hot && sim.flare <= 0) return;
    attr.needsUpdate = true;
  });
  return (
    <points geometry={geom} material={mat} />
  );
}

function GrazeFlash() {
  const mat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffb15a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const ref = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const on = sim.flare > 0.04 && sim.status === "play";
    mesh.visible = on;
    mat.opacity = on ? sim.flare * 0.85 : 0;
    mesh.position.set(sim.x, 0.7 + sim.y, 0.2);
    mesh.scale.setScalar(1 + sim.flare * 1.6);
  });
  return (
    <mesh ref={ref} material={mat} visible={false}>
      <ringGeometry args={[0.35, 0.85, 16]} />
    </mesh>
  );
}

function Sky() {
  const { scene } = useThree();
  useLayoutEffect(() => {
    scene.background = new THREE.Color("#79c8f5");
    scene.fog = new THREE.Fog("#9ed6f6", 70, 230);
    return () => {
      scene.background = null;
      scene.fog = null;
    };
  }, [scene]);
  return null;
}

function Rig() {
  const camera = useThree((state) => state.camera);
  const desired = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const pace = THREE.MathUtils.smoothstep(sim.speed, 22, 56);
    const height = THREE.MathUtils.lerp(7.6, 11.2, pace);
    const back = THREE.MathUtils.lerp(10.6, 16.4, pace);
    desired.set(sim.x, height, back);
    if (sim.shake > 0) {
      desired.x += (Math.random() - 0.5) * sim.shake * 0.28;
      desired.y += (Math.random() - 0.5) * sim.shake * 0.12;
    }
    camera.position.lerp(desired, 1 - Math.exp(-6 * dt));
    look.set(sim.x, 0.2, THREE.MathUtils.lerp(-20, -34, pace));
    camera.lookAt(look);
    if (camera instanceof THREE.PerspectiveCamera) {
      const kick = sim.boost > 0 || sim.rush > 0 ? 3 : 0;
      const target = THREE.MathUtils.lerp(48, 56, pace) + kick;
      if (Math.abs(target - camera.fov) > 0.2) {
        camera.fov += (target - camera.fov) * (1 - Math.exp(-3 * dt));
        camera.updateProjectionMatrix();
      }
    }
  });
  return null;
}

function Scene() {
  return (
    <>
      <Sky />
      <Road />
      <Dashes />
      <SpeedStreaks />
      <Coast />
      <Player />
      {sim.actors.map((_, index) => (
        <Actor key={index} index={index} />
      ))}
      <Sparks />
      <GrazeFlash />
      <BoostStreak />
      <Rig />
    </>
  );
}

export function RaceCanvas() {
  return (
    <Canvas
      dpr={[1, 1.15]}
      camera={{ position: [0, 7.6, 10.6], fov: 48, near: 0.1, far: 240 }}
      gl={{ antialias: false, alpha: false, powerPreference: "high-performance", stencil: false }}
    >
      <Scene />
    </Canvas>
  );
}
