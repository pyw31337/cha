import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { LANE_W, isVehicleKind, roadLift, roadOffset, roadYaw, sim, type ActorKind } from "@/game/sim";
import { SPARK_PALETTE, paint, softGlowTexture } from "@/game/theme3d";
import { vehicleById, useGarage } from "@/game/vehicles";
import {
  BarrierModel,
  BoxModel,
  CoinModel,
  FuelModel,
  HeroVehicle,
  OilModel,
  RingModel,
  StripeModel,
  RampModel,
  SportPickupModel,
  SportTransformedModel,
  TankModel,
  TankPickupModel,
  TrafficVehicle,
} from "@/game/models";
import { Inkify } from "@/game/ink";
import { World } from "@/game/world";
import { PostFx } from "@/game/postfx";
import { BoostSparks, Rain, TireSpray } from "@/game/weather";
import { gfxDprRange, gfxProfile, useGfxLevel, type GfxLevel } from "@/game/gfx";
import { fxState } from "@/game/fxShared";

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
  const carWrap = useRef<THREE.Group>(null);
  const tankWrap = useRef<THREE.Group>(null);
  const sportWrap = useRef<THREE.Group>(null);
  const barrelRef = useRef<THREE.Group>(null);
  const evo2 = useRef<THREE.Group>(null);
  const evo4 = useRef<THREE.Group>(null);
  const shadow = useRef<THREE.Mesh>(null);
  const wheels = useRef<(THREE.Group | null)[]>([]);
  const spin = useRef(0);
  const flames = useRef<THREE.Group>(null);
  const trails = useRef<THREE.Group>(null);
  const aura = useRef<THREE.Mesh>(null);
  const underglow = useRef<THREE.Mesh>(null);
  const rim = useRef<THREE.PointLight>(null);
  const muzzle = useRef<THREE.Sprite>(null);
  const headlight = useRef<THREE.SpotLight>(null);
  const headTarget = useRef<THREE.Object3D>(null);

  /* high-poly 통계: 플레이어 GV80 메시/삼각형 수 계측(검증용) */
  useEffect(() => {
    const g = carWrap.current;
    if (!g) return;
    let tris = 0;
    let meshes = 0;
    g.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m.userData.__inkHull) return;
      const geo = m.geometry as THREE.BufferGeometry | undefined;
      if (!geo) return;
      const count = geo.index ? geo.index.count : (geo.getAttribute("position")?.count ?? 0);
      tris += Math.floor(count / 3);
      meshes++;
    });
    fxState.stats.highPolyTriangles = tris;
    fxState.stats.highPolyMeshes = meshes;
    fxState.stats.heroVehicle = vehicleId;
  }, [vehicleId, colorIdx]);

  useEffect(() => {
    if (headlight.current && headTarget.current) {
      headlight.current.target = headTarget.current;
      headlight.current.target.updateMatrixWorld();
    }
  });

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
  const trailMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff5a1a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const auraMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffd23a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const underMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#39e6ff",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const wingMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#39e6ff",
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      }),
    [],
  );
  const evoDark = useMemo(() => paint("#1c2028", { roughness: 0.35, metalness: 0.5 }), []);
  const evoNeon = useMemo(() => new THREE.MeshBasicMaterial({ color: "#ff8a1a", toneMapped: false }), []);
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
  /* v6: warm flame booster jets (orange / white-hot / gold) — subtle, no pastel stripe clutter */
  const boostRayMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff9a2a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  const boostCoreMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  const boostPinkMat = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ff6a1a",
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
      }),
    [],
  );
  const boostRays = useRef<THREE.Group>(null);
  const ribbons = useRef<THREE.Group>(null);

  useEffect(() => {
    wheels.current = [];
  }, [vehicleId]);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const g = root.current;
    const b = body.current;
    if (!g || !b) return;
    const t = performance.now() / 1000;
    const s = sim.distance;
    const cx = roadOffset(s);
    const cy = roadLift(s);

    /* transformation states + end-of-effect blink warning */
    const tankOn = sim.tank > 0;
    const sportOn = sim.sport > 0 && !tankOn;
    const tankBlink = tankOn && sim.tank <= 2;
    const sportBlink = sportOn && sim.sport <= 1.4;
    const flipA = Math.floor(t * 13) % 2 === 0;
    const flipB = Math.floor(t * 16) % 2 === 0;
    const showTank = tankOn && (!tankBlink || flipA);
    const showSport = sportOn && (!sportBlink || flipB);
    const showCar = !tankOn && !sportOn;
    if (carWrap.current) carWrap.current.visible = showCar;
    if (tankWrap.current) tankWrap.current.visible = showTank;
    if (sportWrap.current) sportWrap.current.visible = showSport;

    /* aerial stunt spin */
    let rx = 0;
    let ry = 0;
    let rz = 0;
    if (sim.stunt) {
      const p = sim.stuntT;
      const e = p * p * (3 - 2 * p);
      if (sim.stunt === "barrel") rz = e * Math.PI * (sim.stuntDur > 1.02 ? 4 : 2);
      else if (sim.stunt === "flat") ry = e * Math.PI * 2;
      else if (sim.stunt === "backflip") rx = -e * Math.PI * 2;
      else {
        rz = e * Math.PI * 2;
        rx = Math.sin(e * Math.PI) * 1.1;
      }
    }

    /* crash feedback: the car never rolls on impact — only a small bonnet nod
       (pitch) and a brief lateral/vertical shudder for the 0.5s stagger */
    const shakeAmt = Math.max(0, sim.crashShake / 0.5);
    const jx = shakeAmt > 0 ? Math.sin(t * 71) * 0.045 * shakeAmt : 0;
    const jz = shakeAmt > 0 ? Math.sin(t * 59 + 1.3) * 0.035 * shakeAmt : 0;
    const jy = shakeAmt > 0 ? Math.abs(Math.sin(t * 47)) * 0.07 * shakeAmt : 0;
    const nodPitch = -sim.nod * 0.085;
    g.position.set(cx + sim.x + jx, cy + sim.y + jy, 0);
    g.rotation.set(rx + nodPitch + jz, roadYaw(s) + sim.steerYaw + ry + jx * 0.6, sim.roll + rz);

    // squash & stretch (tank is heavier: smaller squash)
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
      const sc = THREE.MathUtils.clamp(1 - sim.y * 0.12, 0.6, 1) * (tankOn ? 1.35 : sportOn ? 1.05 : 1);
      m.scale.set(1.5 * sc, 2.7 * sc, 1);
    }

    const playing = sim.status === "play";
    const lvl = sim.combo;

    /* combo evolution visuals (GV80) */
    const evo2On = showCar && playing && (lvl >= 2 || sim.fever);
    if (evo2.current) evo2.current.visible = evo2On;
    const evo4On = showCar && playing && (lvl >= 4 || sim.fever);
    if (evo4.current) evo4.current.visible = evo4On;
    if (evoNeon) evoNeon.color.set(sim.fever ? "#ff3b1a" : lvl >= 6 ? "#ffd23a" : "#ff8a1a");

    // neon underglow (combo 4+)
    const ug = underglow.current;
    if (ug) {
      ug.visible = evo4On;
      if (evo4On) {
        underMat.color.set(sim.fever ? "#ff4a22" : lvl >= 6 ? "#ffd23a" : "#39e6ff");
        underMat.opacity = 0.22 + Math.sin(t * 14) * 0.06 + (sim.fever ? 0.08 : 0);
      }
    }
    if (wingMat) {
      wingMat.color.set(sim.fever ? "#ff3b1a" : "#39e6ff");
      wingMat.opacity = evo4On ? 0.55 + Math.sin(t * 18) * 0.15 : 0;
    }

    // turbo flames (both cars)
    const fl = flames.current;
    if (fl) {
      const on = playing && showCar && (sim.boost > 0 || sim.rush > 0 || lvl >= 2 || sim.fever);
      fl.visible = on;
      if (on) {
        flameMat.color.set(sim.fever ? "#ff3b1a" : lvl >= 6 ? "#ffd23a" : sim.combo >= 4 ? "#ff6a1a" : "#ff9a2a");
        flameMat.opacity = (sim.boost > 0 || sim.rush > 0 ? 0.7 : 0.5) + Math.sin(t * 38) * 0.25;
        const flick = (sim.boost > 0 || sim.rush > 0 ? 0.75 : 0.5) + Math.abs(Math.sin(t * 27)) * 0.55 + (lvl >= 4 ? 0.25 : 0);
        fl.scale.set(1 + (lvl >= 4 ? 0.2 : 0), flick, 1);
      } else {
        flameMat.opacity = 0;
      }
    }

    // dual roaring flame trails: combo 6+ / fever / boost / sport / stunt
    const tr = trails.current;
    if (tr) {
      const on = playing && (sportOn || Boolean(sim.stunt) || (showCar && (lvl >= 6 || sim.fever || sim.boost > 0)));
      tr.visible = on;
      if (on) {
        trailMat.color.set(
          sim.stunt ? "#39e6ff" : sportOn ? "#10e3ff" : sim.fever ? "#ff2f1a" : lvl >= 6 ? "#ffb21a" : "#ff9a2a",
        );
        trailMat.opacity = (sportOn || sim.stunt ? 0.78 : sim.fever ? 0.62 : lvl >= 6 ? 0.58 : 0.5) + Math.sin(t * 31) * 0.12;
        const len = 0.85 + Math.abs(Math.sin(t * 22)) * 0.5 + (sim.fever || sportOn ? 0.45 : 0) + (lvl >= 6 ? 0.2 : 0);
        tr.scale.set(sportOn ? 1.15 : 1, 1, len);
      } else {
        trailMat.opacity = 0;
      }
    }

    // golden aura ring (combo 6+ / fever)
    const au = aura.current;
    if (au) {
      const aOn = showCar && playing && (lvl >= 6 || sim.fever);
      au.visible = aOn;
      if (aOn) {
        auraMat.color.set(sim.fever ? "#ff3b1a" : "#ffd23a");
        auraMat.opacity = Math.min(0.42, 0.18 + (sim.fever ? 0.16 : 0.06) + Math.sin(t * 17) * 0.05);
        const sc = 1 + Math.sin(t * 12) * 0.05 + (sim.fever ? 0.14 : 0);
        au.scale.set(sc, sc, sc);
      }
    }

    // rim light attached to the car
    if (rim.current) {
      const hot = playing && (lvl >= 3 || sim.fever || sportOn || Boolean(sim.stunt));
      rim.current.intensity = hot ? 6 + (sim.fever ? 8 : 0) + sim.zeroMix * 6 + Math.sin(t * 20) * 2 : 0;
      rim.current.color.set(
        sim.stunt || sportOn ? "#39e6ff" : sim.fever ? "#ff4a1a" : lvl >= 6 ? "#ff3a1a" : lvl >= 4 ? "#ff9a3a" : "#ffd24a",
      );
    }

    // v4 plasma booster rays: sharp blue / white / pink beams trailing along the lane
    const br = boostRays.current;
    if (br) {
      const rayOn =
        playing && showCar && (sim.boost > 0 || sim.rush > 0 || sim.fever || sportOn || Boolean(sim.stunt) || lvl >= 4);
      br.visible = rayOn;
      if (rayOn) {
        const k = 0.7 + Math.abs(Math.sin(t * 27)) * 0.35 + (sim.boost > 0 || sim.rush > 0 ? 0.3 : 0) + sim.zeroMix * 0.15;
        boostRayMat.opacity = Math.min(1, 0.34 * k);
        boostCoreMat.opacity = Math.min(1, 0.42 * k);
        boostPinkMat.opacity = Math.min(1, 0.2 * k);
        br.scale.set(0.8, 0.8, 0.55 + k * 0.42);
        br.rotation.z = Math.sin(t * 21) * 0.02;
      }
    }

    // tank barrel recoil + muzzle flash
    if (barrelRef.current) {
      barrelRef.current.position.z = -0.7 + sim.tankRecoil * 0.55;
    }
    if (muzzle.current) {
      const m = sim.cannonFlash;
      muzzle.current.visible = m > 0.03 && tankOn;
      if (m > 0.03) {
        const sc = 1.6 + (1 - m) * 2.4;
        muzzle.current.scale.set(sc, sc, 1);
        (muzzle.current.material as THREE.SpriteMaterial).opacity = Math.min(1, m * 1.7);
      }
    }

    // slipstream ribbons
    const rb = ribbons.current;
    if (rb) {
      const on = playing && sim.slip && showCar;
      rb.visible = on;
      if (on) {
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
        {/* neon underglow (combo 4+) */}
        <mesh ref={underglow} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.055, 0.15]} material={underMat} visible={false} renderOrder={2}>
          <planeGeometry args={[2.2, 4.6]} />
        </mesh>
        {/* thin golden aura ring (combo 6+ / fever) */}
        <mesh ref={aura} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.065, 0.2]} material={auraMat} visible={false} renderOrder={2}>
          <ringGeometry args={[1.35, 1.85, 32]} />
        </mesh>
        <pointLight ref={rim} position={[0, 1.4, 2.2]} distance={9} decay={2} intensity={0} color="#ffb21a" />
        {/* 5. Emissive Lighting: GV80 헤드라이트 빔(젖은 노면을 밝힌다) */}
        <object3D ref={headTarget} position={[0, 0.1, -22]} />
        <spotLight
          ref={headlight}
          position={[0, 0.98, -2.3]}
          angle={0.46}
          penumbra={0.7}
          distance={36}
          decay={1.7}
          intensity={110}
          color="#fff0cf"
        />
        <group ref={body}>
          <group ref={carWrap}>
            <HeroVehicle
              vehicleId={vehicleId}
              body={color.body}
              accent={color.accent}
              onWheel={(w, i) => {
                wheels.current[i] = w;
              }}
            />
            {/* combo 2-3: rear wing spoiler */}
            <group ref={evo2} visible={false}>
              <mesh position={[0, 1.97, 2.28]} material={evoDark} castShadow>
                <boxGeometry args={[1.6, 0.06, 0.32]} />
              </mesh>
              <mesh position={[0.58, 1.86, 2.24]} material={evoDark}>
                <boxGeometry args={[0.07, 0.22, 0.1]} />
              </mesh>
              <mesh position={[-0.58, 1.86, 2.24]} material={evoDark}>
                <boxGeometry args={[0.07, 0.22, 0.1]} />
              </mesh>
              <mesh position={[0.84, 1.99, 2.28]} material={evoNeon}>
                <boxGeometry args={[0.05, 0.15, 0.34]} />
              </mesh>
              <mesh position={[-0.84, 1.99, 2.28]} material={evoNeon}>
                <boxGeometry args={[0.05, 0.15, 0.34]} />
              </mesh>
            </group>
            {/* combo 4-5: side energy fins */}
            <group ref={evo4} visible={false}>
              <mesh position={[1.08, 0.9, 1.45]} rotation={[0, 0, -0.5]} material={wingMat}>
                <boxGeometry args={[0.6, 0.05, 0.95]} />
              </mesh>
              <mesh position={[-1.08, 0.9, 1.45]} rotation={[0, 0, 0.5]} material={wingMat}>
                <boxGeometry args={[0.6, 0.05, 0.95]} />
              </mesh>
              <mesh position={[1.02, 0.82, -1.35]} rotation={[0, 0, -0.45]} material={wingMat}>
                <boxGeometry args={[0.48, 0.04, 0.72]} />
              </mesh>
              <mesh position={[-1.02, 0.82, -1.35]} rotation={[0, 0, 0.45]} material={wingMat}>
                <boxGeometry args={[0.48, 0.04, 0.72]} />
              </mesh>
            </group>
            {/* exhaust flames */}
            <group ref={flames} visible={false}>
              <mesh position={[0.46, 0.44, 3.5]} rotation={[-Math.PI / 2, 0, 0]} material={flameMat}>
                <coneGeometry args={[0.3, 2.0, 8]} />
              </mesh>
              <mesh position={[-0.46, 0.44, 3.5]} rotation={[-Math.PI / 2, 0, 0]} material={flameMat}>
                <coneGeometry args={[0.3, 2.0, 8]} />
              </mesh>
            </group>
            {/* dual roaring flame trails */}
            <group ref={trails} visible={false}>
              <mesh position={[0.46, 0.5, 4.4]} rotation={[Math.PI / 2, 0, 0]} material={trailMat}>
                <coneGeometry args={[0.44, 5.0, 10]} />
              </mesh>
              <mesh position={[-0.46, 0.5, 4.4]} rotation={[Math.PI / 2, 0, 0]} material={trailMat}>
                <coneGeometry args={[0.44, 5.0, 10]} />
              </mesh>
            </group>
            {/* v4 plasma booster rays — long sharp blue / white / pink beams */}
            <group ref={boostRays} visible={false}>
              {[1, -1].map((side) => (
                <group key={side}>
                  <mesh position={[side * 0.44, 0.52, 3.1 + 6.0]} rotation={[Math.PI / 2, 0, 0]} material={boostRayMat}>
                    <coneGeometry args={[0.3, 12.0, 8]} />
                  </mesh>
                  <mesh position={[side * 0.44, 0.52, 3.1 + 4.0]} rotation={[Math.PI / 2, 0, 0]} material={boostCoreMat}>
                    <coneGeometry args={[0.12, 8.0, 8]} />
                  </mesh>
                  <mesh position={[side * 0.98, 0.46, 3.0 + 4.6]} rotation={[Math.PI / 2, 0, side * 0.03]} material={boostRayMat}>
                    <coneGeometry args={[0.16, 9.2, 6]} />
                  </mesh>
                </group>
              ))}
              <mesh position={[0, 0.6, 3.1 + 7.0]} rotation={[Math.PI / 2, 0, 0]} material={boostPinkMat}>
                <coneGeometry args={[0.34, 14.0, 8]} />
              </mesh>
            </group>
          </group>
          {/* sports-car event transformation */}
          <group ref={sportWrap} visible={false}>
            <SportTransformedModel />
          </group>
          {/* transformed ink-cartoon tank */}
          <group ref={tankWrap} visible={false}>
            <Inkify weight={1.15}>
              <TankModel barrelRef={barrelRef} />
            </Inkify>
            <sprite ref={muzzle} position={[0, 1.86, -3.6]} visible={false}>
              <spriteMaterial
                map={softGlowTexture()}
                color="#fff2a8"
                transparent
                opacity={0}
                blending={THREE.AdditiveBlending}
                depthWrite={false}
                toneMapped={false}
              />
            </sprite>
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
    const visible = a.alive && a.z > -238 && a.z < 24;
    g.visible = visible;
    if (!visible) return;
    /* recycled far away: scale-fade in through the fog and only vanish far behind the camera */
    const fadeIn = a.fly > 0 ? 1 : THREE.MathUtils.smoothstep(a.z, -106, -66);
    g.scale.setScalar(Math.max(0.001, fadeIn));

    if (a.kind !== infoRef.current?.kind || a.color !== infoRef.current?.color) {
      infoRef.current = { kind: a.kind, color: a.color };
      setInfo(infoRef.current);
      wheels.current = [];
    }

    const dt = Math.min(delta, 0.05);
    const s = sim.distance - a.z;
    const cx = roadOffset(s) + a.lane * LANE_W + a.mag;
    const cy = roadLift(s);
    const lift = a.kind === "coin" && a.y === 0 ? 0.74 : 0;
    g.position.set(cx, cy + a.y + lift, a.z);
    const yaw = roadYaw(s);
    if (a.fly > 0) {
      /* tumbling flight: 3-axis spin that keeps accelerating while airborne */
      const tFly = Math.max(0, 2.7 - a.fly);
      g.rotation.set(tFly * a.flySpin * 0.62, yaw + tFly * 1.5, tFly * a.flySpin);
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
      } else if (a.kind === "fuel" || a.kind === "box" || a.kind === "tank" || a.kind === "sportItem") {
        m.rotation.y = a.kind === "tank" ? t * 1.5 + a.seed : t * 1.9 + a.seed;
        m.position.y = (a.kind === "tank" ? 0.42 : a.kind === "sportItem" ? 0.34 : 0) + Math.sin(t * 2.6 + a.seed) * 0.14;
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
      const ground = a.y < 0.25 && a.fly <= 0 && a.kind !== "ring" && a.kind !== "ramp" && a.kind !== "rampRoll";
      sh.visible = ground;
      if (ground) {
        sh.position.set(cx, cy + 0.045, a.z + 0.1);
        sh.rotation.set(-Math.PI / 2, 0, 0);
        const scale = a.kind === "truck" ? 2.0 : a.kind === "coin" || a.kind === "barrier" || a.kind === "tank" || a.kind === "sportItem" ? 0.7 : 1.15;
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
    else if (k === "tank") content = <TankPickupModel />;
    else if (k === "sportItem") content = <SportPickupModel />;
    else if (k === "ramp") content = <RampModel />;
    else if (k === "rampRoll") content = <RampModel roll />;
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
/* Tank shells                                                         */
/* ------------------------------------------------------------------ */

function ShellProjectiles() {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    for (let i = 0; i < 5; i++) {
      const g = refs.current[i];
      if (!g) continue;
      const sh = sim.shells[i];
      if (!sh) {
        g.visible = false;
        continue;
      }
      g.visible = true;
      const s = sim.distance - sh.z;
      g.position.set(roadOffset(s) + sh.x, roadLift(s) + sh.y, sh.z);
    }
  });
  return (
    <>
      {Array.from({ length: 5 }, (_, i) => (
        <group
          key={i}
          visible={false}
          ref={(g) => {
            refs.current[i] = g;
          }}
        >
          <mesh>
            <sphereGeometry args={[0.24, 10, 8]} />
            <meshBasicMaterial color="#fff0a0" toneMapped={false} />
          </mesh>
          <sprite scale={[2.6, 2.6, 1]}>
            <spriteMaterial
              map={softGlowTexture()}
              color="#ffb23a"
              transparent
              opacity={0.85}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </sprite>
          <mesh position={[0, 0, 1.4]} rotation={[Math.PI / 2, 0, 0]}>
            <coneGeometry args={[0.3, 2.8, 8]} />
            <meshBasicMaterial color="#ff7a1a" transparent opacity={0.6} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ))}
    </>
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
            gl_PointSize = clamp(aSize * (340.0 / max(1.0, -mv.z)), 1.0, 48.0);
            vAlpha = aAlpha * smoothstep(1.2, 6.0, -mv.z);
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
/* Camera rig — dynamic speed camera                                   */
/* ------------------------------------------------------------------ */

function Rig() {
  const { camera } = useThree();
  const desired = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const zoom = useRef(0);
  const punch = useRef(0);
  const feverS = useRef(0);
  const smoothSpeed = useRef(24);

  useFrame((_, delta) => {
    const dt = Math.min(delta, 0.05);
    const t = performance.now() / 1000;
    const s = sim.distance;
    const roadX = roadOffset(s);
    const roadY = roadLift(s);

    if (sim.status === "menu") {
      const orbit = t * 0.24;
      desired.set(
        roadX + sim.x * 0.4 + Math.sin(orbit) * 3.6,
        roadY + 3.1 + Math.sin(t * 0.31) * 0.4,
        10.4 + Math.cos(orbit) * 1.4,
      );
      camera.position.lerp(desired, 1 - Math.exp(-2.6 * dt));
      look.set(roadX + sim.x * 0.7, roadY - 0.9, -14);
      camera.lookAt(look);
      if (camera instanceof THREE.PerspectiveCamera) {
        const target = 50;
        if (Math.abs(target - camera.fov) > 0.2) {
          camera.fov += (target - camera.fov) * (1 - Math.exp(-3 * dt));
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    /* debug showcase camera (near orbit around the player car) */
    if (sim.showcaseAz !== null) {
      const az = sim.showcaseAz;
      const px = roadX + sim.x;
      desired.set(px + Math.sin(az) * 5.6, roadY + 1.9 + sim.y, Math.cos(az) * 5.6);
      camera.position.lerp(desired, 1 - Math.exp(-8 * dt));
      look.set(px, roadY + 0.92 + sim.y, 0);
      camera.lookAt(look);
      if (camera instanceof THREE.PerspectiveCamera) {
        const target = 42;
        if (Math.abs(target - camera.fov) > 0.2) {
          camera.fov += (target - camera.fov) * (1 - Math.exp(-6 * dt));
          camera.updateProjectionMatrix();
        }
      }
      return;
    }

    /* speed-responsive framing: slow = close/low/big car, fast = far/high/wide */
    smoothSpeed.current += (sim.speed - smoothSpeed.current) * (1 - Math.exp(-5 * dt));
    const kmh = smoothSpeed.current * 3.6;
    const pace = THREE.MathUtils.smoothstep(kmh, 70, 230);
    const boosting = sim.boost > 0 || sim.tank > 0 || sim.sport > 0 ? 1 : 0;
    zoom.current += (boosting - zoom.current) * (1 - Math.exp(-4 * dt));
    feverS.current += ((sim.fever ? 1 : 0) - feverS.current) * (1 - Math.exp(-4 * dt));
    punch.current += (sim.camPunch - punch.current) * (1 - Math.exp(-10 * dt));

    const crash = sim.wreck > 0 ? sim.wreck / 0.5 : 0;

    let height = THREE.MathUtils.lerp(4.05, 8.5, pace);
    let back = THREE.MathUtils.lerp(7.3, 14.6, pace);
    back += zoom.current * 2.4 + feverS.current * 0.9;
    height += zoom.current * 0.6 + feverS.current * 0.3;
    height += sim.y * 0.6; // jump: rise to see the landing
    back -= crash * 2.6; // crash: push in for the impact
    height -= crash * 0.8;
    back -= punch.current * 0.65; // combo zoom punch
    back -= sim.dashKick * 0.9; // 터보 순간 카메라가 뒤로 빠지며 넓어지는 킥
    if (sim.tank > 0) {
      height += 0.95;
      back += 0.9;
    }

    desired.set(roadX + sim.x * 0.78, roadY + height + sim.y * 0.1, back);
    const shakeAmp = sim.shake;
    if (shakeAmp > 0) {
      desired.x += (Math.random() - 0.5) * shakeAmp * 0.95;
      desired.y += (Math.random() - 0.5) * shakeAmp * 0.6;
    }
    const camK = sim.status === "over" ? 1.8 : 7.4;
    camera.position.lerp(desired, 1 - Math.exp(-camK * dt));

    const ahead = THREE.MathUtils.lerp(12, 34, pace);
    const sAhead = s + ahead;
    look.set(
      roadOffset(sAhead) + sim.x * 0.55,
      roadLift(sAhead) + THREE.MathUtils.lerp(0.82, 1.65, pace) + sim.y * 0.22,
      -ahead,
    );
    camera.lookAt(look);

    /* aerial stunt camera: roll tilt + fov surge */
    if (sim.stunt) {
      const swell = Math.sin(Math.min(1, sim.stuntT) * Math.PI);
      const tilt = swell * (sim.stunt === "barrel" ? 0.3 : sim.stunt === "cork" ? 0.22 : sim.stunt === "flat" ? 0.1 : 0.13);
      camera.rotateZ(tilt);
    }
    /* 충돌 순간 짧은 롤 흔들림 — “쿵!” 하는 무게감을 카메라로도 전달 */
    if (crash > 0) {
      camera.rotateZ(Math.sin(t * 58) * 0.045 * crash);
      camera.rotateX(Math.sin(t * 43 + 1.1) * 0.02 * crash);
    }

    if (camera instanceof THREE.PerspectiveCamera) {
      const target =
        THREE.MathUtils.lerp(47, 71, pace) +
        zoom.current * 5 +
        feverS.current * 2.5 -
        crash * 5.5 +
        sim.dashKick * 8 +
        (sim.slip ? 1.5 : 0) -
        punch.current * 1.5 +
        (sim.stunt ? Math.sin(Math.min(1, sim.stuntT) * Math.PI) * 8 : 0);
      if (Math.abs(target - camera.fov) > 0.1) {
        camera.fov += (target - camera.fov) * (1 - Math.exp(-5 * dt));
        camera.updateProjectionMatrix();
      }
    }
  });
  return null;
}

/* ------------------------------------------------------------------ */
/* Skid marks on the asphalt (tire slip / scrape / hard braking)       */
/* ------------------------------------------------------------------ */

const SKID_MAX = 44;
const Y_AXIS = new THREE.Vector3(0, 1, 0);

function SkidMarks() {
  const ref = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const q = useMemo(() => new THREE.Quaternion(), []);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const marks = sim.skidMarks;
    mesh.visible = marks.length > 0;
    for (let i = 0; i < SKID_MAX; i++) {
      const m = marks[i];
      if (!m || m.life <= 0) {
        dummy.position.set(0, -999, 0);
        dummy.scale.set(0, 0, 0);
        dummy.quaternion.identity();
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
        continue;
      }
      const z = sim.distance - m.s;
      const x = roadOffset(m.s) + m.xOff;
      const y = roadLift(m.s) + 0.03;
      const fade = Math.min(1, m.life / 0.7);
      dummy.position.set(x, y, z);
      dummy.rotation.set(-Math.PI / 2, 0, 0);
      q.setFromAxisAngle(Y_AXIS, -m.yaw);
      dummy.quaternion.premultiply(q);
      dummy.scale.set(m.width * (0.6 + 0.4 * fade), m.len * (0.7 + 0.3 * fade), 1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, SKID_MAX]} visible={false} frustumCulled={false} renderOrder={1}>
      <planeGeometry args={[1, 1]} />
      <meshBasicMaterial color="#14161b" transparent opacity={0.5} depthWrite={false} toneMapped={false} />
    </instancedMesh>
  );
}

/* ------------------------------------------------------------------ */
/* Scene                                                               */
/* ------------------------------------------------------------------ */

function Scene({ level }: { level: GfxLevel }) {
  return (
    <>
      <color attach="background" args={["#0d1430"]} />
      <World />
      <SkidMarks />
      <PlayerCar />
      {sim.actors.map((_, i) => (
        <ActorItem key={i} index={i} />
      ))}
      <ShellProjectiles />
      <SparkParticles />
      {/* 6. Particle System: 비 · 타이어 물보라 · 부스트/추월 스파크 */}
      <Rain level={level} />
      <TireSpray level={level} />
      <BoostSparks level={level} />
      <Rig />
      {/* 4·7·8. Planar Reflection RT + Bloom + Motion Blur + Color Grading 파이프라인 */}
      <PostFx level={level} />
    </>
  );
}

export function RaceCanvas() {
  const level = useGfxLevel();
  const prof = gfxProfile(level);
  /* CSS 뷰포트 크기 — 픽셀 예산(pixelBudget) 안에 들어오도록 DPR 상한을 계산한다.
     탭 S7 FE 1280×800@2(4.1M px)처럼 고해상도 태블릿에서 드로잉 버퍼가 폭주하지 않게. */
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth || 1280 : 1280,
    h: typeof window !== "undefined" ? window.innerHeight || 720 : 720,
  }));
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth || 1280;
      const h = window.innerHeight || 720;
      setViewport((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    onResize();
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
    };
  }, []);
  const dpr = useMemo<[number, number]>(() => gfxDprRange(level, viewport.w, viewport.h), [level, viewport.w, viewport.h]);
  return (
    <Canvas
      shadows={prof.shadows}
      dpr={dpr}
      camera={{ position: [0, 6.5, 12], fov: 54, near: 0.1, far: 900 }}
      gl={{ antialias: true, alpha: false, powerPreference: "high-performance", stencil: false }}
    >
      <Scene level={level} />
    </Canvas>
  );
}
