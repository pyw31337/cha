import { useMemo, useRef } from "react";
import { RoundedBox } from "@react-three/drei";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  blobShadowMat,
  carGlass,
  chromeMat,
  darkMat,
  glow,
  hubMat,
  paint,
  softGlowTexture,
  tireMat,
  toonMaterial,
} from "@/game/theme3d";
import { Inkify } from "@/game/ink";
import { sim } from "@/game/sim";
import type { VehicleId } from "@/game/vehicles";

type Vec3 = [number, number, number];
export type WheelCollector = (g: THREE.Group | null, i: number) => void;

export function Box({
  size,
  pos,
  mat,
  rot,
  shadow,
}: {
  size: Vec3;
  pos?: Vec3;
  mat: THREE.Material;
  rot?: Vec3;
  shadow?: boolean;
}) {
  return (
    <mesh position={pos} rotation={rot} material={mat} castShadow={shadow} receiveShadow={shadow}>
      <boxGeometry args={size} />
    </mesh>
  );
}

export function RoundBox({
  size,
  pos,
  mat,
  rot,
  radius = 0.14,
  shadow,
}: {
  size: Vec3;
  pos?: Vec3;
  mat: THREE.Material;
  rot?: Vec3;
  radius?: number;
  shadow?: boolean;
}) {
  return (
    <RoundedBox
      args={size}
      radius={radius}
      smoothness={4}
      bevelSegments={4}
      position={pos}
      rotation={rot}
      material={mat}
      castShadow={shadow}
      receiveShadow={shadow}
    />
  );
}

export function Wheel({
  x,
  z,
  r = 0.36,
  w = 0.26,
  hub = hubMat,
  onWheel,
  index,
}: {
  x: number;
  z: number;
  r?: number;
  w?: number;
  hub?: THREE.Material;
  onWheel?: WheelCollector;
  index: number;
}) {
  return (
    <group
      position={[x, r, z]}
      ref={(g) => {
        onWheel?.(g, index);
      }}
    >
      {/* v8 high-poly: 24-seg tire + rounded shoulder torus + alloy lip */}
      <mesh rotation={[0, 0, Math.PI / 2]} material={tireMat}>
        <cylinderGeometry args={[r, r, w, 24]} />
      </mesh>
      {[1, -1].map((s) => (
        <mesh key={s} position={[s * (w * 0.5 - 0.02), 0, 0]} rotation={[0, Math.PI / 2, 0]} material={tireMat}>
          <torusGeometry args={[r * 0.86, r * 0.14, 8, 24]} />
        </mesh>
      ))}
      <mesh rotation={[0, 0, Math.PI / 2]} material={hub}>
        <cylinderGeometry args={[r * 0.58, r * 0.58, w + 0.03, 24]} />
      </mesh>
      {[1, -1].map((s) => (
        <mesh key={`lip-${s}`} position={[s * (w * 0.5 + 0.006), 0, 0]} rotation={[0, Math.PI / 2, 0]} material={chromeMat}>
          <torusGeometry args={[r * 0.6, r * 0.05, 8, 24]} />
        </mesh>
      ))}
    </group>
  );
}

function LampPlane({ pos, rot, size, color = "#fff8dc" }: { pos: Vec3; rot?: Vec3; size: [number, number]; color?: string }) {
  return (
    <mesh position={pos} rotation={rot} material={glow(color)}>
      <planeGeometry args={size} />
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/* Hero vehicles (100% original procedural bodies)                     */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* GV80 detailed procedural SUV (based on the reference photos)        */
/* ------------------------------------------------------------------ */

let _genesisTex: THREE.CanvasTexture | null = null;
function genesisLetteringTexture() {
  if (_genesisTex) return _genesisTex;
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    g.clearRect(0, 0, 512, 64);
    g.fillStyle = "#4a5058";
    g.font = "700 42px 'IBM Plex Sans KR', Arial, sans-serif";
    g.textBaseline = "middle";
    const letters = "GENESIS".split("");
    const gap = 512 / (letters.length + 0.4);
    letters.forEach((ch, i) => {
      g.fillText(ch, 18 + i * gap, 34);
    });
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _genesisTex = tex;
  return tex;
}

let _plateTex: THREE.CanvasTexture | null = null;
function gv80PlateTexture() {
  if (_plateTex) return _plateTex;
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 64;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#f7f8fa";
    g.fillRect(0, 0, 256, 64);
    g.strokeStyle = "#20242a";
    g.lineWidth = 6;
    g.strokeRect(3, 3, 250, 58);
    g.fillStyle = "#15181d";
    g.font = "800 38px 'Black Han Sans', Arial, sans-serif";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("GV80", 128, 35);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _plateTex = tex;
  return tex;
}

let _grilleTex: THREE.CanvasTexture | null = null;
function crestGrilleTexture() {
  if (_grilleTex) return _grilleTex;
  const s = 128;
  const c = document.createElement("canvas");
  c.width = s;
  c.height = s;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#12151a";
    g.fillRect(0, 0, s, s);
    // diamond mesh lattice (the signature crest grille)
    g.strokeStyle = "#9aa3ad";
    g.lineWidth = 3;
    const step = 16;
    for (let i = -s; i < s * 2; i += step) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i + s, s);
      g.stroke();
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i - s, s);
      g.stroke();
    }
    g.fillStyle = "rgba(20,23,28,0.72)";
    for (let y = step / 2; y < s; y += step) {
      for (let x = step / 2; x < s; x += step) {
        g.beginPath();
        g.arc(x, y, 3.2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _grilleTex = tex;
  return tex;
}

/** Big 10-spoke gunmetal wheel (v8 high-poly: lathe tire, alloy lip, brake disc & caliper). */
const _gv80Geos: {
  tire?: THREE.LatheGeometry;
  lip?: THREE.TorusGeometry;
  spoke?: THREE.BoxGeometry;
  disc?: THREE.CylinderGeometry;
  hub?: THREE.CylinderGeometry;
  hubRing?: THREE.TorusGeometry;
  barrel?: THREE.CylinderGeometry;
} = {};
function gv80WheelGeos(r: number, w: number) {
  if (!_gv80Geos.tire) {
    const profile = [
      new THREE.Vector2(r * 0.62, -w / 2),
      new THREE.Vector2(r * 0.86, -w / 2),
      new THREE.Vector2(r * 0.975, -w * 0.33),
      new THREE.Vector2(r, -w * 0.18),
      new THREE.Vector2(r, w * 0.18),
      new THREE.Vector2(r * 0.975, w * 0.33),
      new THREE.Vector2(r * 0.86, w / 2),
      new THREE.Vector2(r * 0.62, w / 2),
    ];
    _gv80Geos.tire = new THREE.LatheGeometry(profile, 48);
    _gv80Geos.lip = new THREE.TorusGeometry(r * 0.655, r * 0.042, 12, 44);
    _gv80Geos.spoke = new THREE.BoxGeometry(w * 1.05, r * 0.4, r * 0.078);
    _gv80Geos.disc = new THREE.CylinderGeometry(r * 0.46, r * 0.46, 0.026, 32);
    _gv80Geos.hub = new THREE.CylinderGeometry(r * 0.21, r * 0.21, w + 0.08, 24);
    _gv80Geos.hubRing = new THREE.TorusGeometry(r * 0.21, r * 0.026, 8, 28);
    _gv80Geos.barrel = new THREE.CylinderGeometry(r * 0.63, r * 0.63, w * 0.8, 36, 1, true);
  }
  return _gv80Geos as Required<typeof _gv80Geos>;
}

function Gv80Wheel({
  x,
  z,
  r = 0.44,
  w = 0.3,
  onWheel,
  index,
}: {
  x: number;
  z: number;
  r?: number;
  w?: number;
  onWheel?: WheelCollector;
  index: number;
}) {
  const rimLight = paint("#b9c3cf", { roughness: 0.26, metalness: 0.85, clearcoat: 0.6, clearcoatRoughness: 0.12 });
  const caliper = paint("#e5322c", { roughness: 0.45, metalness: 0.15 });
  const discMat = paint("#8a94a3", { roughness: 0.32, metalness: 0.9 });
  const g = gv80WheelGeos(r, w);
  return (
    <group
      position={[x, r, z]}
      ref={(gr) => {
        onWheel?.(gr, index);
      }}
    >
      {/* 48-seg lathe tire with rounded shoulders */}
      <mesh geometry={g.tire} rotation={[0, 0, Math.PI / 2]} material={tireMat} castShadow />
      {/* inner rim barrel */}
      <mesh geometry={g.barrel} rotation={[0, 0, Math.PI / 2]} material={darkMat} />
      {/* brake disc + caliper peek */}
      <mesh geometry={g.disc} position={[w * 0.16, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={discMat} />
      <mesh position={[w * 0.22, r * 0.27, r * 0.3]} material={caliper}>
        <boxGeometry args={[w * 0.42, r * 0.34, r * 0.22]} />
      </mesh>
      {/* alloy rim lip rings */}
      {[1, -1].map((side) => (
        <mesh key={side} geometry={g.lip} position={[side * (w * 0.5 + 0.006), 0, 0]} rotation={[0, Math.PI / 2, 0]} material={rimLight} />
      ))}
      {/* 10 slim silver spokes (5 twin pairs) */}
      {Array.from({ length: 10 }, (_, i) => {
        const a = (i * Math.PI * 2) / 10 + (i % 2 === 0 ? 0.03 : -0.03);
        return (
          <mesh
            key={i}
            geometry={g.spoke}
            position={[0, Math.cos(a) * r * 0.36, Math.sin(a) * r * 0.36]}
            rotation={[a, 0, 0]}
            material={rimLight}
            castShadow
          />
        );
      })}
      {/* hub cap (dark, slightly proud) with silver ring */}
      <mesh geometry={g.hub} rotation={[0, 0, Math.PI / 2]} material={darkMat} />
      {[1, -1].map((side) => (
        <mesh
          key={`ring-${side}`}
          geometry={g.hubRing}
          position={[side * (w * 0.5 + 0.03), 0, 0]}
          rotation={[0, Math.PI / 2, 0]}
          material={rimLight}
        />
      ))}
    </group>
  );
}

/** Outward-facing quad geometry from 4 corners (order: BL, BR, TR, TL seen from outside). */
function quadGeo(a: Vec3, b: Vec3, c: Vec3, d: Vec3) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([...a, ...b, ...c, ...d]), 3));
  g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 1, 1, 0, 1]), 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

/** Half-width of the extruded GV80 body at height y (matches the greenhouse taper). */
function gv80HalfWidth(y: number) {
  return 0.95 * (1 - THREE.MathUtils.clamp((y - 1.08) / 0.76, 0, 1) * 0.11);
}

function Gv80Model({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  /* v8 PBR: 흰색 GV80 차체 = 다층 클리어코트 펄 도장 */
  const main = paint(body, { roughness: 0.3, metalness: 0.38, clearcoat: 0.9, clearcoatRoughness: 0.06, envMapIntensity: 1.05 });
  const trim = paint(accent, { roughness: 0.26, metalness: 0.78, clearcoat: 0.7, clearcoatRoughness: 0.1 });
  const blackGloss = paint("#171a1f", { roughness: 0.18, metalness: 0.55, clearcoat: 1, clearcoatRoughness: 0.04 });
  const glass = paint("#0d2338", { roughness: 0.04, metalness: 0.9, clearcoat: 1, clearcoatRoughness: 0.02, transparent: true, opacity: 0.74, side: THREE.DoubleSide, envMapIntensity: 1.6 });
  const plateTex = useMemo(() => gv80PlateTexture(), []);
  const nameTex = useMemo(() => genesisLetteringTexture(), []);
  const grilleTex = useMemo(() => crestGrilleTexture(), []);
  /* 5. Emissive: 테일램프·헤드램프는 HDR(>1) 색 → Bloom 이 자연스럽게 번진다 */
  const brakeMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 0.2, 0.15), toneMapped: false }), []);
  const brakeGlowMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff3b2b",
        transparent: true,
        opacity: 0.18,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    [],
  );
  const lampMat = useMemo(() => new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.85, 1.55), toneMapped: false }), []);
  const brakeRef = useRef(0);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const target = sim.status === "play" && (sim.stun > 0 || sim.crashShake > 0 || sim.speed < 14) ? 1 : 0;
    brakeRef.current += (target - brakeRef.current) * (1 - Math.exp(-12 * dt));
    const b = brakeRef.current;
    brakeMat.color.setRGB(1.4 + b * 0.9, 0.18 + b * 0.45, 0.14 + b * 0.28);
    brakeGlowMat.opacity = 0.2 + b * 0.62;
  });

  /* parabolic SUV silhouette extruded across the width (shape x = -z world, y = up) */
  const bodyGeo = useMemo(() => {
    const pts: [number, number][] = [
      [-2.44, 0.34],
      [-2.52, 0.62],
      [-2.52, 1.02],
      [-2.42, 1.28],
      [-2.28, 1.46],
      [-1.62, 1.70],
      [-0.6, 1.82],
      [0.14, 1.84],
      [0.42, 1.78],
      [1.04, 1.28],
      [1.46, 1.15],
      [2.16, 1.02],
      [2.48, 0.88],
      [2.52, 0.6],
      [2.4, 0.38],
      [2.1, 0.3],
      [1.85, 0.3],
      [-1.9, 0.3],
      [-2.34, 0.32],
    ];
    const shape = new THREE.Shape();
    /* v8 high-poly: 루프라인(pts 4..10)을 Catmull-Rom 스플라인으로 촘촘히 다시 샘플링해 곡면을 매끄럽게 */
    pts.slice(0, 4).forEach(([x, y], i) => {
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    const roofSamples = new THREE.SplineCurve(pts.slice(4, 11).map(([x, y]) => new THREE.Vector2(x, y))).getPoints(36);
    roofSamples.forEach((p) => shape.lineTo(p.x, p.y));
    pts.slice(11).forEach(([x, y]) => shape.lineTo(x, y));
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 1.8,
      bevelEnabled: true,
      bevelThickness: 0.06,
      bevelSize: 0.06,
      bevelSegments: 4,
      curveSegments: 12,
    });
    geo.translate(0, 0, -0.9);
    geo.rotateY(Math.PI / 2);
    /* taper the greenhouse so the SUV reads as a curved parabola, not a box */
    const posAttr = geo.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < posAttr.count; i++) {
      const y = posAttr.getY(i);
      const t = THREE.MathUtils.clamp((y - 1.08) / 0.76, 0, 1);
      posAttr.setX(i, posAttr.getX(i) * (1 - t * 0.11));
    }
    geo.computeVertexNormals();
    return geo;
  }, []);

  /*
   * Glass panels are built as explicit quads that sit ON the silhouette slope
   * (offset along the surface normal). The old flat planes poked through the
   * extruded shell, which produced the diagonal Z-fighting / clipped rear glass.
   */
  const glassGeos = useMemo(() => {
    const rear = quadGeo([-0.765, 1.531, 2.359], [0.765, 1.531, 2.359], [0.725, 1.799, 1.637], [-0.725, 1.799, 1.637]);
    const rearFrame = quadGeo([-0.81, 1.499, 2.388], [0.81, 1.499, 2.388], [0.775, 1.794, 1.594], [-0.775, 1.794, 1.594]);
    const front = quadGeo([0.78, 1.339, -1.103], [-0.78, 1.339, -1.103], [-0.725, 1.854, -0.464], [0.725, 1.854, -0.464]);
    const frontFrame = quadGeo([0.82, 1.297, -1.118], [-0.82, 1.297, -1.118], [-0.775, 1.86, -0.42], [0.775, 1.86, -0.42]);
    const qxBot = gv80HalfWidth(1.32) + 0.008;
    const qxTop = gv80HalfWidth(1.66) + 0.008;
    const quarterR = quadGeo(
      [qxBot, 1.32, 0.88],
      [qxBot, 1.32, 1.64],
      [qxTop, 1.66, 1.48],
      [qxTop, 1.66, 0.94],
    );
    const quarterL = quadGeo(
      [-qxBot, 1.32, 0.88],
      [-qxBot, 1.32, 1.64],
      [-qxTop, 1.66, 1.48],
      [-qxTop, 1.66, 0.94],
    );
    return { rear, rearFrame, front, frontFrame, quarterR, quarterL };
  }, []);

  const grilleMesh = useMemo(
    () => (
      <mesh position={[0, 0.8, -2.576]} rotation={[0, Math.PI, 0]}>
        <planeGeometry args={[1.04, 0.34]} />
        <meshBasicMaterial map={grilleTex} toneMapped={false} />
      </mesh>
    ),
    [grilleTex],
  );

  const sideGlassX = 0.902;
  const sideTilt = 0.118;

  return (
    <group>
      {/* extruded parabolic body shell */}
      <mesh geometry={bodyGeo} material={main} castShadow receiveShadow />

      {/* =============================== REAR =============================== */}
      {/* rear window frame (dark seal) + rear glass conforming to the tailgate slope */}
      <mesh geometry={glassGeos.rearFrame} material={blackGloss} />
      <mesh geometry={glassGeos.rear} material={glass} />
      {/* rear wiper (lies on the glass plane) */}
      <mesh position={[0.08, 1.585, 2.16]} rotation={[-1.214, 0, 0.06]} material={darkMat}>
        <boxGeometry args={[0.5, 0.03, 0.032]} />
      </mesh>
      <mesh position={[-0.15, 1.53, 2.24]} rotation={[Math.PI / 2, 0, 0]} material={darkMat}>
        <cylinderGeometry args={[0.035, 0.035, 0.05, 8]} />
      </mesh>
      {/* roof spoiler + thin high-mount brake light */}
      <RoundBox size={[1.34, 0.05, 0.26]} pos={[0, 1.838, 1.75]} mat={main} radius={0.024} shadow />
      <Box size={[1.3, 0.03, 0.06]} pos={[0, 1.812, 1.87]} mat={blackGloss} />
      <mesh position={[0, 1.79, 1.865]} material={brakeMat}>
        <boxGeometry args={[0.46, 0.028, 0.03]} />
      </mesh>
      {/* shark fin antenna + silver roof rails */}
      <mesh position={[0, 1.90, 0.82]} scale={[0.55, 1, 1.7]} material={main}>
        <coneGeometry args={[0.07, 0.2, 4]} />
      </mesh>
      {[1, -1].map((side) => (
        <group key={side}>
          <Box size={[0.04, 0.04, 1.66]} pos={[side * 0.6, 1.874, -0.2]} mat={trim} />
          <Box size={[0.03, 0.05, 0.09]} pos={[side * 0.6, 1.85, -0.85]} mat={darkMat} />
          <Box size={[0.03, 0.05, 0.09]} pos={[side * 0.6, 1.85, 0.42]} mat={darkMat} />
        </group>
      ))}
      {/* signature two-line (quad) tail lamps — two crisp red LED bars per side + corner wrap */}
      {[1, -1].map((side) => (
        <group key={side}>
          {/* dark bezel housing that frames the two lines */}
          <mesh position={[side * 0.58, 1.115, 2.528]} material={blackGloss}>
            <boxGeometry args={[0.82, 0.26, 0.06]} />
          </mesh>
          <mesh position={[side * 0.58, 1.115, 2.556]} material={paint("#3b0d0d", { roughness: 0.4 })}>
            <boxGeometry args={[0.76, 0.21, 0.03]} />
          </mesh>
          {/* upper LED line */}
          <mesh position={[side * 0.58, 1.172, 2.576]} material={brakeMat}>
            <boxGeometry args={[0.72, 0.05, 0.03]} />
          </mesh>
          {/* lower LED line — separated by a clean dark gap */}
          <mesh position={[side * 0.58, 1.058, 2.578]} material={brakeMat}>
            <boxGeometry args={[0.72, 0.05, 0.03]} />
          </mesh>
          {/* hot white-red core hairline inside each bar */}
          <mesh position={[side * 0.58, 1.172, 2.594]} material={lampMat}>
            <boxGeometry args={[0.68, 0.014, 0.012]} />
          </mesh>
          <mesh position={[side * 0.58, 1.058, 2.594]} material={lampMat}>
            <boxGeometry args={[0.68, 0.014, 0.012]} />
          </mesh>
          {/* wrap-around: the two lines continue onto the rear quarter panel */}
          <mesh position={[side * 0.9, 1.172, 2.4]} material={brakeMat}>
            <boxGeometry args={[0.03, 0.05, 0.2]} />
          </mesh>
          <mesh position={[side * 0.9, 1.058, 2.4]} material={brakeMat}>
            <boxGeometry args={[0.03, 0.05, 0.2]} />
          </mesh>
          {/* brake glow bloom (soft additive halo so the two-line LED signature reads at distance) */}
          <mesh position={[side * 0.58, 1.115, 2.6]} material={brakeGlowMat}>
            <planeGeometry args={[0.98, 0.4]} />
          </mesh>
          <sprite position={[side * 0.58, 1.115, 2.7]} scale={[0.95, 0.42, 1]}>
            <spriteMaterial
              map={softGlowTexture()}
              color="#ff3b26"
              transparent
              opacity={0.34}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>
          {/* horizontal chrome tailgate trim */}
          <Box size={[0.5, 0.03, 0.025]} pos={[side * 0.52, 0.86, 2.562]} mat={chromeMat} />
        </group>
      ))}
      {/* thin center reflector strip linking both lamps */}
      <mesh position={[0, 1.065, 2.558]} material={brakeMat}>
        <boxGeometry args={[0.5, 0.028, 0.03]} />
      </mesh>
      {/* GENESIS lettering on the upper tailgate */}
      <mesh position={[0, 1.35, 2.43]} rotation={[-0.7, 0, 0]}>
        <planeGeometry args={[0.86, 0.105]} />
        <meshBasicMaterial map={nameTex} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* GV80 plate */}
      <mesh position={[0, 0.93, 2.565]} rotation={[0.06, 0, 0]}>
        <planeGeometry args={[0.56, 0.145]} />
        <meshBasicMaterial map={plateTex} toneMapped={false} />
      </mesh>
      {/* black glossy rear diffuser with fins */}
      <Box size={[1.5, 0.2, 0.14]} pos={[0, 0.42, 2.53]} mat={blackGloss} />
      {[-0.36, 0, 0.36].map((x) => (
        <Box key={x} size={[0.04, 0.2, 0.16]} pos={[x, 0.4, 2.55]} mat={blackGloss} />
      ))}
      {/* dual pentagonal chrome exhaust tips */}
      {[1, -1].map((side) => (
        <group key={side} position={[side * 0.62, 0.46, 2.58]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={chromeMat}>
            <cylinderGeometry args={[0.1, 0.1, 0.16, 5]} />
          </mesh>
          <mesh position={[0, 0, 0.05]} rotation={[Math.PI / 2, 0, 0]} material={darkMat}>
            <cylinderGeometry args={[0.068, 0.068, 0.16, 5]} />
          </mesh>
        </group>
      ))}
      <Box size={[1.6, 0.04, 0.05]} pos={[0, 0.69, 2.555]} mat={chromeMat} />

      {/* =============================== SIDE =============================== */}
      {[1, -1].map((side) => (
        <group key={side}>
          {/* front + rear door glass (flush boxes on the tapered greenhouse) */}
          <mesh position={[side * sideGlassX, 1.49, -0.44]} rotation={[0, 0, side * sideTilt]} material={glass}>
            <boxGeometry args={[0.024, 0.36, 0.84]} />
          </mesh>
          <mesh position={[side * sideGlassX, 1.49, 0.435]} rotation={[0, 0, side * sideTilt]} material={glass}>
            <boxGeometry args={[0.024, 0.36, 0.85]} />
          </mesh>
          {/* quarter glass triangle (D-pillar) — flush quad, no clipping */}
          <mesh geometry={side > 0 ? glassGeos.quarterR : glassGeos.quarterL} material={glass} />
          {/* chrome beltline */}
          <Box size={[0.024, 0.032, 2.58]} pos={[side * (gv80HalfWidth(1.3) + 0.007), 1.3, 0.3]} mat={chromeMat} />
          {/* D-pillar chrome line */}
          <Box size={[0.024, 0.36, 0.03]} pos={[side * 0.886, 1.49, 1.56]} rot={[-0.34, 0, 0]} mat={trim} />
          {/* B/C pillars */}
          <Box size={[0.028, 0.38, 0.055]} pos={[side * sideGlassX, 1.49, -0.015]} rot={[0, 0, side * sideTilt]} mat={blackGloss} />
          <Box size={[0.028, 0.38, 0.05]} pos={[side * sideGlassX, 1.49, 0.875]} rot={[0, 0, side * sideTilt]} mat={blackGloss} />
          {/* side mirrors (v8: 둥근 하우징 + 암) */}
          <RoundBox size={[0.22, 0.12, 0.15]} pos={[side * 1.04, 1.3, -0.8]} mat={main} radius={0.05} shadow />
          <RoundBox size={[0.12, 0.05, 0.1]} pos={[side * 0.94, 1.26, -0.8]} mat={darkMat} radius={0.02} />
          <RoundBox size={[0.15, 0.085, 0.02]} pos={[side * 1.04, 1.3, -0.72]} mat={blackGloss} radius={0.008} />
          {/* door handles */}
          <RoundBox size={[0.035, 0.045, 0.2]} pos={[side * 0.948, 1.14, -0.42]} mat={trim} radius={0.012} />
          <RoundBox size={[0.035, 0.045, 0.2]} pos={[side * 0.948, 1.14, 0.56]} mat={trim} radius={0.012} />
          {/* door seam lines */}
          <Box size={[0.015, 0.62, 0.02]} pos={[side * 0.955, 0.86, -0.02]} mat={blackGloss} />
          <Box size={[0.015, 0.62, 0.02]} pos={[side * 0.955, 0.86, 0.86]} mat={blackGloss} />
          {/* lower chrome side molding */}
          <Box size={[0.02, 0.05, 2.9]} pos={[side * 0.957, 0.54, 0.02]} mat={chromeMat} />
          {/* front fender twin side turn-signal garnish */}
          <Box size={[0.02, 0.03, 0.24]} pos={[side * 0.957, 1.0, -0.95]} mat={chromeMat} />
          <Box size={[0.02, 0.03, 0.24]} pos={[side * 0.957, 0.93, -0.95]} mat={trim} />
          {/* wheel arch flares (body color + dark inner lip) — v8: 40-seg smooth arches */}
          {[-1.48, 1.42].map((wz) => (
            <group key={wz} position={[side * 0.94, 0.46, wz]}>
              <mesh rotation={[0, Math.PI / 2, 0]} material={main} castShadow>
                <torusGeometry args={[0.52, 0.055, 12, 40, Math.PI]} />
              </mesh>
              <mesh position={[side * 0.018, 0, 0]} rotation={[0, Math.PI / 2, 0]} material={blackGloss}>
                <torusGeometry args={[0.485, 0.042, 12, 40, Math.PI]} />
              </mesh>
            </group>
          ))}
          {/* rocker cladding */}
          <Box size={[0.035, 0.13, 2.4]} pos={[side * 0.958, 0.38, 0.02]} mat={blackGloss} />
        </group>
      ))}

      {/* windshield glass + frame on the raked A-pillar slope */}
      <mesh geometry={glassGeos.frontFrame} material={blackGloss} />
      <mesh geometry={glassGeos.front} material={glass} />

      {/* wheels: large 5-spoke gunmetal */}
      <Gv80Wheel x={0.88} z={-1.48} onWheel={onWheel} index={0} />
      <Gv80Wheel x={-0.88} z={-1.48} onWheel={onWheel} index={1} />
      <Gv80Wheel x={0.88} z={1.42} onWheel={onWheel} index={2} />
      <Gv80Wheel x={-0.88} z={1.42} onWheel={onWheel} index={3} />

      {/* =============================== FRONT ============================== */}
      {/* crest shield grille with diamond lattice */}
      <mesh position={[0, 0.8, -2.566]} rotation={[0, Math.PI, 0]} material={blackGloss}>
        <planeGeometry args={[1.1, 0.4]} />
      </mesh>
      {grilleMesh}
      {/* chrome grille surround (v8: beveled chrome frame) */}
      <RoundBox size={[1.18, 0.06, 0.07]} pos={[0, 0.985, -2.555]} mat={chromeMat} radius={0.022} />
      <RoundBox size={[1.08, 0.06, 0.07]} pos={[0, 0.615, -2.565]} mat={chromeMat} radius={0.022} />
      <RoundBox size={[0.07, 0.4, 0.07]} pos={[0.57, 0.8, -2.565]} mat={chromeMat} radius={0.022} />
      <RoundBox size={[0.07, 0.4, 0.07]} pos={[-0.57, 0.8, -2.565]} mat={chromeMat} radius={0.022} />
      {/* hood crest emblem */}
      <mesh position={[0, 1.13, -2.24]} rotation={[-1.25, 0, 0]} material={chromeMat}>
        <cylinderGeometry args={[0.045, 0.045, 0.02, 4]} />
      </mesh>
      {/* two-line (quad) LED head lamps — thin crisp white lines in a dark bezel + fender signature */}
      {[1, -1].map((side) => (
        <group key={side}>
          {/* dark housing */}
          <Box size={[0.56, 0.24, 0.05]} pos={[side * 0.74, 0.955, -2.548]} mat={blackGloss} />
          <Box size={[0.5, 0.18, 0.02]} pos={[side * 0.74, 0.955, -2.572]} mat={paint("#0b0d11", { roughness: 0.3 })} />
          {/* upper + lower LED line (thin, sharp) */}
          <mesh position={[side * 0.74, 0.992, -2.586]} rotation={[0, Math.PI, 0]} material={lampMat}>
            <planeGeometry args={[0.46, 0.034]} />
          </mesh>
          <mesh position={[side * 0.74, 0.918, -2.586]} rotation={[0, Math.PI, 0]} material={lampMat}>
            <planeGeometry args={[0.46, 0.032]} />
          </mesh>
          {/* outer corner tip that wraps around the fender */}
          <mesh position={[side * 0.952, 0.992, -2.5]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]} material={lampMat}>
            <planeGeometry args={[0.12, 0.032]} />
          </mesh>
          <mesh position={[side * 0.952, 0.918, -2.5]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]} material={lampMat}>
            <planeGeometry args={[0.12, 0.03]} />
          </mesh>
          {/* two-line side signature repeater running back along the front fender */}
          <mesh position={[side * 0.958, 0.992, -2.31]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]} material={lampMat}>
            <planeGeometry args={[0.34, 0.032]} />
          </mesh>
          <mesh position={[side * 0.958, 0.922, -2.31]} rotation={[0, side > 0 ? -Math.PI / 2 : Math.PI / 2, 0]} material={lampMat}>
            <planeGeometry args={[0.34, 0.03]} />
          </mesh>
          {/* soft lamp bloom */}
          <sprite position={[side * 0.74, 0.955, -2.64]} scale={[1.15, 0.72, 1]}>
            <spriteMaterial
              map={softGlowTexture()}
              color="#fff4cf"
              transparent
              opacity={0.34}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>
        </group>
      ))}
      {/* lower air intakes + chrome lip */}
      <Box size={[0.36, 0.22, 0.05]} pos={[0.72, 0.49, -2.535]} mat={blackGloss} />
      <Box size={[0.36, 0.22, 0.05]} pos={[-0.72, 0.49, -2.535]} mat={blackGloss} />
      <Box size={[1.72, 0.05, 0.06]} pos={[0, 0.37, -2.495]} mat={chromeMat} />
      {/* hood crease lines */}
      <Box size={[0.025, 0.015, 0.86]} pos={[0.4, 1.13, -1.78]} rot={[-0.184, 0, 0]} mat={trim} />
      <Box size={[0.025, 0.015, 0.86]} pos={[-0.4, 1.13, -1.78]} rot={[-0.184, 0, 0]} mat={trim} />
    </group>
  );
}

function SportModel({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  const main = paint(body, { roughness: 0.25, metalness: 0.5 });
  const stripe = paint(accent, { roughness: 0.4, metalness: 0.2 });
  return (
    <group>
      <RoundBox size={[1.88, 0.44, 4.3]} pos={[0, 0.6, 0]} mat={main} radius={0.2} shadow />
      <RoundBox size={[1.7, 0.26, 1.3]} pos={[0, 0.74, -1.5]} mat={main} radius={0.14} />
      {/* sleek glass canopy */}
      <RoundedBox args={[1.42, 0.46, 1.85]} radius={0.2} smoothness={2} position={[0, 1.02, 0.28]} material={carGlass} />
      <RoundBox size={[1.3, 0.14, 1.2]} pos={[0, 1.26, 0.35]} mat={main} radius={0.07} />
      <Box size={[0.2, 0.05, 3.9]} pos={[0.28, 0.845, -0.05]} mat={stripe} />
      <Box size={[0.2, 0.05, 3.9]} pos={[-0.28, 0.845, -0.05]} mat={stripe} />
      <Box size={[0.2, 0.03, 1.3]} pos={[0.28, 0.87, -1.45]} mat={stripe} />
      <Box size={[0.2, 0.03, 1.3]} pos={[-0.28, 0.87, -1.45]} mat={stripe} />
      {/* spoiler */}
      <Box size={[0.08, 0.28, 0.12]} pos={[0.68, 1.05, 2.0]} mat={darkMat} />
      <Box size={[0.08, 0.28, 0.12]} pos={[-0.68, 1.05, 2.0]} mat={darkMat} />
      <Box size={[1.74, 0.07, 0.42]} pos={[0, 1.22, 2.04]} mat={main} />
      <Box size={[0.05, 0.16, 0.46]} pos={[0.86, 1.24, 2.04]} mat={stripe} />
      <Box size={[0.05, 0.16, 0.46]} pos={[-0.86, 1.24, 2.04]} mat={stripe} />
      {/* lights */}
      <LampPlane pos={[0.64, 0.68, -2.17]} rot={[0, Math.PI, 0]} size={[0.42, 0.07]} />
      <LampPlane pos={[-0.64, 0.68, -2.17]} rot={[0, Math.PI, 0]} size={[0.42, 0.07]} />
      <LampPlane pos={[0, 0.72, 2.16]} size={[1.5, 0.08]} color="#ff2b3a" />
      {/* diffuser + exhaust */}
      <Box size={[1.74, 0.18, 0.18]} pos={[0, 0.42, 2.14]} mat={darkMat} />
      <mesh position={[0.42, 0.45, 2.2]} rotation={[Math.PI / 2, 0, 0]} material={chromeMat}>
        <cylinderGeometry args={[0.07, 0.07, 0.18, 8]} />
      </mesh>
      <mesh position={[-0.42, 0.45, 2.2]} rotation={[Math.PI / 2, 0, 0]} material={chromeMat}>
        <cylinderGeometry args={[0.07, 0.07, 0.18, 8]} />
      </mesh>
      <Box size={[0.2, 0.09, 0.14]} pos={[1.0, 0.98, -0.55]} mat={main} />
      <Box size={[0.2, 0.09, 0.14]} pos={[-1.0, 0.98, -0.55]} mat={main} />
      <Wheel x={0.86} z={-1.36} r={0.36} w={0.3} hub={paint("#22262c", { metalness: 0.7, roughness: 0.3 })} onWheel={onWheel} index={0} />
      <Wheel x={-0.86} z={-1.36} r={0.36} w={0.3} hub={paint("#22262c", { metalness: 0.7, roughness: 0.3 })} onWheel={onWheel} index={1} />
      <Wheel x={0.86} z={1.4} r={0.38} w={0.32} hub={paint("#22262c", { metalness: 0.7, roughness: 0.3 })} onWheel={onWheel} index={2} />
      <Wheel x={-0.86} z={1.4} r={0.38} w={0.32} hub={paint("#22262c", { metalness: 0.7, roughness: 0.3 })} onWheel={onWheel} index={3} />
    </group>
  );
}

function MinivanModel({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  const main = paint(body, { roughness: 0.34, metalness: 0.35 });
  const trim = paint(accent, { roughness: 0.45, metalness: 0.15 });
  return (
    <group>
      <RoundBox size={[1.94, 0.95, 4.6]} pos={[0, 0.96, 0]} mat={main} radius={0.24} shadow />
      <RoundBox size={[1.84, 0.74, 3.4]} pos={[0, 1.66, 0.5]} mat={main} radius={0.22} shadow />
      {/* windows */}
      <Box size={[1.62, 0.68, 0.08]} pos={[0, 1.66, -1.16]} rot={[0.34, 0, 0]} mat={carGlass} />
      <Box size={[1.6, 0.52, 0.08]} pos={[0, 1.7, 2.2]} rot={[-0.1, 0, 0]} mat={carGlass} />
      <Box size={[0.05, 0.46, 2.75]} pos={[0.93, 1.78, 0.55]} mat={carGlass} />
      <Box size={[0.05, 0.46, 2.75]} pos={[-0.93, 1.78, 0.55]} mat={carGlass} />
      <Box size={[0.06, 0.48, 0.12]} pos={[0.945, 1.78, 1.42]} mat={main} />
      <Box size={[0.06, 0.48, 0.12]} pos={[-0.945, 1.78, 1.42]} mat={main} />
      <Box size={[0.06, 0.48, 0.12]} pos={[0.945, 1.78, 0.2]} mat={main} />
      <Box size={[0.06, 0.48, 0.12]} pos={[-0.945, 1.78, 0.2]} mat={main} />
      {/* roof cargo box */}
      <RoundBox size={[1.22, 0.28, 1.6]} pos={[0, 2.2, 0.62]} mat={trim} radius={0.1} shadow />
      <Box size={[1.24, 0.05, 0.1]} pos={[0, 2.24, 0.08]} mat={darkMat} />
      <Box size={[1.24, 0.05, 0.1]} pos={[0, 2.24, 1.16]} mat={darkMat} />
      <Box size={[0.06, 0.08, 1.9]} pos={[0.66, 2.05, 0.5]} mat={darkMat} />
      <Box size={[0.06, 0.08, 1.9]} pos={[-0.66, 2.05, 0.5]} mat={darkMat} />
      {/* front */}
      <Box size={[1.3, 0.26, 0.1]} pos={[0, 0.82, -2.3]} mat={darkMat} />
      <Box size={[1.32, 0.05, 0.12]} pos={[0, 0.96, -2.31]} mat={chromeMat} />
      <LampPlane pos={[0.66, 1.08, -2.31]} rot={[0, Math.PI, 0]} size={[0.4, 0.12]} />
      <LampPlane pos={[-0.66, 1.08, -2.31]} rot={[0, Math.PI, 0]} size={[0.4, 0.12]} />
      <Box size={[1.9, 0.22, 0.16]} pos={[0, 0.5, -2.28]} mat={darkMat} />
      <Box size={[1.9, 0.22, 0.16]} pos={[0, 0.5, 2.28]} mat={darkMat} />
      <LampPlane pos={[0.84, 1.2, 2.31]} size={[0.12, 0.4]} color="#ff2b2b" />
      <LampPlane pos={[-0.84, 1.2, 2.31]} size={[0.12, 0.4]} color="#ff2b2b" />
      <Box size={[0.22, 0.12, 0.14]} pos={[1.04, 1.34, -0.75]} mat={main} />
      <Box size={[0.22, 0.12, 0.14]} pos={[-1.04, 1.34, -0.75]} mat={main} />
      <Wheel x={0.9} z={-1.45} r={0.41} w={0.28} onWheel={onWheel} index={0} />
      <Wheel x={-0.9} z={-1.45} r={0.41} w={0.28} onWheel={onWheel} index={1} />
      <Wheel x={0.9} z={1.48} r={0.41} w={0.28} onWheel={onWheel} index={2} />
      <Wheel x={-0.9} z={1.48} r={0.41} w={0.28} onWheel={onWheel} index={3} />
    </group>
  );
}

function MonsterModel({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  const main = paint(body, { roughness: 0.38, metalness: 0.3 });
  const accentMat = paint(accent, { roughness: 0.4, metalness: 0.2 });
  const goldHub = paint("#ffd24a", { roughness: 0.3, metalness: 0.65 });
  return (
    <group>
      {/* raised chassis */}
      <Box size={[1.5, 0.24, 3.3]} pos={[0, 0.78, 0]} mat={darkMat} shadow />
      <Box size={[0.18, 0.5, 0.18]} pos={[0.8, 0.95, -1.25]} mat={chromeMat} />
      <Box size={[0.18, 0.5, 0.18]} pos={[-0.8, 0.95, -1.25]} mat={chromeMat} />
      <Box size={[0.18, 0.5, 0.18]} pos={[0.8, 0.95, 1.25]} mat={chromeMat} />
      <Box size={[0.18, 0.5, 0.18]} pos={[-0.8, 0.95, 1.25]} mat={chromeMat} />
      <RoundBox size={[1.86, 0.52, 3.0]} pos={[0, 1.28, 0]} mat={main} radius={0.18} shadow />
      <RoundBox size={[1.6, 0.36, 1.05]} pos={[0, 1.48, -1.12]} mat={main} radius={0.14} />
      <RoundBox size={[1.52, 0.58, 1.35]} pos={[0, 1.76, 0.35]} mat={main} radius={0.18} shadow />
      {/* roll cage + light bar */}
      <Box size={[0.1, 0.6, 0.1]} pos={[0.76, 1.95, -0.1]} mat={darkMat} />
      <Box size={[0.1, 0.6, 0.1]} pos={[-0.76, 1.95, -0.1]} mat={darkMat} />
      <Box size={[1.66, 0.1, 0.1]} pos={[0, 2.22, -0.1]} mat={darkMat} />
      <Box size={[1.3, 0.16, 0.16]} pos={[0, 2.32, -0.1]} mat={darkMat} />
      <mesh position={[0.44, 2.32, -0.2]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff3b0")}>
        <cylinderGeometry args={[0.11, 0.11, 0.08, 10]} />
      </mesh>
      <mesh position={[0.15, 2.32, -0.2]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff3b0")}>
        <cylinderGeometry args={[0.11, 0.11, 0.08, 10]} />
      </mesh>
      <mesh position={[-0.15, 2.32, -0.2]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff3b0")}>
        <cylinderGeometry args={[0.11, 0.11, 0.08, 10]} />
      </mesh>
      <mesh position={[-0.44, 2.32, -0.2]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff3b0")}>
        <cylinderGeometry args={[0.11, 0.11, 0.08, 10]} />
      </mesh>
      {/* glass */}
      <Box size={[1.34, 0.46, 0.08]} pos={[0, 1.78, -0.36]} rot={[0.36, 0, 0]} mat={carGlass} />
      <Box size={[1.3, 0.4, 0.08]} pos={[0, 1.78, 1.05]} rot={[-0.22, 0, 0]} mat={carGlass} />
      <Box size={[0.05, 0.36, 1.0]} pos={[0.77, 1.84, 0.35]} mat={carGlass} />
      <Box size={[0.05, 0.36, 1.0]} pos={[-0.77, 1.84, 0.35]} mat={carGlass} />
      {/* bull bar + lights */}
      <Box size={[2.0, 0.26, 0.28]} pos={[0, 1.02, -1.62]} mat={darkMat} />
      <Box size={[0.1, 0.5, 0.12]} pos={[0.55, 1.2, -1.66]} mat={chromeMat} />
      <Box size={[0.1, 0.5, 0.12]} pos={[-0.55, 1.2, -1.66]} mat={chromeMat} />
      <Box size={[0.1, 0.08, 0.12]} pos={[0, 1.22, -1.66]} mat={chromeMat} />
      <mesh position={[0.62, 1.42, -1.67]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff6c8")}>
        <cylinderGeometry args={[0.15, 0.15, 0.1, 12]} />
      </mesh>
      <mesh position={[-0.62, 1.42, -1.67]} rotation={[Math.PI / 2, 0, 0]} material={glow("#fff6c8")}>
        <cylinderGeometry args={[0.15, 0.15, 0.1, 12]} />
      </mesh>
      <LampPlane pos={[0.62, 1.3, 1.52]} size={[0.26, 0.14]} color="#ff2b2b" />
      <LampPlane pos={[-0.62, 1.3, 1.52]} size={[0.26, 0.14]} color="#ff2b2b" />
      {/* flame stripes + exhaust stacks */}
      <Box size={[0.03, 0.16, 2.2]} pos={[0.94, 1.3, 0.1]} mat={accentMat} />
      <Box size={[0.03, 0.16, 2.2]} pos={[-0.94, 1.3, 0.1]} mat={accentMat} />
      <mesh position={[0.74, 2.0, 1.35]} material={chromeMat}>
        <cylinderGeometry args={[0.07, 0.07, 0.9, 8]} />
      </mesh>
      <mesh position={[-0.74, 2.0, 1.35]} material={chromeMat}>
        <cylinderGeometry args={[0.07, 0.07, 0.9, 8]} />
      </mesh>
      <Wheel x={1.0} z={-1.3} r={0.7} w={0.44} hub={goldHub} onWheel={onWheel} index={0} />
      <Wheel x={-1.0} z={-1.3} r={0.7} w={0.44} hub={goldHub} onWheel={onWheel} index={1} />
      <Wheel x={1.0} z={1.3} r={0.7} w={0.44} hub={goldHub} onWheel={onWheel} index={2} />
      <Wheel x={-1.0} z={1.3} r={0.7} w={0.44} hub={goldHub} onWheel={onWheel} index={3} />
    </group>
  );
}

export function HeroVehicle({
  vehicleId,
  body,
  accent,
  onWheel,
}: {
  vehicleId: VehicleId;
  body: string;
  accent: string;
  onWheel?: WheelCollector;
}) {
  let inner: React.ReactNode;
  if (vehicleId === "sport") inner = <SportModel body={body} accent={accent} onWheel={onWheel} />;
  else if (vehicleId === "minivan") inner = <MinivanModel body={body} accent={accent} onWheel={onWheel} />;
  else if (vehicleId === "monster") inner = <MonsterModel body={body} accent={accent} onWheel={onWheel} />;
  else inner = <Gv80Model body={body} accent={accent} onWheel={onWheel} />;
  return (
    <Inkify key={vehicleId} weight={1.15} minRadius={0.26}>
      {inner}
    </Inkify>
  );
}

/* ------------------------------------------------------------------ */
/* Tank miniature (item) + transformed player tank                     */
/* ------------------------------------------------------------------ */

export function TankModel({ barrelRef }: { barrelRef?: React.Ref<THREE.Group> }) {
  const olive = paint("#6f8442", { roughness: 0.7 });
  const oliveDark = paint("#45562a", { roughness: 0.75 });
  const track = paint("#1c1f22", { roughness: 0.9 });
  const steel = paint("#8b949c", { roughness: 0.4, metalness: 0.6 });
  const gold = paint("#ffd21a", { roughness: 0.3, emissive: "#ffae00", emissiveIntensity: 0.4 });
  return (
    <group>
      {/* tracks */}
      <RoundBox size={[0.56, 0.86, 4.3]} pos={[1.2, 0.5, 0]} mat={track} radius={0.22} shadow />
      <RoundBox size={[0.56, 0.86, 4.3]} pos={[-1.2, 0.5, 0]} mat={track} radius={0.22} shadow />
      {[-1.45, -0.5, 0.5, 1.45].map((z) => (
        <group key={z}>
          <mesh position={[1.2, 0.5, z]} rotation={[0, 0, Math.PI / 2]} material={oliveDark}>
            <cylinderGeometry args={[0.3, 0.3, 0.6, 12]} />
          </mesh>
          <mesh position={[-1.2, 0.5, z]} rotation={[0, 0, Math.PI / 2]} material={oliveDark}>
            <cylinderGeometry args={[0.3, 0.3, 0.6, 12]} />
          </mesh>
        </group>
      ))}
      {/* hull */}
      <RoundBox size={[2.3, 0.78, 3.9]} pos={[0, 1.08, 0]} mat={olive} radius={0.2} shadow />
      <Box size={[2.0, 0.22, 0.5]} pos={[0, 1.52, -1.55]} mat={oliveDark} rot={[0.3, 0, 0]} />
      <Box size={[2.6, 0.16, 0.36]} pos={[0, 0.98, -2.02]} mat={steel} />
      <Box size={[2.6, 0.16, 0.36]} pos={[0, 0.98, 2.02]} mat={steel} />
      {/* head lamps */}
      <LampPlane pos={[0.78, 1.28, -1.97]} rot={[0, Math.PI, 0]} size={[0.34, 0.14]} color="#fff3b0" />
      <LampPlane pos={[-0.78, 1.28, -1.97]} rot={[0, Math.PI, 0]} size={[0.34, 0.14]} color="#fff3b0" />
      <LampPlane pos={[0.8, 1.22, 1.97]} size={[0.3, 0.16]} color="#ff3b2b" />
      <LampPlane pos={[-0.8, 1.22, 1.97]} size={[0.3, 0.16]} color="#ff3b2b" />
      {/* turret */}
      <RoundBox size={[1.62, 0.62, 1.95]} pos={[0, 1.78, 0.12]} mat={olive} radius={0.22} shadow />
      <mesh position={[0.28, 2.14, 0.4]} material={oliveDark}>
        <cylinderGeometry args={[0.28, 0.3, 0.16, 10]} />
      </mesh>
      <mesh position={[0, 1.78, -0.78]} rotation={[Math.PI / 2, 0, 0]} material={olive}>
        <cylinderGeometry args={[0.42, 0.5, 0.6, 12]} />
      </mesh>
      {/* gold star badge on the turret */}
      <mesh position={[0, 2.1, 0.62]} rotation={[-Math.PI / 2, 0, 0]} material={gold}>
        <circleGeometry args={[0.26, 10]} />
      </mesh>
      {/* barrel (recoils on fire) */}
      <group ref={barrelRef} position={[0, 1.86, -0.7]}>
        <mesh position={[0, 0, -1.35]} rotation={[Math.PI / 2, 0, 0]} material={steel}>
          <cylinderGeometry args={[0.15, 0.2, 2.7, 12]} />
        </mesh>
        <mesh position={[0, 0, -1.5]} rotation={[Math.PI / 2, 0, 0]} material={oliveDark}>
          <cylinderGeometry args={[0.26, 0.26, 0.42, 10]} />
        </mesh>
        <mesh position={[0, 0, -2.74]} rotation={[Math.PI / 2, 0, 0]} material={steel}>
          <cylinderGeometry args={[0.24, 0.22, 0.22, 10]} />
        </mesh>
      </group>
      {/* antenna + exhaust */}
      <mesh position={[-0.6, 2.5, 0.65]} material={steel}>
        <cylinderGeometry args={[0.025, 0.025, 1.2, 5]} />
      </mesh>
      <mesh position={[0.72, 1.5, 1.7]} rotation={[Math.PI / 2 - 0.4, 0, 0]} material={oliveDark}>
        <cylinderGeometry args={[0.12, 0.12, 0.9, 8]} />
      </mesh>
    </group>
  );
}

export function TankPickupModel() {
  return (
    <>
      <group scale={0.42}>
        <TankModel />
      </group>
      <sprite scale={[3.2, 3.2, 1]}>
        <spriteMaterial map={softGlowTexture()} color="#ffe14a" transparent opacity={0.45} blending={THREE.AdditiveBlending} depthWrite={false} />
      </sprite>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Sports-car event transformation (neon cyan supercar) + pickup       */
/* ------------------------------------------------------------------ */

export function SportTransformedModel() {
  const neon = paint("#fff23a", { emissive: "#fff23a", emissiveIntensity: 0.9 });
  const carbon = paint("#1a1e24", { roughness: 0.3, metalness: 0.5 });
  return (
    <Inkify weight={1.2}>
      <group>
        <SportModel body="#10e3ff" accent="#fff23a" />
        {/* huge twin-tier neon rear wing */}
        <Box size={[1.9, 0.07, 0.5]} pos={[0, 1.42, 2.14]} mat={carbon} shadow />
        <Box size={[0.06, 0.32, 0.14]} pos={[0.7, 1.26, 2.1]} mat={darkMat} />
        <Box size={[0.06, 0.32, 0.14]} pos={[-0.7, 1.26, 2.1]} mat={darkMat} />
        <Box size={[0.06, 0.22, 0.52]} pos={[0.95, 1.49, 2.14]} mat={neon} />
        <Box size={[0.06, 0.22, 0.52]} pos={[-0.95, 1.49, 2.14]} mat={neon} />
        {/* neon roof scoop */}
        <Box size={[0.34, 0.12, 0.9]} pos={[0, 1.38, 0.2]} mat={carbon} />
        <Box size={[0.2, 0.05, 0.7]} pos={[0, 1.45, 0.2]} mat={neon} />
      </group>
    </Inkify>
  );
}

export function SportPickupModel() {
  return (
    <>
      <group scale={0.4} position={[0, 0.14, 0]}>
        <SportModel body="#10e3ff" accent="#fff23a" />
      </group>
      <sprite scale={[3.2, 3.2, 1]}>
        <spriteMaterial map={softGlowTexture()} color="#39e6ff" transparent opacity={0.5} blending={THREE.AdditiveBlending} depthWrite={false} />
      </sprite>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* 3D Jump ramps (straight + angled barrel-roll ramp)                  */
/* ------------------------------------------------------------------ */

let _chevronTex: THREE.CanvasTexture | null = null;
function chevronTexture() {
  if (_chevronTex) return _chevronTex;
  const w = 128;
  const h = 256;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = "#1f1a14";
    g.fillRect(0, 0, w, h);
    // bold yellow/orange chevrons pointing forward (up in texture space)
    const drawChevron = (y: number, color: string, lw: number) => {
      g.strokeStyle = color;
      g.lineWidth = lw;
      g.lineJoin = "miter";
      g.lineCap = "butt";
      g.beginPath();
      g.moveTo(14, y + 44);
      g.lineTo(w / 2, y + 6);
      g.lineTo(w - 14, y + 44);
      g.stroke();
    };
    for (let i = 0; i < 4; i++) {
      const y = 14 + i * 62;
      drawChevron(y, "#ff7a1a", 22);
      drawChevron(y, "#ffe14a", 12);
    }
    // ink border
    g.strokeStyle = "#0c0c10";
    g.lineWidth = 10;
    g.strokeRect(3, 3, w - 6, h - 6);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  _chevronTex = tex;
  return tex;
}

export function RampModel({ roll = false }: { roll?: boolean }) {
  const deckMat = useMemo(() => toonMaterial({ map: chevronTexture() }), []);
  const body = paint("#2c241a", { roughness: 0.8 });
  const frame = paint("#ffb21a", { roughness: 0.5, emissive: "#ff8a1a", emissiveIntensity: 0.25 });
  const deckAngle = 0.206;
  const inner = (
    <group rotation={roll ? [0, 0, 0.3] : [0, 0, 0]} position={roll ? [0, 0.12, 0] : [0, 0, 0]}>
      {/* slanted deck */}
      <mesh position={[0, 0.47, 0]} rotation={[deckAngle, 0, 0]} material={body} castShadow receiveShadow>
        <boxGeometry args={[2.24, 0.14, 4.5]} />
      </mesh>
      {/* chevron arrow surface */}
      <mesh position={[0, 0.556, 0.016]} rotation={[-Math.PI / 2 + deckAngle, 0, 0]} material={deckMat}>
        <planeGeometry args={[2.08, 4.3]} />
      </mesh>
      {/* side rails */}
      <mesh position={[1.14, 0.5, 0]} rotation={[deckAngle, 0, 0]} material={frame} castShadow>
        <boxGeometry args={[0.14, 0.2, 4.52]} />
      </mesh>
      <mesh position={[-1.14, 0.5, 0]} rotation={[deckAngle, 0, 0]} material={frame} castShadow>
        <boxGeometry args={[0.14, 0.2, 4.52]} />
      </mesh>
      {/* tall back wall under the high end */}
      <mesh position={[0, 0.44, -2.14]} material={body} castShadow>
        <boxGeometry args={[2.42, 0.9, 0.16]} />
      </mesh>
      {/* glowing lip at the top edge */}
      <mesh position={[0, 1.0, -2.22]} material={glow("#ffe14a", 0.9)}>
        <boxGeometry args={[2.2, 0.08, 0.1]} />
      </mesh>
      {/* launch pads */}
      <mesh position={[0.7, 0.99, -1.9]} rotation={[deckAngle, 0, 0]} material={glow("#fff6a8", 0.85)}>
        <boxGeometry args={[0.3, 0.06, 0.5]} />
      </mesh>
      <mesh position={[-0.7, 0.99, -1.9]} rotation={[deckAngle, 0, 0]} material={glow("#fff6a8", 0.85)}>
        <boxGeometry args={[0.3, 0.06, 0.5]} />
      </mesh>
      {roll ? (
        <mesh position={[0, 0.34, 2.0]} rotation={[0, 0, 0.2]} material={frame}>
          <boxGeometry args={[1.2, 0.62, 0.4]} />
        </mesh>
      ) : null}
    </group>
  );
  return (
    <>
      {inner}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Traffic vehicles                                                    */
/* ------------------------------------------------------------------ */

function TrafficSedan({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  const main = paint(body, { roughness: 0.42, metalness: 0.2 });
  const trim = paint(accent, { roughness: 0.5, metalness: 0.2 });
  return (
    <group>
      <RoundBox size={[1.86, 0.52, 4.1]} pos={[0, 0.64, 0]} mat={main} radius={0.16} />
      <RoundBox size={[1.68, 0.48, 2.05]} pos={[0, 1.1, 0.2]} mat={main} radius={0.14} />
      <Box size={[1.46, 0.4, 0.07]} pos={[0, 1.12, -0.84]} rot={[0.44, 0, 0]} mat={carGlass} />
      <Box size={[1.44, 0.36, 0.07]} pos={[0, 1.12, 1.24]} rot={[-0.28, 0, 0]} mat={carGlass} />
      <Box size={[0.05, 0.3, 1.7]} pos={[0.84, 1.14, 0.2]} mat={carGlass} />
      <Box size={[0.05, 0.3, 1.7]} pos={[-0.84, 1.14, 0.2]} mat={carGlass} />
      <Box size={[1.1, 0.18, 0.08]} pos={[0, 0.68, -2.04]} mat={trim} />
      <LampPlane pos={[0.6, 0.76, -2.05]} rot={[0, Math.PI, 0]} size={[0.36, 0.1]} />
      <LampPlane pos={[-0.6, 0.76, -2.05]} rot={[0, Math.PI, 0]} size={[0.36, 0.1]} />
      <LampPlane pos={[0.62, 0.78, 2.05]} size={[0.4, 0.1]} color="#ff2b2b" />
      <LampPlane pos={[-0.62, 0.78, 2.05]} size={[0.4, 0.1]} color="#ff2b2b" />
      <Box size={[1.8, 0.16, 0.14]} pos={[0, 0.44, -2.0]} mat={darkMat} />
      <Box size={[1.8, 0.16, 0.14]} pos={[0, 0.44, 2.0]} mat={darkMat} />
      <Wheel x={0.84} z={-1.3} r={0.34} w={0.24} onWheel={onWheel} index={0} />
      <Wheel x={-0.84} z={-1.3} r={0.34} w={0.24} onWheel={onWheel} index={1} />
      <Wheel x={0.84} z={1.32} r={0.34} w={0.24} onWheel={onWheel} index={2} />
      <Wheel x={-0.84} z={1.32} r={0.34} w={0.24} onWheel={onWheel} index={3} />
    </group>
  );
}

function FlashingBar({ y = 1.42, mode = "police" }: { y?: number; mode?: "police" | "ambulance" }) {
  const red = useRef<THREE.Mesh>(null);
  const blue = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const on = Math.floor(clock.elapsedTime * 7) % 2 === 0;
    if (red.current) red.current.visible = mode === "ambulance" ? on || Math.floor(clock.elapsedTime * 7) % 4 === 1 : on;
    if (blue.current) blue.current.visible = mode === "police" ? !on : false;
  });
  return (
    <group position={[0, y, 0.15]}>
      <Box size={[0.86, 0.1, 0.26]} pos={[0, 0, 0]} mat={darkMat} />
      <mesh ref={red} position={[mode === "police" ? 0.24 : 0, 0.09, 0]} material={glow("#ff3030")}>
        <boxGeometry args={[mode === "police" ? 0.32 : 0.7, 0.12, 0.22]} />
      </mesh>
      <mesh ref={blue} position={[-0.24, 0.09, 0]} material={glow("#3060ff")}>
        <boxGeometry args={[0.32, 0.12, 0.22]} />
      </mesh>
    </group>
  );
}

function PoliceCar({ onWheel, ambulance = false }: { onWheel?: WheelCollector; ambulance?: boolean }) {
  if (ambulance) {
    const white = paint("#f6f8fb", { roughness: 0.4, metalness: 0.2 });
    const red = paint("#e5322c", { roughness: 0.45, metalness: 0.15 });
    return (
      <group>
        <RoundBox size={[2.0, 1.25, 4.35]} pos={[0, 1.0, 0.15]} mat={white} radius={0.2} />
        <RoundBox size={[1.9, 0.5, 0.9]} pos={[0, 1.5, -1.7]} mat={white} radius={0.16} />
        <Box size={[1.62, 0.5, 0.07]} pos={[0, 1.45, -1.5]} rot={[0.4, 0, 0]} mat={carGlass} />
        <Box size={[0.05, 0.4, 0.9]} pos={[0.95, 1.45, -1.2]} mat={carGlass} />
        <Box size={[0.05, 0.4, 0.9]} pos={[-0.95, 1.45, -1.2]} mat={carGlass} />
        <Box size={[2.02, 0.22, 3.5]} pos={[0, 1.02, 0.2]} mat={red} />
        <Box size={[1.7, 0.5, 0.07]} pos={[0, 1.35, 2.33]} mat={carGlass} />
        <LampPlane pos={[0.66, 0.8, -2.05]} rot={[0, Math.PI, 0]} size={[0.36, 0.14]} />
        <LampPlane pos={[-0.66, 0.8, -2.05]} rot={[0, Math.PI, 0]} size={[0.36, 0.14]} />
        <LampPlane pos={[0.78, 0.9, 2.34]} size={[0.14, 0.34]} color="#ff2b2b" />
        <LampPlane pos={[-0.78, 0.9, 2.34]} size={[0.14, 0.34]} color="#ff2b2b" />
        {/* red cross emblems (geometric) */}
        <Box size={[0.46, 0.14, 0.04]} pos={[0, 1.55, 1.1]} mat={red} />
        <Box size={[0.14, 0.46, 0.04]} pos={[0, 1.55, 1.1]} mat={red} />
        <Box size={[0.46, 0.14, 0.04]} pos={[0, 1.55, -1.0]} mat={red} />
        <Box size={[0.14, 0.46, 0.04]} pos={[0, 1.55, -1.0]} mat={red} />
        <FlashingBar y={1.86} mode="ambulance" />
        <Wheel x={0.9} z={-1.4} r={0.38} w={0.26} onWheel={onWheel} index={0} />
        <Wheel x={-0.9} z={-1.4} r={0.38} w={0.26} onWheel={onWheel} index={1} />
        <Wheel x={0.9} z={1.45} r={0.38} w={0.26} onWheel={onWheel} index={2} />
        <Wheel x={-0.9} z={1.45} r={0.38} w={0.26} onWheel={onWheel} index={3} />
      </group>
    );
  }
  return (
    <group>
      <TrafficSedan body="#f4f7fb" accent="#1e4fd0" onWheel={onWheel} />
      <Box size={[0.42, 0.26, 2.6]} pos={[0.7, 0.9, 0.3]} mat={paint("#1e4fd0", { roughness: 0.4 })} />
      <Box size={[0.42, 0.26, 2.6]} pos={[-0.7, 0.9, 0.3]} mat={paint("#1e4fd0", { roughness: 0.4 })} />
      <FlashingBar y={1.44} mode="police" />
    </group>
  );
}

function BigTruck({ body, accent, onWheel }: { body: string; accent: string; onWheel?: WheelCollector }) {
  const cargo = paint(body, { roughness: 0.5, metalness: 0.2 });
  const frame = paint(accent, { roughness: 0.4, metalness: 0.3 });
  return (
    <group>
      <Box size={[2.0, 0.32, 6.4]} pos={[0, 0.56, 0.1]} mat={darkMat} />
      {/* cab */}
      <RoundBox size={[2.04, 1.5, 1.75]} pos={[0, 1.4, -2.35]} mat={frame} radius={0.16} />
      <Box size={[1.7, 0.6, 0.07]} pos={[0, 1.72, -3.22]} rot={[0.16, 0, 0]} mat={carGlass} />
      <Box size={[0.05, 0.5, 1.0]} pos={[1.03, 1.72, -2.45]} mat={carGlass} />
      <Box size={[0.05, 0.5, 1.0]} pos={[-1.03, 1.72, -2.45]} mat={carGlass} />
      <Box size={[1.5, 0.32, 0.08]} pos={[0, 0.86, -3.25]} mat={darkMat} />
      <LampPlane pos={[0.72, 1.06, -3.25]} rot={[0, Math.PI, 0]} size={[0.32, 0.14]} />
      <LampPlane pos={[-0.72, 1.06, -3.25]} rot={[0, Math.PI, 0]} size={[0.32, 0.14]} />
      {/* cargo container */}
      <RoundBox size={[2.34, 1.95, 4.5]} pos={[0, 1.72, 1.05]} mat={cargo} radius={0.1} />
      <Box size={[2.36, 0.16, 4.5]} pos={[0, 2.72, 1.05]} mat={paint("#f4f6f8", { roughness: 0.5 })} />
      <Box size={[2.36, 0.3, 0.12]} pos={[0, 1.2, 3.31]} mat={paint("#f4f6f8", { roughness: 0.5 })} />
      <Box size={[0.08, 1.8, 0.12]} pos={[0, 1.72, 3.32]} mat={darkMat} />
      <LampPlane pos={[0.82, 0.86, 3.34]} size={[0.34, 0.16]} color="#ff2b2b" />
      <LampPlane pos={[-0.82, 0.86, 3.34]} size={[0.34, 0.16]} color="#ff2b2b" />
      <Wheel x={0.94} z={-2.3} r={0.44} w={0.3} onWheel={onWheel} index={0} />
      <Wheel x={-0.94} z={-2.3} r={0.44} w={0.3} onWheel={onWheel} index={1} />
      <Wheel x={0.96} z={1.1} r={0.44} w={0.32} onWheel={onWheel} index={2} />
      <Wheel x={-0.96} z={1.1} r={0.44} w={0.32} onWheel={onWheel} index={3} />
      <Wheel x={0.96} z={2.15} r={0.44} w={0.32} onWheel={onWheel} index={4} />
      <Wheel x={-0.96} z={2.15} r={0.44} w={0.32} onWheel={onWheel} index={5} />
    </group>
  );
}

export const TRAFFIC_COLORS = ["#d95863", "#4a86d8", "#f0954a", "#3fb39a", "#e8ecf1", "#8f7ad1", "#f2c94c", "#e08ab0"];

export function TrafficVehicle({
  kind,
  colorIdx,
  onWheel,
}: {
  kind: "car" | "truck" | "sport" | "police" | "ambulance";
  colorIdx: number;
  onWheel?: WheelCollector;
}) {
  let inner: React.ReactNode;
  if (kind === "truck") {
    const body = TRAFFIC_COLORS[(colorIdx + 2) % TRAFFIC_COLORS.length] ?? "#2f7df6";
    inner = <BigTruck body={body} accent="#f4f6f8" onWheel={onWheel} />;
  } else if (kind === "police") inner = <PoliceCar onWheel={onWheel} />;
  else if (kind === "ambulance") inner = <PoliceCar onWheel={onWheel} ambulance />;
  else {
    const body = TRAFFIC_COLORS[colorIdx % TRAFFIC_COLORS.length] ?? "#e63946";
    inner = kind === "sport" ? <SportModel body={body} accent="#ffffff" onWheel={onWheel} /> : <TrafficSedan body={body} accent={body} onWheel={onWheel} />;
  }
  return (
    <>
      {inner}
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Items                                                               */
/* ------------------------------------------------------------------ */

let _boxTex: THREE.CanvasTexture | null = null;
function boxTexture() {
  if (!_boxTex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d");
    if (g) {
      const grad = g.createLinearGradient(0, 0, 256, 256);
      grad.addColorStop(0, "#ffe14a");
      grad.addColorStop(0.5, "#ffb21a");
      grad.addColorStop(1, "#ff7a1a");
      g.fillStyle = grad;
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = "#7a3c00";
      g.lineWidth = 14;
      g.strokeRect(10, 10, 236, 236);
      // star + bolt emblem
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.moveTo(128, 34);
      g.lineTo(160, 100);
      g.lineTo(232, 108);
      g.lineTo(178, 158);
      g.lineTo(194, 228);
      g.lineTo(128, 192);
      g.lineTo(62, 228);
      g.lineTo(78, 158);
      g.lineTo(24, 108);
      g.lineTo(96, 100);
      g.closePath();
      g.fill();
      g.fillStyle = "#ff7a1a";
      g.beginPath();
      g.arc(128, 132, 32, 0, Math.PI * 2);
      g.fill();
    }
    _boxTex = new THREE.CanvasTexture(c);
    _boxTex.colorSpace = THREE.SRGBColorSpace;
  }
  return _boxTex;
}

let _stripeTex: THREE.CanvasTexture | null = null;
function stripeTexture() {
  if (!_stripeTex) {
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, 256, 128);
      g.fillStyle = "#e5322c";
      for (let i = -128; i < 256; i += 64) {
        g.beginPath();
        g.moveTo(i, 0);
        g.lineTo(i + 32, 0);
        g.lineTo(i + 32 + 128, 128);
        g.lineTo(i + 128, 128);
        g.closePath();
        g.fill();
      }
    }
    _stripeTex = new THREE.CanvasTexture(c);
    _stripeTex.colorSpace = THREE.SRGBColorSpace;
  }
  return _stripeTex;
}

export function CoinModel() {
  /* 실사형 메탈릭 골드 토큰 — 클리어코트 금속 + 앰보싱 링 + 부드러운 골드 림 글로우(시인성 유지) */
  const gold = paint("#f2b21c", { roughness: 0.2, metalness: 1.0, clearcoat: 0.85, clearcoatRoughness: 0.08, emissive: "#a35c00", emissiveIntensity: 0.28, envMapIntensity: 1.7 });
  const goldDeep = paint("#c88a10", { roughness: 0.3, metalness: 1.0, clearcoat: 0.5, emissive: "#7a3f00", emissiveIntensity: 0.2, envMapIntensity: 1.5 });
  const goldBright = paint("#ffe08a", { roughness: 0.14, metalness: 1.0, clearcoat: 1.0, clearcoatRoughness: 0.05, emissive: "#d88f00", emissiveIntensity: 0.45, envMapIntensity: 1.8 });
  const rimGlow = useMemo(
    () => new THREE.MeshBasicMaterial({ color: new THREE.Color(1.55, 1.12, 0.38), toneMapped: false, transparent: true, opacity: 0.85 }),
    [],
  );
  return (
    <group>
      {/* 토큰 본체(두께 있는 원판) */}
      <mesh rotation={[Math.PI / 2, 0, 0]} material={gold} castShadow>
        <cylinderGeometry args={[0.44, 0.44, 0.11, 36]} />
      </mesh>
      {/* 바깥 림(굴곡진 테두리) */}
      <mesh material={goldDeep}>
        <torusGeometry args={[0.44, 0.055, 14, 40]} />
      </mesh>
      {/* 안쪽 앰보싱 링 */}
      <mesh position={[0, 0, 0.06]} material={goldBright}>
        <torusGeometry args={[0.28, 0.022, 10, 36]} />
      </mesh>
      <mesh position={[0, 0, -0.06]} material={goldBright}>
        <torusGeometry args={[0.28, 0.022, 10, 36]} />
      </mesh>
      {/* 중앙 별/엠블럼(육각 프리즘) */}
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.055]} material={goldBright}>
        <cylinderGeometry args={[0.13, 0.16, 0.035, 6]} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, -0.055]} material={goldBright}>
        <cylinderGeometry args={[0.13, 0.16, 0.035, 6]} />
      </mesh>
      {/* 얇은 발광 림 — 어두운 비 오는 도시에서도 코인이 또렷하게 읽히도록 */}
      <mesh material={rimGlow}>
        <torusGeometry args={[0.485, 0.016, 8, 48]} />
      </mesh>
    </group>
  );
}

export function FuelModel() {
  const red = paint("#e6322c", { roughness: 0.4, metalness: 0.25 });
  const white = paint("#f8f9fb", { roughness: 0.5 });
  const cap = paint("#ffd21a", { roughness: 0.4 });
  return (
    <>
      <group>
        <RoundBox size={[0.62, 0.78, 0.32]} pos={[0, 0.42, 0]} mat={red} radius={0.08} shadow />
        <Box size={[0.14, 0.12, 0.18]} pos={[0, 0.86, 0.02]} mat={cap} />
        <Box size={[0.34, 0.07, 0.12]} pos={[0, 0.85, -0.24]} rot={[-0.5, 0, 0]} mat={red} />
        <Box size={[0.3, 0.09, 0.1]} pos={[-0.12, 0.78, 0.02]} mat={red} />
        <Box size={[0.44, 0.34, 0.02]} pos={[0, 0.44, 0.17]} mat={white} />
        <Box size={[0.24, 0.08, 0.025]} pos={[0, 0.46, 0.175]} mat={red} />
        <Box size={[0.08, 0.24, 0.025]} pos={[0, 0.46, 0.175]} mat={red} />
      </group>
    </>
  );
}

export function BoxModel() {
  const mat = useMemo(
    () =>
      toonMaterial({
        map: boxTexture(),
        emissive: "#ffae00",
        emissiveIntensity: 0.35,
      }),
    [],
  );
  return (
    <>
      <RoundedBox args={[0.92, 0.92, 0.92]} radius={0.14} smoothness={2} material={mat} castShadow />
    </>
  );
}

export function BarrierModel() {
  const stripeMat = useMemo(() => toonMaterial({ map: stripeTexture() }), []);
  return (
    <>
      <group>
        <Box size={[2.0, 0.34, 0.12]} pos={[0, 0.86, 0]} mat={stripeMat} shadow />
        <Box size={[2.0, 0.26, 0.1]} pos={[0, 0.42, 0]} mat={stripeMat} />
        <Box size={[0.12, 1.0, 0.5]} pos={[0.82, 0.5, 0]} mat={darkMat} />
        <Box size={[0.12, 1.0, 0.5]} pos={[-0.82, 0.5, 0]} mat={darkMat} />
        <mesh position={[0.82, 1.08, 0]} material={glow("#ffb21a")}>
          <sphereGeometry args={[0.11, 10, 8]} />
        </mesh>
        <mesh position={[-0.82, 1.08, 0]} material={glow("#ffb21a")}>
          <sphereGeometry args={[0.11, 10, 8]} />
        </mesh>
      </group>
    </>
  );
}

export function StripeModel() {
  const yellow = paint("#ffe14a", { roughness: 0.35, metalness: 0.1, emissive: "#ffb800", emissiveIntensity: 0.85 });
  const group = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = group.current;
    if (g) {
      const pulse = 0.75 + Math.sin(clock.elapsedTime * 6) * 0.25;
      g.scale.set(1, 1, 0.9 + pulse * 0.25);
    }
  });
  const chevrons = [0, -1.05, -2.1];
  return (
    <group ref={group} position={[0, 0.06, 0.6]}>
      {chevrons.map((z, i) => (
        <group key={i} position={[0, 0, z]}>
          <Box size={[1.1, 0.05, 0.26]} pos={[0.42, 0, 0]} rot={[0, 0.62, 0]} mat={yellow} />
          <Box size={[1.1, 0.05, 0.26]} pos={[-0.42, 0, 0]} rot={[0, -0.62, 0]} mat={yellow} />
        </group>
      ))}
    </group>
  );
}

export function OilModel() {
  const slick = paint("#121218", { roughness: 0.15, metalness: 0.55 });
  const sheen = paint("#2a1f4a", { roughness: 0.2, metalness: 0.6, emissive: "#4422aa", emissiveIntensity: 0.25 });
  return (
    <group>
      <mesh position={[0, 0.03, 0]} scale={[1.3, 0.12, 1.6]} material={slick} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.8, 14]} />
      </mesh>
      <mesh position={[0.35, 0.035, -0.4]} scale={[0.8, 0.1, 0.9]} material={slick} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.7, 12]} />
      </mesh>
      <mesh position={[-0.3, 0.04, 0.45]} scale={[0.7, 0.1, 0.8]} material={sheen} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.62, 12]} />
      </mesh>
      <mesh position={[0.1, 0.045, 0.1]} scale={[0.9, 0.1, 1.0]} material={sheen} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.36, 0.6, 14]} />
      </mesh>
    </group>
  );
}

export function RingModel() {
  const gold = paint("#ffd21a", { roughness: 0.22, metalness: 0.85, emissive: "#ffae00", emissiveIntensity: 0.7 });
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = ref.current;
    if (g) {
      g.rotation.y = Math.sin(clock.elapsedTime * 2) * 0.35;
      g.position.y = Math.sin(clock.elapsedTime * 3) * 0.12;
    }
  });
  return (
    <group ref={ref}>
      <mesh material={gold} castShadow>
        <torusGeometry args={[1.05, 0.13, 10, 28]} />
      </mesh>
      <mesh material={glow("#fff3a0", 0.55)}>
        <torusGeometry args={[1.05, 0.24, 8, 28]} />
      </mesh>
      <sprite scale={[4.2, 4.2, 1]}>
        <spriteMaterial map={softGlowTexture()} color="#ffd75a" transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} />
      </sprite>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/* Roadside props                                                      */
/* ------------------------------------------------------------------ */

export function PalmTree({ scale = 1, tone = 0 }: { scale?: number; tone?: number }) {
  const trunkMat = paint(tone % 2 === 0 ? "#9a6b43" : "#8a5e3b", { roughness: 0.9, flatShading: true });
  const leafA = paint(tone % 3 === 0 ? "#3fae4a" : tone % 3 === 1 ? "#35a05a" : "#4cb84b", { roughness: 0.8, flatShading: true });
  const leafB = paint("#2b8a3e", { roughness: 0.85, flatShading: true });
  const leaves = useMemo(() => {
    return Array.from({ length: 5 }, (_, i) => ({
      angle: (i / 5) * Math.PI * 2,
      droop: -Math.PI / 2 - (0.28 + (i % 2) * 0.16),
      len: 2.7 + (i % 3) * 0.25,
    }));
  }, []);
  return (
    <>
      <group scale={scale}>
        <mesh position={[0, 1.3, 0]} rotation={[0.05, 0, 0.08]} material={trunkMat}>
        <cylinderGeometry args={[0.17, 0.26, 2.6, 7]} />
      </mesh>
      <mesh position={[0.12, 3.5, 0]} rotation={[0, 0, -0.12]} material={trunkMat}>
        <cylinderGeometry args={[0.13, 0.18, 2.2, 7]} />
      </mesh>
      <mesh position={[0.3, 5.2, 0]} rotation={[0, 0, -0.22]} material={trunkMat}>
        <cylinderGeometry args={[0.1, 0.14, 1.4, 7]} />
      </mesh>
      <group position={[0.52, 5.95, 0]}>
        {leaves.map((leaf, i) => (
          <group key={i} rotation={[0, leaf.angle, 0]}>
            <mesh
              position={[0, -0.55, -1.15]}
              rotation={[leaf.droop + Math.PI / 2 - 0.4, 0, 0]}
              material={i % 2 === 0 ? leafA : leafB}
              castShadow
            >
              <coneGeometry args={[0.42, leaf.len, 4]} />
            </mesh>
          </group>
        ))}
        <mesh position={[0, -0.18, 0.06]} scale={[1.2, 0.9, 1]} material={paint("#6b4a2a", { roughness: 0.9 })}>
          <sphereGeometry args={[0.19, 6, 5]} />
        </mesh>
      </group>
      </group>
    </>
  );
}

export function StreetLamp({
  side,
  glowMat,
  haloMat,
}: {
  side: 1 | -1;
  glowMat: THREE.Material;
  haloMat: THREE.SpriteMaterial;
}) {
  const poleMat = paint("#7d8894", { roughness: 0.45, metalness: 0.6 });
  return (
    <>
      <group scale={[side, 1, 1]}>
        <mesh position={[0, 2.7, 0]} material={poleMat}>
        <cylinderGeometry args={[0.08, 0.12, 5.4, 8]} />
      </mesh>
      <mesh position={[0.9, 5.35, 0]} rotation={[0, 0, Math.PI / 2 - 0.12]} material={poleMat}>
        <cylinderGeometry args={[0.06, 0.07, 1.9, 6]} />
      </mesh>
      <mesh position={[1.82, 5.18, 0]} material={poleMat}>
        <boxGeometry args={[0.62, 0.16, 0.34]} />
      </mesh>
      <mesh position={[1.82, 5.09, 0]} rotation={[Math.PI / 2, 0, 0]} material={glowMat}>
        <planeGeometry args={[0.52, 0.26]} />
      </mesh>
      <sprite position={[1.82, 5.0, 0]} scale={[2.6, 2.6, 1]} material={haloMat} />
      <mesh position={[0, 0.2, 0]} material={paint("#5c6670", { roughness: 0.7 })}>
        <cylinderGeometry args={[0.24, 0.3, 0.4, 8]} />
      </mesh>
      </group>
    </>
  );
}

export function Parasol({ color }: { color: string }) {
  const pole = paint("#f4f1e8", { roughness: 0.6 });
  const cloth = paint(color, { roughness: 0.75, side: THREE.DoubleSide });
  return (
    <>
      <group>
        <mesh position={[0, 1.2, 0]} material={pole}>
          <cylinderGeometry args={[0.04, 0.05, 2.4, 6]} />
        </mesh>
        <mesh position={[0, 2.3, 0]} material={cloth}>
          <coneGeometry args={[1.5, 0.62, 10, 1, true]} />
        </mesh>
        <mesh position={[0, 2.28, 0]} rotation={[Math.PI, 0, 0]} material={cloth}>
          <coneGeometry args={[1.5, 0.1, 10, 1, true]} />
        </mesh>
        <mesh position={[0.95, 0.24, 0.4]} rotation={[0, 0.3, 0]} material={paint("#f4f6f8", { roughness: 0.7 })}>
          <boxGeometry args={[0.7, 0.12, 1.7]} />
        </mesh>
      </group>
    </>
  );
}

/* ------------------------------------------------------------------ */
/* Buildings                                                           */
/* ------------------------------------------------------------------ */

const SIGN_COLORS = [
  ["#e2677f", "#f0dd7a"],
  ["#4a9bd8", "#f4f6f8"],
  ["#e39a4a", "#6b3a10"],
  ["#4bb98a", "#f4f6f8"],
  ["#9a78d8", "#f0dd7a"],
];

export function ShopBuilding({ variant }: { variant: number }) {
  const palette = SIGN_COLORS[variant % SIGN_COLORS.length] ?? SIGN_COLORS[0];
  const wallColors = ["#f6ecda", "#f8e6d4", "#e6f0f8", "#e8f4e8", "#f6e9ee"];
  const wall = paint(wallColors[variant % wallColors.length] ?? "#fff3dc", { roughness: 0.85 });
  const roof = paint(palette[0], { roughness: 0.7 });
  const frame = paint("#3a3330", { roughness: 0.7 });
  const accent = paint(palette[1], { roughness: 0.6, emissive: palette[1], emissiveIntensity: 0.15 });
  const awningA = paint(palette[0], { roughness: 0.75 });
  const awningB = paint("#ffffff", { roughness: 0.75 });
  const wide = 4.6 + (variant % 3) * 1.1;
  const height = 3.4 + (variant % 2) * 0.9;
  const awningStripes = 4;
  return (
    <>
      <group>
        <mesh position={[0, height / 2, 0]} material={wall}>
        <boxGeometry args={[wide, height, 4.2]} />
      </mesh>
      {/* roof fascia */}
      <mesh position={[0, height + 0.22, 0]} material={roof}>
        <boxGeometry args={[wide + 0.4, 0.44, 4.6]} />
      </mesh>
      {/* sign board with geometric emblem */}
      <mesh position={[0, height + 0.85, -1.6]} material={accent}>
        <boxGeometry args={[wide * 0.7, 0.95, 0.24]} />
      </mesh>
      <mesh position={[-wide * 0.22, height + 0.85, -1.74]} rotation={[Math.PI / 2, 0, 0]} material={paint(palette[0], { roughness: 0.5 })}>
        <cylinderGeometry args={[0.28, 0.28, 0.06, 12]} />
      </mesh>
      <mesh position={[0, height + 0.85, -1.74]} material={paint(palette[0], { roughness: 0.5 })}>
        <boxGeometry args={[wide * 0.24, 0.13, 0.06]} />
      </mesh>
      {/* door + windows (front faces -z toward the road) */}
      <mesh position={[0, 1.05, -2.12]} material={frame}>
        <boxGeometry args={[0.95, 2.0, 0.1]} />
      </mesh>
      <mesh position={[0.12, 1.1, -2.16]} material={paint("#bfe9ff", { roughness: 0.15, metalness: 0.4 })}>
        <boxGeometry args={[0.52, 1.4, 0.06]} />
      </mesh>
      <mesh position={[-wide * 0.28, 1.55, -2.12]} material={frame}>
        <boxGeometry args={[wide * 0.26, 1.3, 0.08]} />
      </mesh>
      <mesh position={[-wide * 0.28, 1.55, -2.15]} material={paint("#bfe9ff", { roughness: 0.15, metalness: 0.4 })}>
        <boxGeometry args={[wide * 0.22, 1.08, 0.05]} />
      </mesh>
      <mesh position={[wide * 0.28, 1.55, -2.12]} material={frame}>
        <boxGeometry args={[wide * 0.26, 1.3, 0.08]} />
      </mesh>
      <mesh position={[wide * 0.28, 1.55, -2.15]} material={paint("#bfe9ff", { roughness: 0.15, metalness: 0.4 })}>
        <boxGeometry args={[wide * 0.22, 1.08, 0.05]} />
      </mesh>
      {/* striped awning */}
      {Array.from({ length: awningStripes }, (_, i) => {
        const step = (wide + 0.5) / awningStripes;
        return (
          <mesh
            key={i}
            position={[-wide / 2 - 0.25 + step * (i + 0.5), 2.75, -2.55]}
            rotation={[0.32, 0, 0]}
            material={i % 2 === 0 ? awningA : awningB}
          >
            <boxGeometry args={[step, 0.1, 1.1]} />
          </mesh>
        );
      })}
      {/* side awning + AC unit */}
      <mesh position={[wide / 2 + 0.06, 1.9, 0.4]} material={paint("#c9d1d9", { roughness: 0.6 })}>
        <boxGeometry args={[0.4, 0.55, 0.9]} />
      </mesh>
      </group>
    </>
  );
}

function makeFacadeTextures(variant: number) {
  const wallColors = ["#f8e8d0", "#d8ecff", "#ffe7ef", "#e6f7e9"];
  const wall = wallColors[variant % wallColors.length] ?? "#f8e8d0";
  const w = 256;
  const h = 512;
  const base = document.createElement("canvas");
  base.width = w;
  base.height = h;
  const g = base.getContext("2d");
  const emit = document.createElement("canvas");
  emit.width = w;
  emit.height = h;
  const e = emit.getContext("2d");
  if (g && e) {
    g.fillStyle = wall;
    g.fillRect(0, 0, w, h);
    e.fillStyle = "#000000";
    e.fillRect(0, 0, w, h);
    const cols = 4;
    const rows = 10;
    const cw = w / cols;
    const ch = h / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw * 0.14;
        const y = r * ch + ch * 0.2;
        const ww = cw * 0.72;
        const wh = ch * 0.56;
        g.fillStyle = "#2f4d6e";
        g.fillRect(x, y, ww, wh);
        g.fillStyle = "#7fb7e6";
        g.fillRect(x + 2, y + 2, ww - 4, wh * 0.42);
        g.strokeStyle = "#1c2c3e";
        g.lineWidth = 2;
        g.strokeRect(x, y, ww, wh);
        // balconies every other floor
        g.fillStyle = "#ffffff";
        g.fillRect(x - 6, y + wh + 3, ww + 12, 5);
        // lit windows on emissive map
        const lit = ((r * 7 + c * 3 + variant * 5) % 5) < 3;
        if (lit) {
          e.fillStyle = (r + c + variant) % 4 === 0 ? "#ffb46a" : "#ffd98a";
          e.fillRect(x + 2, y + 2, ww - 4, wh - 4);
        }
      }
    }
    // rooftop neon accent line
    g.fillStyle = "#ffffff";
    g.fillRect(0, 0, w, 10);
  }
  const map = new THREE.CanvasTexture(base);
  map.colorSpace = THREE.SRGBColorSpace;
  const emissiveMap = new THREE.CanvasTexture(emit);
  emissiveMap.colorSpace = THREE.SRGBColorSpace;
  return { map, emissiveMap };
}

/** Shared night factor read by props (updated by the world theme blend). */
export const hotelLitRef = { value: 0 };

export function HotelBuilding({ variant }: { variant: number }) {
  const mats = useMemo(() => {
    const { map, emissiveMap } = makeFacadeTextures(variant);
    return [0, 1, 2, 3, 4, 5].map(
      () =>
        toonMaterial({
          map,
          emissiveMap,
          emissive: "#ffd58a",
          emissiveIntensity: 0.05,
        }),
    );
  }, [variant]);
  useFrame(() => {
    const lit = hotelLitRef.value;
    for (const m of mats) m.emissiveIntensity = 0.02 + lit * 1.25;
  });
  const width = 6.4 + (variant % 2) * 1.6;
  const height = 15 + (variant % 3) * 4;
  const roof = paint(variant % 2 === 0 ? "#e6edf5" : "#ffe9e0", { roughness: 0.7 });
  return (
    <>
      <group>
        <mesh position={[0, height / 2, 0]} material={mats}>
        <boxGeometry args={[width, height, 5.2]} />
      </mesh>
      <mesh position={[0, height + 0.35, 0]} material={roof}>
        <boxGeometry args={[width + 0.7, 0.7, 5.8]} />
      </mesh>
      {/* rooftop neon frame */}
      <mesh position={[0, height + 1.5, -2.5]} material={glow("#ff5aa8")}>
        <boxGeometry args={[width * 0.55, 0.18, 0.18]} />
      </mesh>
      <mesh position={[-width * 0.275, height + 1.5, -2.5]} material={glow("#ff5aa8")}>
        <boxGeometry args={[0.18, 0.9, 0.18]} />
      </mesh>
      <mesh position={[width * 0.275, height + 1.5, -2.5]} material={glow("#ff5aa8")}>
        <boxGeometry args={[0.18, 0.9, 0.18]} />
      </mesh>
      {/* entrance canopy */}
      <mesh position={[0, 2.4, -3.4]} material={roof}>
        <boxGeometry args={[3.2, 0.28, 1.6]} />
      </mesh>
      <mesh position={[-1.4, 1.2, -3.5]} material={paint("#3a3f47", { roughness: 0.5, metalness: 0.4 })}>
        <cylinderGeometry args={[0.12, 0.12, 2.4, 8]} />
      </mesh>
      <mesh position={[1.4, 1.2, -3.5]} material={paint("#3a3f47", { roughness: 0.5, metalness: 0.4 })}>
        <cylinderGeometry args={[0.12, 0.12, 2.4, 8]} />
      </mesh>
      <mesh position={[0, 1.3, -2.58]} material={paint("#bfe9ff", { roughness: 0.1, metalness: 0.5 })}>
        <boxGeometry args={[2.2, 2.4, 0.1]} />
      </mesh>
      {/* pool or garden side */}
      </group>
    </>
  );
}


/* ------------------------------------------------------------------ */
/* Checkpoint arch                                                     */
/* ------------------------------------------------------------------ */

let _checkerTex: THREE.CanvasTexture | null = null;
function checkerTexture() {
  if (!_checkerTex) {
    const c = document.createElement("canvas");
    c.width = 512;
    c.height = 128;
    const g = c.getContext("2d");
    if (g) {
      const cols = 16;
      const rows = 4;
      for (let r = 0; r < rows; r++) {
        for (let col = 0; col < cols; col++) {
          g.fillStyle = (r + col) % 2 === 0 ? "#16181d" : "#ffffff";
          g.fillRect((col * 512) / cols, (r * 128) / rows, 512 / cols + 1, 128 / rows + 1);
        }
      }
      g.fillStyle = "#ff3b3b";
      g.fillRect(0, 52, 512, 24);
      g.fillStyle = "#ffe14a";
      for (let i = 0; i < 8; i++) g.fillRect(18 + i * 64, 56, 16, 16);
    }
    _checkerTex = new THREE.CanvasTexture(c);
    _checkerTex.colorSpace = THREE.SRGBColorSpace;
  }
  return _checkerTex;
}

export function ArchGate({ span, night }: { span: number; night: number }) {
  const checkerMat = useMemo(() => toonMaterial({ map: checkerTexture() }), []);
  const red = paint("#e5322c", { roughness: 0.5 });
  const white = paint("#f6f8fb", { roughness: 0.5 });
  const beam = paint("#1a1e28", { roughness: 0.5, metalness: 0.4 });
  const flags = useRef<THREE.Mesh[]>([]);
  const glowMat = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ffe14a", toneMapped: false }), []);
  const flagColors = ["#ff3b5c", "#ffd21a", "#39d0ff", "#7dff6a", "#ff8a1a", "#c78bff"];
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    flags.current.forEach((mesh, i) => {
      if (!mesh) return;
      mesh.rotation.z = Math.sin(t * 5 + i * 1.3) * 0.28;
      mesh.rotation.y = Math.sin(t * 3.4 + i) * 0.25;
    });
    glowMat.color.setHSL((t * 0.15) % 1, 0.9, 0.62);
  });
  const half = span / 2;
  return (
    <>
      <group>
        {[-1, 1].map((side) => (
        <group key={side} position={[side * half, 0, 0]}>
          {Array.from({ length: 5 }, (_, i) => (
            <mesh key={i} position={[0, 0.75 + i * 1.3, 0]} material={i % 2 === 0 ? red : white}>
              <boxGeometry args={[0.95, 1.3, 0.95]} />
            </mesh>
          ))}
          <mesh position={[0, 6.6, 0]} material={glowMat}>
            <sphereGeometry args={[0.32, 12, 10]} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 6.5, 0]} material={beam}>
        <boxGeometry args={[span + 1.6, 1.15, 0.8]} />
      </mesh>
      <mesh position={[0, 6.5, 0.42]} material={checkerMat}>
        <planeGeometry args={[span - 0.6, 1.12]} />
      </mesh>
      <mesh position={[0, 6.5, -0.42]} rotation={[0, Math.PI, 0]} material={checkerMat}>
        <planeGeometry args={[span - 0.6, 1.12]} />
      </mesh>
      {/* glowing LED strips */}
      <mesh position={[0, 5.86, 0]} material={glowMat}>
        <boxGeometry args={[span + 0.6, 0.14, 0.9]} />
      </mesh>
      <mesh position={[0, 7.14, 0]} material={glowMat}>
        <boxGeometry args={[span + 0.6, 0.14, 0.9]} />
      </mesh>
      {/* flags */}
      {flagColors.map((color, i) => {
        const x = -half + 1.2 + ((span - 2.4) * i) / (flagColors.length - 1);
        return (
          <group key={i} position={[x, 7.35, 0]}>
            <mesh position={[0, 0.45, 0]} material={chromeMat}>
              <cylinderGeometry args={[0.035, 0.035, 0.9, 6]} />
            </mesh>
            <mesh
              ref={(m) => {
                if (m) flags.current[i] = m;
              }}
              position={[0.32, 0.7, 0]}
              rotation={[0, 0, 0.1]}
              material={paint(color, { roughness: 0.6, side: THREE.DoubleSide, emissive: color, emissiveIntensity: 0.25 })}
            >
              <planeGeometry args={[0.68, 0.44]} />
            </mesh>
          </group>
        );
      })}
      <sprite position={[-half, 6.6, 0]} scale={[4.5, 4.5, 1]}>
        <spriteMaterial
          map={softGlowTexture()}
          color="#ffe14a"
          transparent
          opacity={0.25 + night * 0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
      <sprite position={[half, 6.6, 0]} scale={[4.5, 4.5, 1]}>
        <spriteMaterial
          map={softGlowTexture()}
          color="#ffe14a"
          transparent
          opacity={0.25 + night * 0.55}
          depthWrite={false}
          blending={THREE.AdditiveBlending}
        />
      </sprite>
      </group>
    </>
  );
}

export function BlobShadow({ radius = 1.2, length = 2.3, opacity = 0.65 }: { radius?: number; length?: number; opacity?: number }) {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.035, 0.1]} scale={[radius, length, 1]} material={blobShadowMat()} renderOrder={1}>
      <planeGeometry args={[2, 2]} />
    </mesh>
  );
}

export function CloudPuff({ seed, tint }: { seed: number; tint: THREE.Material }) {
  const blobs = useMemo(() => {
    const arr: { x: number; y: number; z: number; s: number }[] = [];
    for (let i = 0; i < 4; i++) {
      arr.push({
        x: (i - 1.5) * 4.0 + Math.sin(seed + i) * 1.2,
        y: Math.sin(seed * 2 + i) * 1.0,
        z: Math.sin(seed * 3 + i * 2) * 1.4,
        s: 2.4 + ((seed * 7 + i * 3) % 5) * 0.42,
      });
    }
    return arr;
  }, [seed]);
  return (
    <group>
      {blobs.map((b, i) => (
        <mesh key={i} position={[b.x, b.y, b.z]} scale={[b.s * 1.35, b.s * 0.75, b.s]} material={tint}>
          <sphereGeometry args={[1, 7, 5]} />
        </mesh>
      ))}
    </group>
  );
}

export function Sailboat({ color }: { color: string }) {
  const hull = paint(color, { roughness: 0.6 });
  const sail = paint("#ffffff", { roughness: 0.7, side: THREE.DoubleSide });
  return (
    <group>
      <mesh position={[0, 0.35, 0]} material={hull}>
        <boxGeometry args={[1.4, 0.6, 4.2]} />
      </mesh>
      <mesh position={[0.1, 3.2, -0.2]} material={sail}>
        <planeGeometry args={[2.6, 5.2]} />
      </mesh>
      <mesh position={[-0.2, 2.6, 1.4]} rotation={[0, 0.2, 0]} material={sail}>
        <planeGeometry args={[1.8, 3.4]} />
      </mesh>
    </group>
  );
}
