import { useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LANE_W, sim } from "@/game/sim";
import { pub } from "@/game/publicUrl";
import { inkShell, toon } from "@/game/theme3d";

const glow = new THREE.MeshBasicMaterial({
  color: "#f4fbff",
  transparent: true,
  opacity: 0.82,
  depthWrite: false,
});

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

const HERO_URLS = [
  pub("/sprites/hero-r2.png"),
  pub("/sprites/hero-r1.png"),
  pub("/sprites/hero.png"),
  pub("/sprites/hero-l1.png"),
  pub("/sprites/hero-l2.png"),
  pub("/sprites/hero-air.png"),
];
const TRAFFIC_URLS = [
  pub("/sprites/car-blue.png"),
  pub("/sprites/car-red.png"),
  pub("/sprites/car-orange.png"),
];
const FLIP_URLS = [
  pub("/sprites/flip-1.png"),
  pub("/sprites/flip-2.png"),
  pub("/sprites/flip-3.png"),
  pub("/sprites/flip-4.png"),
];
const SLIP_FX = [pub("/sprites/fx-slip-1.png"), pub("/sprites/fx-slip-2.png"), pub("/sprites/fx-slip-3.png")];
const BOOST_FX = [pub("/sprites/fx-boost-1.png"), pub("/sprites/fx-boost-2.png"), pub("/sprites/fx-boost-3.png")];
const HIT_FX = [pub("/sprites/fx-hit-1.png"), pub("/sprites/fx-hit-2.png"), pub("/sprites/fx-hit-3.png")];
const DUST_FX = [pub("/sprites/fx-dust-1.png"), pub("/sprites/fx-dust-2.png"), pub("/sprites/fx-dust-3.png")];

function spriteMaterial(url: string) {
  const map = new THREE.TextureLoader().load(url);
  map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({
    map,
    transparent: true,
    depthWrite: false,
    alphaTest: 0.28,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
}

const standAt = new THREE.Vector3();

function standOnRoad(object: THREE.Object3D, camera: THREE.Camera, roll = 0) {
  object.getWorldPosition(standAt);
  const dx = camera.position.x - standAt.x;
  const dz = camera.position.z - standAt.z;
  object.rotation.set(0, Math.atan2(dx, dz), roll);
}

const trafficMats = TRAFFIC_URLS.map(spriteMaterial);
const propMats = {
  truck: spriteMaterial(pub("/sprites/truck.png")),
  barrier: spriteMaterial(pub("/sprites/barrier.png")),
  fuel: spriteMaterial(pub("/sprites/fuel.png")),
  coin: spriteMaterial(pub("/sprites/coin.png")),
  box: spriteMaterial(pub("/sprites/box.png")),
};

function paintFrames(mats: THREE.MeshBasicMaterial[], frame: number, loop: boolean) {
  const count = mats.length;
  const wrapped = loop ? ((frame % count) + count) % count : Math.min(frame, count);
  if (!loop && frame >= count) {
    mats.forEach((mat) => {
      mat.opacity = 0;
    });
    return false;
  }
  const i0 = Math.floor(wrapped);
  const frac = wrapped - i0;
  const i1 = loop ? (i0 + 1) % count : Math.min(count - 1, i0 + 1);
  mats.forEach((mat, index) => {
    let opacity = 0;
    if (index === i0) opacity += 1 - frac;
    if (index === i1) opacity += frac;
    mat.opacity = opacity;
  });
  return true;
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
  const mats = useMemo(() => urls.map(spriteMaterial), [urls]);
  const clock = useRef(0);
  useFrame((_, delta) => {
    if (!active()) {
      mats.forEach((mat) => {
        mat.opacity = 0;
      });
      return;
    }
    clock.current += Math.min(delta, 0.05) * fps;
    paintFrames(mats, clock.current, true);
  });
  return (
    <group position={position}>
      {mats.map((mat, index) => (
        <mesh key={urls[index]} material={mat} renderOrder={1}>
          <planeGeometry args={size} />
        </mesh>
      ))}
    </group>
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
  const mats = useMemo(() => urls.map(spriteMaterial), [urls]);
  const seen = useRef(pulse.current);
  const clock = useRef(0);
  const playing = useRef(false);
  useFrame((_, delta) => {
    if (pulse.current !== seen.current) {
      seen.current = pulse.current;
      clock.current = 0;
      playing.current = true;
    }
    if (!playing.current) {
      mats.forEach((mat) => {
        mat.opacity = 0;
      });
      return;
    }
    clock.current += Math.min(delta, 0.05) * fps;
    playing.current = paintFrames(mats, clock.current, false);
  });
  return (
    <group>
      {mats.map((mat, index) => (
        <mesh key={urls[index]} material={mat} renderOrder={4}>
          <planeGeometry args={size} />
        </mesh>
      ))}
    </group>
  );
}

function Player() {
  const root = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const mats = useMemo(
    () =>
      HERO_URLS.map((url, index) => {
        const mat = spriteMaterial(url);
        mat.opacity = index === 2 ? 1 : 0;
        return mat;
      }),
    [],
  );
  const flips = useMemo(
    () =>
      FLIP_URLS.map((url) => {
        const mat = spriteMaterial(url);
        mat.opacity = 0;
        return mat;
      }),
    [],
  );
  const hitPulse = useRef(0);
  const dustPulse = useRef(0);
  const prevShake = useRef(0);
  const wasAir = useRef(false);
  useFrame(() => {
    const body = root.current;
    const card = face.current;
    if (!body || !card) return;
    body.position.set(sim.x, sim.y, 0);
    card.rotation.set(0, 0, 0);
    const yaw = THREE.MathUtils.clamp(sim.visualYaw / 0.7, -1, 1);
    const frame = ((yaw + 1) / 2) * 4;
    const i0 = Math.min(4, Math.floor(frame));
    const i1 = Math.min(4, i0 + 1);
    const frac = frame - i0;
    const flipping = sim.wreck > 0.02;
    const flipFrame = flipping ? (1 - sim.wreck / 0.72) * (flips.length - 1) : 0;
    const f0 = Math.min(flips.length - 1, Math.floor(flipFrame));
    const f1 = Math.min(flips.length - 1, f0 + 1);
    const ffrac = flipFrame - f0;
    mats.forEach((mat, index) => {
      let opacity = 0;
      if (index === i0) opacity = 1 - frac;
      if (index === i1) opacity = Math.max(opacity, frac);
      mat.opacity = flipping ? 0 : opacity;
    });
    flips.forEach((mat, index) => {
      let opacity = 0;
      if (flipping && index === f0) opacity = 1 - ffrac;
      if (flipping && index === f1) opacity = Math.max(opacity, ffrac);
      mat.opacity = opacity;
    });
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
          <FxLoop urls={BOOST_FX} active={() => sim.boost > 0 || sim.rush > 0} fps={16} size={[6.4, 6.4]} position={[0, 0.15, 0.15]} />
          <FxLoop urls={SLIP_FX} active={() => sim.slip || sim.rush > 0} fps={18} size={[2.4, 3.6]} position={[0, -0.15, -0.2]} />
          <FxBurst urls={HIT_FX} pulse={hitPulse} fps={14} size={[4.2, 4.2]} />
          {mats.map((mat, index) => (
            <mesh key={HERO_URLS[index]} material={mat} renderOrder={2}>
              <planeGeometry args={[2.55, 2.55]} />
            </mesh>
          ))}
          {flips.map((mat, index) => (
            <mesh key={FLIP_URLS[index]} material={mat} renderOrder={3}>
              <planeGeometry args={[2.7, 2.7]} />
            </mesh>
          ))}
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

function Vortex() {
  const ref = useRef<THREE.Group>(null);
  const glowMap = useMemo(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 256;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    const radial = ctx.createRadialGradient(128, 128, 8, 128, 128, 122);
    radial.addColorStop(0, "rgba(255,255,255,1)");
    radial.addColorStop(0.28, "rgba(210,236,255,0.85)");
    radial.addColorStop(0.55, "rgba(90,170,255,0.28)");
    radial.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = radial;
    ctx.fillRect(0, 0, 256, 256);
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    return map;
  }, []);
  const blast = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        map: glowMap,
        color: "#ffffff",
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [glowMap],
  );
  useFrame((_, delta) => {
    const group = ref.current;
    if (!group) return;
    const on = sim.status === "play" && (sim.boost > 0 || sim.rush > 0 || sim.slip || sim.wreck > 0.2);
    group.visible = on;
    if (!on) return;
    group.position.set(sim.x, 0.7 + sim.y, 0.2);
    group.rotation.z += delta * (sim.boost > 0 ? 9 : 5);
    const scale = sim.wreck > 0.2 ? 1.7 : sim.boost > 0 ? 1.35 : 1;
    group.scale.setScalar(scale);
  });
  return (
    <group ref={ref} visible={false}>
      <mesh material={blast} position={[0, 0.4, 0.4]}>
        <planeGeometry args={[7.2, 7.2]} />
      </mesh>
      <mesh rotation={[Math.PI / 2.5, 0, 0]} material={glow}>
        <torusGeometry args={[1.7, 0.09, 8, 32]} />
      </mesh>
      <mesh rotation={[Math.PI / 2.15, 0.6, 0.4]} material={glow}>
        <torusGeometry args={[2.35, 0.06, 8, 32]} />
      </mesh>
      <mesh rotation={[1.15, 0.2, 0.8]} material={glow}>
        <torusGeometry args={[3.05, 0.045, 6, 28]} />
      </mesh>
    </group>
  );
}

function Actor({ index }: { index: number }) {
  const root = useRef<THREE.Group>(null);
  const face = useRef<THREE.Group>(null);
  const cars = useRef<(THREE.Mesh | null)[]>([]);
  const truck = useRef<THREE.Mesh>(null);
  const barrier = useRef<THREE.Mesh>(null);
  const fuel = useRef<THREE.Mesh>(null);
  const coin = useRef<THREE.Mesh>(null);
  const box = useRef<THREE.Mesh>(null);
  const stripe = useRef<THREE.Group>(null);
  const oil = useRef<THREE.Group>(null);

  useFrame(() => {
    const actor = sim.actors[index];
    const group = root.current;
    if (!actor || !group) return;
    group.visible = actor.alive && actor.z < 8 && actor.z > -90;
    if (!group.visible) return;
    group.position.set(actor.lane * LANE_W, 0, actor.z);
    group.rotation.y = 0;
    if (coin.current) coin.current.rotation.z = actor.kind === "coin" ? sim.scroll * 0.7 : 0;
    if (box.current) box.current.rotation.z = actor.kind === "box" ? sim.scroll * 0.45 : 0;
    if (face.current) {
      face.current.visible = actor.kind !== "stripe" && actor.kind !== "oil";
      const tumble = actor.flip > 0 ? (1 - actor.flip / 0.72) * Math.PI * 2 : 0;
      face.current.rotation.set(0, 0, tumble);
    }
    cars.current.forEach((node, color) => {
      if (node) node.visible = actor.kind === "car" && actor.color % trafficMats.length === color;
    });
    if (truck.current) truck.current.visible = actor.kind === "truck";
    if (barrier.current) barrier.current.visible = actor.kind === "barrier";
    if (fuel.current) fuel.current.visible = actor.kind === "fuel";
    if (coin.current) coin.current.visible = actor.kind === "coin";
    if (box.current) box.current.visible = actor.kind === "box";
    if (stripe.current) stripe.current.visible = actor.kind === "stripe";
    if (oil.current) oil.current.visible = actor.kind === "oil";
  });

  return (
    <group ref={root} visible={false}>
      <group ref={face} position={[0, 1.12, 0]}>
        {trafficMats.map((mat, colorIndex) => (
          <mesh
            key={TRAFFIC_URLS[colorIndex]}
            ref={(node) => {
              cars.current[colorIndex] = node;
            }}
            material={mat}
            visible={false}
            renderOrder={2}
          >
            <planeGeometry args={[2.3, 2.3]} />
          </mesh>
        ))}
        <mesh ref={truck} material={propMats.truck} visible={false} position={[0, 0.18, 0]} renderOrder={2}>
          <planeGeometry args={[2.25, 2.45]} />
        </mesh>
        <mesh ref={barrier} material={propMats.barrier} visible={false} renderOrder={2}>
          <planeGeometry args={[1.7, 1.35]} />
        </mesh>
        <mesh ref={fuel} material={propMats.fuel} visible={false} renderOrder={2}>
          <planeGeometry args={[0.85, 0.85]} />
        </mesh>
        <mesh ref={coin} material={propMats.coin} visible={false} renderOrder={2}>
          <planeGeometry args={[0.7, 0.7]} />
        </mesh>
        <mesh ref={box} material={propMats.box} visible={false} renderOrder={2}>
          <planeGeometry args={[0.82, 0.82]} />
        </mesh>
      </group>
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
  const rows = 52;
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
  const count = 40;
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
  url,
  count,
  spacing,
  x,
  y,
  size,
  z0 = 18,
}: {
  url: string;
  count: number;
  spacing: number;
  x: number;
  y: number;
  size: [number, number];
  z0?: number;
}) {
  const mat = useMemo(() => spriteMaterial(url), [url]);
  const ref = useRef<THREE.Group>(null);
  const facing = x < 0 ? -Math.PI / 2 : Math.PI / 2;
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    const shift = sim.scroll % spacing;
    group.children.forEach((child, index) => {
      child.position.set(x, y, z0 - index * spacing + shift);
      child.rotation.set(0, facing, 0);
    });
  });
  return (
    <group ref={ref}>
      {Array.from({ length: count }, (_, index) => (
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
      <Ribbon url={pub("/sprites/palm.png")} count={8} spacing={22} x={9.2} y={2.1} size={[4.6, 4.2]} />
      <Ribbon url={pub("/sprites/shop.png")} count={7} spacing={18} x={-8.6} y={1.45} size={[8.2, 3.0]} />
      <Ribbon url={pub("/sprites/hotel.png")} count={5} spacing={28} x={-13.4} y={3.2} size={[5.4, 6.6]} z0={4} />
      <Ribbon url={pub("/sprites/lamp.png")} count={12} spacing={12} x={-7.15} y={1.7} size={[0.5, 3.3]} z0={8} />
    </>
  );
}

function Sparks() {
  const geom = useMemo(() => {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(sim.sparks.length * 3), 3));
    return geometry;
  }, []);
  useFrame(() => {
    const attr = geom.getAttribute("position") as THREE.BufferAttribute;
    const arr = attr.array as Float32Array;
    sim.sparks.forEach((spark, i) => {
      if (spark.life <= 0) {
        arr[i * 3] = 0;
        arr[i * 3 + 1] = -40;
        arr[i * 3 + 2] = 0;
      } else {
        arr[i * 3] = spark.x;
        arr[i * 3 + 1] = spark.y;
        arr[i * 3 + 2] = spark.z;
      }
    });
    attr.needsUpdate = true;
  });
  return (
    <points geometry={geom}>
      <pointsMaterial color="#fff6d0" size={0.18} sizeAttenuation />
    </points>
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
    desired.set(sim.x, 8.6, 13.4);
    if (sim.shake > 0) {
      desired.x += (Math.random() - 0.5) * sim.shake * 0.28;
      desired.y += (Math.random() - 0.5) * sim.shake * 0.12;
    }
    camera.position.lerp(desired, 1 - Math.exp(-6 * dt));
    look.set(sim.x, 0.5, -24);
    camera.lookAt(look);
    if (camera instanceof THREE.PerspectiveCamera) {
      const kick = sim.boost > 0 || sim.rush > 0 ? 8 : 0;
      const target = 52 + Math.min(sim.speed, 58) * 0.16 + kick;
      camera.fov += (target - camera.fov) * (1 - Math.exp(-3 * dt));
      camera.updateProjectionMatrix();
    }
  });
  return null;
}

function Scene() {
  return (
    <>
      <hemisphereLight args={["#e7f6ff", "#6ea36a", 2.4]} />
      <directionalLight position={[8, 22, 10]} intensity={2.8} color="#fffaf0" />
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
      <Vortex />
      <Rig />
    </>
  );
}

export function RaceCanvas() {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 8.6, 13.4], fov: 52, near: 0.1, far: 320 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <Scene />
    </Canvas>
  );
}
