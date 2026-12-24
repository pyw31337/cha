import { useLayoutEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LANE_W, sim } from "@/game/sim";
import { CAR_COLORS, gradientMap, inkShell, toon } from "@/game/theme3d";

const glow = new THREE.MeshBasicMaterial({
  color: "#f4fbff",
  transparent: true,
  opacity: 0.82,
  depthWrite: false,
});
const slipMat = new THREE.MeshBasicMaterial({
  color: "#7ee7ff",
  transparent: true,
  opacity: 0.45,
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

function Player() {
  const ref = useRef<THREE.Group>(null);
  const slip = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const group = ref.current;
    if (!group) return;
    group.position.set(sim.x, sim.y, 0);
    group.rotation.set(sim.y > 0.2 ? -0.35 : 0, Math.PI + sim.visualYaw, sim.steer * 0.38);
    group.scale.setScalar(1.25);
    if (slip.current) slip.current.visible = sim.slip && sim.status === "play";
  });
  return (
    <group ref={ref}>
      <ChonkCar body="#ffd000" cabin="#16324f" hero />
      <mesh ref={slip} position={[0, 0.7, 1.7]} rotation={[Math.PI / 2, 0, 0]} visible={false} material={slipMat}>
        <coneGeometry args={[0.85, 2.6, 10]} />
      </mesh>
    </group>
  );
}

function Vortex() {
  const ref = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    const group = ref.current;
    if (!group) return;
    group.visible = sim.boost > 0 && sim.status === "play";
    group.position.set(sim.x, 0.85 + sim.y, 0);
    group.rotation.y += delta * 7;
    group.rotation.z += delta * 2;
  });
  return (
    <group ref={ref} visible={false}>
      <mesh rotation={[Math.PI / 2.4, 0, 0]} material={glow}>
        <torusGeometry args={[1.35, 0.07, 8, 28]} />
      </mesh>
      <mesh rotation={[Math.PI / 2.1, 0.8, 0.4]} material={glow}>
        <torusGeometry args={[1.9, 0.05, 8, 28]} />
      </mesh>
      <mesh rotation={[1.2, 0.2, 1]} material={glow}>
        <torusGeometry args={[2.35, 0.04, 6, 24]} />
      </mesh>
    </group>
  );
}

function Actor({ index }: { index: number }) {
  const root = useRef<THREE.Group>(null);
  const cars = useRef<(THREE.Group | null)[]>([]);
  const truck = useRef<THREE.Group>(null);
  const barrier = useRef<THREE.Group>(null);
  const fuel = useRef<THREE.Group>(null);
  const coin = useRef<THREE.Group>(null);
  const box = useRef<THREE.Group>(null);
  const stripe = useRef<THREE.Group>(null);
  const oil = useRef<THREE.Group>(null);

  useFrame(() => {
    const actor = sim.actors[index];
    const group = root.current;
    if (!actor || !group) return;
    group.visible = actor.alive && actor.z < 8 && actor.z > -90;
    if (!group.visible) return;
    group.position.set(actor.lane * LANE_W, 0, actor.z);
    const spin = actor.kind === "coin" || actor.kind === "box";
    group.rotation.y = spin ? sim.scroll * 0.5 : Math.PI;
    cars.current.forEach((node, color) => {
      if (node) node.visible = actor.kind === "car" && actor.color === color;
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
      {CAR_COLORS.map((color, colorIndex) => (
        <group
          key={color}
          ref={(node) => {
            cars.current[colorIndex] = node;
          }}
          visible={false}
        >
          <ChonkCar body={color} cabin="#1a2740" />
        </group>
      ))}
      <group ref={truck} visible={false}>
        <ChonkCar body="#2c333a" cabin="#d7dee6" truck />
      </group>
      <group ref={barrier} visible={false}>
        <Block args={[1.7, 0.7, 0.42]} position={[0, 0.42, 0]} color="#ff7a18" />
        <Block args={[1.4, 0.12, 0.46]} position={[0, 0.55, 0]} color="#1b1e22" shell={false} />
      </group>
      <group ref={fuel} visible={false}>
        <mesh position={[0, 0.48, 0]} material={toon("#ff3b30")}>
          <boxGeometry args={[0.46, 0.55, 0.34]} />
        </mesh>
        <mesh position={[0, 0.48, 0]} scale={1.08} material={inkShell}>
          <boxGeometry args={[0.46, 0.55, 0.34]} />
        </mesh>
        <Block args={[0.16, 0.12, 0.16]} position={[0, 0.84, 0]} color="#1b1e22" shell={false} />
      </group>
      <group ref={coin} visible={false}>
        <mesh position={[0, 0.85, 0]} material={toon("#ffd000")}>
          <cylinderGeometry args={[0.28, 0.28, 0.08, 12]} />
        </mesh>
      </group>
      <group ref={box} visible={false}>
        <Block args={[0.62, 0.62, 0.62]} position={[0, 0.7, 0]} color="#ffe14a" />
        <Block args={[0.18, 0.18, 0.66]} position={[0, 0.7, 0]} color="#ff3b30" shell={false} />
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
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[18, -0.08, -70]} material={toon("#1f8fd6")}>
        <planeGeometry args={[42, 220]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-16, -0.02, -70]} material={toon("#3cab4a")}>
        <planeGeometry args={[22, 220]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -60]} material={toon("#3a424c")}>
        <planeGeometry args={[LANE_W * 5 + 1.6, 200]} />
      </mesh>
      <mesh position={[-(LANE_W * 2.5 + 0.55), 0.35, -50]} material={toon("#d5dbe2")}>
        <boxGeometry args={[0.18, 0.7, 160]} />
      </mesh>
      <mesh position={[LANE_W * 2.5 + 0.55, 0.35, -50]} material={toon("#d5dbe2")}>
        <boxGeometry args={[0.18, 0.7, 160]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-(LANE_W * 2.5 - 0.15), 0.03, -60]} material={toon("#ffe14a")}>
        <planeGeometry args={[0.12, 190]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[LANE_W * 2.5 - 0.15, 0.03, -60]} material={toon("#ffe14a")}>
        <planeGeometry args={[0.12, 190]} />
      </mesh>
    </group>
  );
}

function Dashes() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const lines = 4;
  const rows = 36;
  const count = lines * rows;
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const period = 5.2;
    const shift = sim.scroll % period;
    for (let i = 0; i < count; i++) {
      const line = i % lines;
      const row = Math.floor(i / lines);
      const z = 10 - row * period - shift;
      dummy.position.set((line - 1.5) * LANE_W, 0.04, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, count]}>
      <boxGeometry args={[0.16, 0.03, 1.7]} />
      <meshBasicMaterial color="#f4f7fb" />
    </instancedMesh>
  );
}

function Coast() {
  const trees = useRef<THREE.InstancedMesh>(null);
  const hills = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = 26;
  useFrame(() => {
    const period = 14;
    const shift = sim.scroll % period;
    for (let i = 0; i < count; i++) {
      const z = 12 - (i % 13) * period - shift;
      const side = i < 13 ? -1 : 1;
      const x = side < 0 ? -10.5 - (i % 3) * 1.4 : 11 + (i % 4) * 2.2;
      dummy.position.set(x, side < 0 ? 1.3 : 0.35, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, side < 0 ? 1.4 + (i % 3) * 0.35 : 0.4, 1);
      dummy.updateMatrix();
      if (side < 0) trees.current?.setMatrixAt(i % 13, dummy.matrix);
      else hills.current?.setMatrixAt(i % 13, dummy.matrix);
    }
    if (trees.current) trees.current.instanceMatrix.needsUpdate = true;
    if (hills.current) hills.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <group>
      <instancedMesh ref={trees} args={[undefined, undefined, 13]}>
        <coneGeometry args={[0.9, 2.4, 6]} />
        <meshToonMaterial color="#1f8a32" gradientMap={gradientMap} />
      </instancedMesh>
      <instancedMesh ref={hills} args={[undefined, undefined, 13]}>
        <sphereGeometry args={[1.4, 8, 6]} />
        <meshToonMaterial color="#8fd0ea" gradientMap={gradientMap} />
      </instancedMesh>
    </group>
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
    scene.fog = new THREE.Fog("#c5e9fb", 40, 150);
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
    desired.set(sim.x * 0.18, 11.2, 16.6);
    if (sim.shake > 0) {
      desired.x += (Math.random() - 0.5) * sim.shake * 0.45;
      desired.y += (Math.random() - 0.5) * sim.shake * 0.2;
    }
    camera.position.lerp(desired, 1 - Math.exp(-6 * dt));
    look.set(sim.x * 0.04, 0.35, -26);
    camera.lookAt(look);
    if (camera instanceof THREE.PerspectiveCamera) {
      const target = sim.boost > 0 || sim.rush > 0 ? 58 : 50;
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
      <Coast />
      <Player />
      <Vortex />
      {sim.actors.map((_, index) => (
        <Actor key={index} index={index} />
      ))}
      <Sparks />
      <Rig />
    </>
  );
}

export function RaceCanvas() {
  return (
    <Canvas
      dpr={[1, 1.5]}
      camera={{ position: [0, 11.2, 16.6], fov: 48, near: 0.1, far: 220 }}
      gl={{ antialias: true, powerPreference: "high-performance" }}
    >
      <Scene />
    </Canvas>
  );
}
