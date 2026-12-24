import {
  playBoost,
  playCheckpoint,
  playCoin,
  playCombo,
  playCrash,
  playFuel,
  playGameOver,
  playJump,
  playLand,
  playLane,
  playPass,
  playSkid,
  playSmash,
  playStart,
  playStripe,
  playTurbo,
  playVoice,
  getVoiceLog,
  setEngine,
  setHeat,
  setMusicTheme,
  type VoiceKind,
} from "@/game/audio";
import { MAX_TURBO, useHud, type CalloutKind, type Floater } from "@/game/store";
import { useGarage, type RunResult } from "@/game/vehicles";

/* ------------------------------------------------------------------ */
/* Road geometry (shared with the 3D renderer)                         */
/* ------------------------------------------------------------------ */

export const LANE_W = 2.45;
export const LANES = [-2, -1, 0, 1, 2] as const;
export const ROAD_HALF = LANE_W * 2.5 + 1.25;
export const KM = 320;
export const THEME_COUNT = 3;
export const CHECKPOINT_GAP = 420;

/** Lateral road center at absolute distance `s` — gentle sweeping S-curves. */
export function roadOffset(s: number) {
  return Math.sin(s * 0.0105) * 8.5 + Math.sin(s * 0.0041 + 1.3) * 5.5 + Math.sin(s * 0.024 + 0.4) * 0.6;
}

export function roadSlope(s: number) {
  return (
    Math.cos(s * 0.0105) * 8.5 * 0.0105 +
    Math.cos(s * 0.0041 + 1.3) * 5.5 * 0.0041 +
    Math.cos(s * 0.024 + 0.4) * 0.6 * 0.024
  );
}

/** Yaw (radians) for an object facing forward along the road at `s`. */
export function roadYaw(s: number) {
  return -Math.atan(roadSlope(s));
}

/** Gentle rises and dips of the coastal highway. */
export function roadLift(s: number) {
  return 1.0 + Math.sin(s * 0.012 + 1.1) * 0.5 + Math.sin(s * 0.029 + 0.3) * 0.22;
}

/* ------------------------------------------------------------------ */
/* Types                                                               */
/* ------------------------------------------------------------------ */

export type ActorKind =
  | "car"
  | "truck"
  | "sport"
  | "police"
  | "ambulance"
  | "barrier"
  | "fuel"
  | "coin"
  | "box"
  | "stripe"
  | "oil"
  | "ring";

export function isVehicleKind(kind: ActorKind) {
  return kind === "car" || kind === "truck" || kind === "sport" || kind === "police" || kind === "ambulance";
}

export type Actor = {
  alive: boolean;
  kind: ActorKind;
  lane: number;
  z: number;
  y: number;
  color: number;
  scored: boolean;
  fly: number;
  flyVy: number;
  flyVx: number;
  flySpin: number;
  seed: number;
};

export type Spark = {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  color: number;
  size: number;
  smoke: boolean;
};

export const COMBO_NAMES = ["", "차!", "차차!", "차차차!", "기가차!", "기똥차!", "대단차!", "전설차!"] as const;

const COMBO_VOICE: VoiceKind[] = ["combo1", "combo1", "combo2", "combo3", "combo4", "combo5", "combo6", "combo7"];

const GRAVITY = 27;
const JUMP_V = 10.4;

function clampValue(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function shuffled<T>(input: readonly T[]): T[] {
  const arr = [...input];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i] as T;
    arr[i] = arr[j] as T;
    arr[j] = tmp;
  }
  return arr;
}

/* ------------------------------------------------------------------ */
/* Simulation                                                          */
/* ------------------------------------------------------------------ */

export class Sim {
  status: "menu" | "play" | "over" = "menu";

  /* player */
  x = 0;
  y = 0;
  vy = 0;
  laneTarget = 0;
  lane = 0;
  grounded = true;
  airTime = 0;
  roll = 0;
  steerYaw = 0;
  squash = 1;
  wreck = 0;
  driftT = 0;
  driftDir = 0;

  /* motion */
  speed = 0;
  distance = 0;
  fuel = 100;

  /* scoring */
  points = 0;
  gold = 0;
  wallet = 0;
  passes = 0;
  smash = 0;
  combo = 0;
  comboBest = 0;
  comboLeft = 0;
  comboPulse = 0;
  checkpoints = 0;
  nextCp = CHECKPOINT_GAP;
  result: RunResult | null = null;

  /* turbo / slip */
  turbo = 2;
  boost = 0;
  fever = false;
  rush = 0;
  slip = false;
  boostLock = 0;

  /* presentation */
  theme = 0;
  themeFlip = 0;
  shake = 0;
  flare = 0;
  flash = 0;
  callout = "";
  calloutKind: CalloutKind = "info";
  calloutSeq = 0;
  calloutLife = 0;
  calloutLifeMax = 0.9;
  hitstop = 0;

  /* input */
  keys = new Set<string>();
  wantTurbo = false;
  jumpHeld = false;
  private holdT = 0;

  /* actors / particles */
  actors: Actor[] = Array.from({ length: 60 }, (_, i) => ({
    alive: false,
    kind: "car" as ActorKind,
    lane: 0,
    z: 40,
    y: 0,
    color: 0,
    scored: false,
    fly: 0,
    flyVy: 0,
    flyVx: 0,
    flySpin: 0,
    seed: i * 7.13,
  }));

  sparks: Spark[] = Array.from({ length: 170 }, () => ({
    x: 0,
    y: -99,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    life: 0,
    maxLife: 1,
    color: 0,
    size: 0.3,
    smoke: false,
  }));

  floaters: Floater[] = [];

  private nextSpawn = 46;
  private hudT = 0;
  private sparkCursor = 0;
  private floaterSeq = 1;
  private turboLock = 0;
  private calloutDirty = false;
  private wasSlip = false;
  private slipCalloutLock = 0;
  private demoElapsed = 0;
  private demoTimer = 0.4;
  private demoJumpLatch = false;

  /* ---------------------------------------------------------------- */

  scoreValue() {
    return Math.floor(this.distance * 18) + this.points;
  }

  kmValue() {
    return this.distance / KM;
  }

  bestValue() {
    return useGarage.getState().best;
  }

  private resetActors() {
    for (const a of this.actors) {
      a.alive = false;
      a.fly = 0;
      a.y = 0;
      a.scored = false;
      a.z = 40;
    }
  }

  private resetPlayer() {
    this.x = 0;
    this.y = 0;
    this.vy = 0;
    this.laneTarget = 0;
    this.lane = 0;
    this.grounded = true;
    this.airTime = 0;
    this.roll = 0;
    this.steerYaw = 0;
    this.squash = 1;
    this.wreck = 0;
    this.driftT = 0;
    this.driftDir = 0;
    this.boost = 0;
    this.fever = false;
    this.rush = 0;
    this.slip = false;
    this.boostLock = 0;
    this.turboLock = 0;
    this.wantTurbo = false;
    this.jumpHeld = false;
    this.holdT = 0;
    this.hitstop = 0;
    this.shake = 0;
    this.flare = 0;
    this.flash = 0;
    this.callout = "";
    this.calloutKind = "info";
    this.calloutLife = 0;
    this.floaters = [];
  }

  holdReset() {
    this.holdT = 0;
  }

  toMenu() {
    this.status = "menu";
    this.resetPlayer();
    this.resetActors();
    for (const s of this.sparks) s.life = 0;
    this.distance = 0;
    this.speed = 26;
    this.fuel = 100;
    this.points = 0;
    this.gold = 0;
    this.passes = 0;
    this.smash = 0;
    this.combo = 0;
    this.comboBest = 0;
    this.comboLeft = 0;
    this.comboPulse = 0;
    this.turbo = 2;
    this.theme = 0;
    this.themeFlip = 0;
    this.checkpoints = 0;
    this.nextCp = CHECKPOINT_GAP;
    this.nextSpawn = 40;
    this.result = null;
    this.wallet = useGarage.getState().wallet;
    this.demoElapsed = 0;
    this.demoTimer = 0.6;
    this.demoJumpLatch = false;
    this.calloutSeq += 1;
    this.calloutDirty = true;
    this.seedDemo();
    setHeat(0);
    setMusicTheme(0);
    this.pushHud(true);
  }

  start() {
    const garage = useGarage.getState();
    this.status = "play";
    this.resetPlayer();
    this.resetActors();
    for (const s of this.sparks) s.life = 0;
    this.distance = 0;
    this.speed = 24;
    this.fuel = 100;
    this.points = 0;
    this.gold = 0;
    this.wallet = garage.wallet;
    this.passes = 0;
    this.smash = 0;
    this.combo = 0;
    this.comboBest = 0;
    this.comboLeft = 0;
    this.comboPulse = 0;
    this.turbo = 2;
    this.theme = 0;
    this.themeFlip = 0;
    this.checkpoints = 0;
    this.nextCp = CHECKPOINT_GAP;
    this.nextSpawn = 46;
    this.result = null;
    this.wasSlip = false;
    this.slipCalloutLock = 0;
    this.calloutSeq += 1;
    this.calloutDirty = true;
    this.seedRoad();
    setHeat(0);
    setMusicTheme(0);
    playStart();
    this.pushHud(true);
  }

  /* ------------------------- input -------------------------------- */

  nudge(dir: number) {
    if (this.status !== "play") return;
    if (this.driftT > 0) return;
    const next = clampValue(this.laneTarget + dir, -2, 2);
    if (next === this.laneTarget) return;
    this.laneTarget = next;
    this.squash = 0.94;
    if (this.grounded) {
      playLane();
      this.emitTireSmoke();
    }
  }

  pressJump() {
    if (this.status !== "play") return;
    this.jumpHeld = true;
    if (this.grounded && this.y <= 0.06) this.doJump();
  }

  releaseJump() {
    this.jumpHeld = false;
  }

  requestTurbo() {
    if (this.status !== "play") return;
    this.wantTurbo = true;
  }

  /** Test hook: drain fuel so the result flow can be exercised quickly. */
  debugDepleteFuel() {
    if (this.status === "play") this.fuel = 0.01;
  }

  /** Test hook: jump straight to the next checkpoint (theme change + fanfare). */
  debugCheckpoint() {
    if (this.status === "play") {
      this.distance = Math.max(this.distance, this.nextCp);
    }
  }

  /** Test hook: place the player 120m before the next checkpoint arch. */
  debugApproachCheckpoint() {
    if (this.status === "play") {
      this.distance = Math.max(this.distance, this.nextCp - 120);
    }
  }

  private doJump() {
    this.vy = JUMP_V;
    this.grounded = false;
    this.airTime = 0;
    this.squash = 0.84;
    playJump();
    this.emitDustBurst(5);
  }

  /* ------------------------- main step ---------------------------- */

  step(rawDt: number) {
    const dt = Math.min(0.034, Math.max(0.001, rawDt));
    this.shake = Math.max(0, this.shake - dt * 2.2);
    this.flare = Math.max(0, this.flare - dt * 1.7);
    this.comboPulse = Math.max(0, this.comboPulse - dt * 2.6);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    this.themeFlip = Math.max(0, this.themeFlip - dt * 0.8);
    this.squash += (1 - this.squash) * (1 - Math.exp(-10 * dt));
    this.wreck = Math.max(0, this.wreck - dt);
    this.stepFloaters(dt);
    this.stepSparks(dt);

    if (this.calloutLife > 0 && this.status !== "over") {
      this.calloutLife -= dt;
      if (this.calloutLife <= 0) {
        this.callout = "";
        this.calloutDirty = true;
      }
    }

    if (this.status === "menu") {
      this.stepDemo(dt);
      this.pushHud(false, dt);
      return;
    }

    if (this.status === "over") {
      this.speed += (0 - this.speed) * (1 - Math.exp(-4 * dt));
      this.roll += (0 - this.roll) * (1 - Math.exp(-8 * dt));
      this.steerYaw += (0 - this.steerYaw) * (1 - Math.exp(-8 * dt));
      setEngine(0, false);
      this.pushHud(false, dt);
      return;
    }

    if (this.hitstop > 0) {
      this.hitstop -= dt;
      this.pushHud(false, dt);
      return;
    }

    this.stepPlay(dt);
  }

  private stepPlay(dt: number) {
    /* input hold repeat for steering keys */
    const leftHeld = this.keys.has("ArrowLeft") || this.keys.has("KeyA");
    const rightHeld = this.keys.has("ArrowRight") || this.keys.has("KeyD");
    if (leftHeld !== rightHeld) {
      this.holdT += dt;
      if (this.holdT > 0.2) {
        this.nudge(leftHeld ? -1 : 1);
        this.holdT = 0.065;
      }
    } else {
      this.holdT = 0;
    }
    if (this.turboLock > 0) this.turboLock -= dt;
    if (this.wantTurbo) {
      this.wantTurbo = false;
      this.tryTurbo();
    }

    /* lateral motion */
    let vx = 0;
    if (this.driftT > 0) {
      this.driftT -= dt;
      const before = this.x;
      this.x = clampValue(this.x + this.driftDir * LANE_W * 2.25 * dt, -LANE_W * 2.18, LANE_W * 2.18);
      vx = (this.x - before) / dt;
      this.laneTarget = clampValue(Math.round(this.x / LANE_W), -2, 2);
      if (this.driftT <= 0) this.driftDir = 0;
    } else {
      const before = this.x;
      this.x += (this.laneTarget * LANE_W - this.x) * (1 - Math.exp(-14 * dt));
      vx = (this.x - before) / dt;
    }
    this.lane = clampValue(Math.round(this.x / LANE_W), -2, 2);
    const rollTarget = clampValue(-vx * 0.03, -0.34, 0.34);
    this.roll += (rollTarget - this.roll) * (1 - Math.exp(-11 * dt));
    const yawTarget = clampValue(-vx * 0.024, -0.3, 0.3);
    this.steerYaw += (yawTarget - this.steerYaw) * (1 - Math.exp(-14 * dt));

    /* jump physics */
    if (!this.jumpHeld && this.vy > 4) this.vy -= 30 * dt;
    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (!this.grounded) this.airTime += dt;
    if (this.y <= 0) {
      this.y = 0;
      this.vy = 0;
      if (!this.grounded) {
        const landedAir = this.airTime;
        this.grounded = true;
        this.airTime = 0;
        if (landedAir > 0.16) this.onLand(landedAir);
      }
    }

    /* speed */
    const cruise = Math.min(58, 34 + this.distance * 0.0075);
    const nowSlip = this.detectSlip();
    if (nowSlip && !this.wasSlip) {
      if (this.slipCalloutLock <= 0) {
        this.floaters.push({ id: this.floaterSeq++, text: "슬립스트림!", life: 1, x: 0, y: -0.5, tone: "air" });
        if (this.floaters.length > 8) this.floaters.shift();
        playLane();
        this.slipCalloutLock = 1.6;
      }
    }
    this.slip = nowSlip;
    this.wasSlip = nowSlip;
    if (this.slipCalloutLock > 0) this.slipCalloutLock -= dt;

    let target = cruise;
    if (this.slip) target *= 1.13;
    if (this.rush > 0) target *= 1.12;
    if (this.boost > 0) target = Math.max(target * 1.2, Math.min(72, cruise * 1.36));
    const accel = this.boost > 0 ? 4.4 : 2.9;
    this.speed += (target - this.speed) * (1 - Math.exp(-accel * dt));
    if (this.boost > 0) {
      this.boost -= dt;
      if (this.boost <= 0) {
        this.boost = 0;
        this.fever = false;
      }
    }
    if (this.rush > 0) this.rush = Math.max(0, this.rush - dt);
    setEngine(this.speed, true, this.boost > 0 || this.rush > 0 || this.slip);

    /* fuel */
    const burn = this.boost > 0 ? 1.55 : this.slip ? 0.78 : 1;
    this.fuel -= dt * (1.15 + this.speed * 0.026) * burn;
    if (this.fuel <= 0) {
      this.fuel = 0;
      this.gameOver();
      return;
    }

    /* world advance in sub steps so collisions never tunnel */
    const total = this.speed * dt;
    const sub = Math.max(1, Math.ceil(total / 0.8));
    const stepDist = total / sub;
    for (let s = 0; s < sub; s++) {
      this.distance += stepDist;
      this.updateActors(stepDist, dt / sub);
      if (this.status !== "play") {
        this.pushHud(true);
        return;
      }
      if (this.distance >= this.nextCp) this.checkpoint();
      if (this.distance >= this.nextSpawn) {
        this.spawnGroup(false);
        const spacing = Math.max(17, 29 - this.speed * 0.2);
        this.nextSpawn = this.distance + spacing;
      }
    }

    this.pushHud(false, dt);
  }

  private tryTurbo() {
    if (this.turbo <= 0 || this.turboLock > 0) return;
    this.turbo -= 1;
    this.turboLock = 0.32;
    this.boost = 3.2;
    this.fever = this.combo >= 4;
    this.speed = Math.max(this.speed, 44);
    this.shake = Math.max(this.shake, 0.45);
    this.flash = Math.max(this.flash, 0.35);
    this.squash = 1.08;
    this.popCallout(this.fever ? "피버 타임!" : "터보!", "turbo", 1.05);
    this.floater("터보!", 0, "turbo");
    this.burst(this.x - 0.7, 0.5, 1.9, 10, { color: 1, speed: 7, up: 5, life: 0.4, size: 0.36 });
    this.burst(this.x + 0.7, 0.5, 1.9, 10, { color: 1, speed: 7, up: 5, life: 0.4, size: 0.36 });
    playTurbo();
    playVoice("turbo");
  }

  private detectSlip() {
    for (const a of this.actors) {
      if (!a.alive || a.fly > 0 || a.scored) continue;
      if (!isVehicleKind(a.kind)) continue;
      if (a.z < -19 || a.z > -4.4) continue;
      if (Math.abs(a.lane * LANE_W - this.x) < LANE_W * 0.62) return true;
    }
    return false;
  }

  private onLand(airTime: number) {
    this.squash = 0.86;
    playLand();
    this.emitDustBurst(9);
    if (airTime < 0.22) return;
    const reach = LANE_W * 1.55;
    let smashed = 0;
    for (const a of this.actors) {
      if (!a.alive || a.fly > 0 || a.scored) continue;
      if (!(isVehicleKind(a.kind) || a.kind === "barrier")) continue;
      if (Math.abs(a.z) > 5.4) continue;
      if (Math.abs(a.lane * LANE_W - this.x) > reach) continue;
      this.smashActor(a, a.kind === "truck" ? 800 : 500, "land");
      smashed += 1;
    }
    if (smashed > 0) {
      this.points += 150 * smashed;
      this.shake = Math.max(this.shake, 0.55);
      this.hitstop = Math.max(this.hitstop, 0.045);
      this.flare = Math.min(1, this.flare + 0.4);
      this.confetti(this.x, 0.7, 0, 8 + smashed * 2);
      this.popCallout("스매시!", "smash", 0.95);
    }
  }

  private updateActors(stepDist: number, dt: number) {
    for (const a of this.actors) {
      if (!a.alive) continue;
      if (a.fly > 0) {
        a.fly -= dt;
        a.z += stepDist * 0.72 + a.flyVx * dt * 0.2;
        a.y += a.flyVy * dt;
        a.flyVy -= 24 * dt;
        if (a.fly <= 0 || a.y < -3) {
          a.alive = false;
          a.fly = 0;
          a.y = 0;
        }
        continue;
      }
      const before = a.z;
      a.z += stepDist;
      if (a.z > 3.2) {
        a.alive = false;
        continue;
      }
      this.collide(a, before);
      if (this.status !== "play") return;
      if (a.alive && !a.scored && before < 0.2 && a.z >= 0.2) this.considerGraze(a);
      if (a.alive && a.z > 2.4) {
        if (isVehicleKind(a.kind) && !a.scored) this.awardPass(a);
        a.alive = false;
      }
    }
  }

  /* ------------------------- collisions --------------------------- */

  private collide(a: Actor, _before: number) {
    if (!a.alive || a.scored || a.fly > 0) return;
    const ax = a.lane * LANE_W;
    const dx = Math.abs(ax - this.x);
    const kind = a.kind;

    if (kind === "coin") {
      if (a.z < -1.2 || a.z > 1.5) return;
      if (dx > LANE_W * 0.74) return;
      if (a.y > 0.35) {
        if (Math.abs(this.y - a.y) > 1.25) return;
      } else if (this.y > 1.35) return;
      a.alive = false;
      this.gold += 1;
      this.wallet += 1;
      useGarage.getState().addWallet(1);
      this.points += 15;
      this.floater("+1", (a.lane / 2) * 0.55, "gold");
      this.burst(ax, a.y + 0.6, a.z, 5, { color: 2, speed: 4, up: 4, life: 0.3, size: 0.24 });
      playCoin();
      return;
    }

    if (kind === "ring") {
      if (a.z < -1.5 || a.z > 1.5) return;
      if (dx > LANE_W * 0.78) return;
      if (Math.abs(this.y - a.y) > 1.2) return;
      a.alive = false;
      this.points += 200;
      this.turbo = Math.min(MAX_TURBO, this.turbo + 1);
      this.floater("링 보너스 +200", 0, "air");
      this.burst(ax, a.y, a.z, 16, { color: 2, speed: 8, up: 7, life: 0.5, size: 0.34 });
      this.confetti(ax, a.y, a.z, 6);
      playCoin();
      playBoost();
      return;
    }

    if (kind === "fuel") {
      if (a.z < -1.3 || a.z > 1.5) return;
      if (dx > LANE_W * 0.72 || this.y > 1.5) return;
      a.alive = false;
      this.fuel = Math.min(100, this.fuel + 30);
      this.points += 40;
      this.floater("연료 +30", (a.lane / 2) * 0.5, "fuel");
      this.burst(ax, 0.8, a.z, 12, { color: 6, speed: 6, up: 5, life: 0.4, size: 0.3 });
      playFuel();
      return;
    }

    if (kind === "box") {
      if (a.z < -1.3 || a.z > 1.5) return;
      if (dx > LANE_W * 0.72 || this.y > 1.5) return;
      a.alive = false;
      const before = this.turbo;
      this.turbo = Math.min(MAX_TURBO, this.turbo + 1);
      this.points += 60;
      if (before >= MAX_TURBO) {
        this.boost = Math.max(this.boost, 1.7);
        this.rush = Math.max(this.rush, 1.7);
      }
      this.floater(before >= MAX_TURBO ? "부스터!" : "터보 +1", (a.lane / 2) * 0.5, "turbo");
      this.burst(ax, 0.9, a.z, 14, { color: 2, speed: 7, up: 6, life: 0.45, size: 0.32 });
      this.confetti(ax, 1, a.z, 5);
      playBoost();
      return;
    }

    if (kind === "stripe") {
      if (a.z < -1.6 || a.z > 1.3) return;
      if (dx > LANE_W * 0.78 || this.y > 1.3) return;
      a.alive = false;
      this.rush = Math.max(this.rush, 2.3);
      this.points += 60;
      this.floater("가속!", 0, "turbo");
      this.burst(ax, 0.3, a.z, 8, { color: 2, speed: 5, up: 3, life: 0.35, size: 0.28 });
      playStripe();
      return;
    }

    if (kind === "oil") {
      if (a.z < -1.4 || a.z > 1.3) return;
      if (dx > LANE_W * 0.56) return;
      if (this.y >= 0.4) return;
      a.alive = false;
      this.driftT = 0.64;
      this.driftDir = Math.random() < 0.5 ? -1 : 1;
      this.roll = 0.3 * this.driftDir;
      this.floater("미끄러짐!", 0, "air");
      this.shake = Math.max(this.shake, 0.4);
      this.emitTireSmoke();
      playSkid();
      return;
    }

    /* solids: vehicles + barriers */
    const widthLane =
      kind === "truck" ? 0.62 : kind === "barrier" ? 0.56 : kind === "sport" ? 0.46 : 0.48;
    if (a.z < -1.9 || a.z > 1.65) return;
    if (dx > LANE_W * widthLane) return;

    const need = kind === "truck" ? 1.72 : kind === "barrier" ? 0.72 : 1.2;
    const pts = kind === "truck" ? 950 : kind === "barrier" ? 550 : kind === "sport" ? 750 : 700;

    if (this.boost > 0) {
      this.smashActor(a, pts, "boost");
      this.shake = Math.max(this.shake, 0.55);
      return;
    }
    if (this.y >= need) {
      this.smashActor(a, pts, "jump");
      return;
    }

    /* crash */
    a.scored = true;
    a.fly = 0.78;
    a.flyVy = 5.4 + Math.random() * 2;
    a.flyVx = (this.x - ax) * 1.1 + (Math.random() - 0.5) * 2;
    a.flySpin = (Math.random() < 0.5 ? -1 : 1) * 7;
    this.wreck = 0.72;
    this.combo = 0;
    this.comboLeft = 0;
    setHeat(0);
    const hit = kind === "truck" ? 24 : kind === "barrier" ? 10 : kind === "police" || kind === "ambulance" ? 17 : 15;
    this.fuel = Math.max(0, this.fuel - hit);
    this.speed = Math.min(this.speed, 9);
    this.shake = 0.85;
    this.squash = 0.82;
    this.flare = Math.max(this.flare, 0.5);
    this.popCallout("쾅!", "crash", 1.0);
    this.burst(this.x, 0.7, 0.5, 22, { color: 1, speed: 11, up: 9, life: 0.55, size: 0.38 });
    this.confetti(this.x, 0.8, 0.5, 5);
    playCrash();
    if (this.fuel <= 0) this.gameOver();
  }

  private smashActor(a: Actor, pts: number, source: "land" | "boost" | "jump") {
    a.scored = true;
    a.fly = 1.05 + Math.random() * 0.3;
    a.flyVy = 8.4 + Math.random() * 4.6;
    a.flyVx = (Math.random() - 0.5) * 5 + (a.lane * LANE_W - this.x) * 0.5;
    a.flySpin = (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5);
    this.smash += 1;
    this.passes += 1;
    this.points += pts;
    this.floater(`+${pts}`, (a.lane / 2) * 0.55, "score");
    this.flare = Math.min(1, this.flare + 0.35);
    this.burst(a.lane * LANE_W, 0.9, a.z, 16, { color: 1, speed: 10, up: 9, life: 0.55, size: 0.36 });
    this.confetti(a.lane * LANE_W, 1, a.z, 6);
    playSmash();
    if (source === "boost") this.hitstop = Math.max(this.hitstop, 0.05);
    const label = source === "boost" ? "터보 돌파!" : "스매시!";
    this.addCombo(a, 1, true, label);
  }

  private addCombo(a: Actor, tightness: number, fromSmash: boolean, customCallout?: string) {
    this.combo += 1;
    this.comboBest = Math.max(this.comboBest, this.combo);
    this.comboLeft = 3.0;
    this.comboPulse = 1;
    const level = Math.min(7, this.combo);
    const base = fromSmash
      ? 260
      : a.kind === "truck"
        ? 220
        : a.kind === "sport" || a.kind === "police" || a.kind === "ambulance"
          ? 180
          : 140;
    const pts = Math.round((base + tightness * 120) * (1 + (this.combo - 1) * 0.5));
    this.points += pts;
    this.floater(`+${pts}`, (a.lane / 2) * 0.55, "score");
    const name = COMBO_NAMES[level] ?? "전설차!";
    this.popCallout(customCallout ?? name, "combo", 0.95);
    this.flare = Math.min(0.95, 0.3 + this.combo * 0.1);
    this.shake = Math.min(0.55, this.shake + 0.08);
    this.flame(this.x, Math.min(a.z, 0));
    playCombo(level);
    playVoice(COMBO_VOICE[level] ?? "combo7");
    setHeat(this.combo);
    this.pushHud(true);
  }

  private considerGraze(a: Actor) {
    if (a.scored || !a.alive || a.fly > 0) return;
    if (!isVehicleKind(a.kind)) return;
    const gap = Math.abs(a.lane * LANE_W - this.x);
    const hit = LANE_W * (a.kind === "truck" ? 0.62 : 0.48);
    const close = LANE_W * 1.2;
    if (gap <= hit || gap > close) return;
    a.scored = true;
    const tightness = 1 - (gap - hit) / (close - hit);
    this.passes += 1;
    const slipBonus = this.slip ? 80 : 0;
    if (slipBonus) {
      this.points += slipBonus;
      this.floater(`슬립 보너스 +${slipBonus}`, 0, "air");
    }
    this.addCombo(a, tightness, false);
  }

  private awardPass(a: Actor) {
    a.scored = true;
    this.passes += 1;
    this.points += 30;
  }

  private checkpoint() {
    this.checkpoints += 1;
    this.nextCp += CHECKPOINT_GAP;
    this.theme = (this.theme + 1) % THEME_COUNT;
    this.themeFlip = 1;
    this.fuel = Math.min(100, this.fuel + 28);
    this.turbo = Math.min(MAX_TURBO, this.turbo + 1);
    this.points += 800;
    this.flash = Math.max(this.flash, 0.6);
    this.shake = Math.max(this.shake, 0.35);
    this.floater("CHECKPOINT +800", 0, "fuel");
    this.popCallout("체크포인트!", "cp", 1.6);
    this.confetti(this.x, 1.4, -1, 22);
    this.burst(this.x, 1.2, -1, 24, { color: 2, speed: 12, up: 10, life: 0.8, size: 0.4 });
    playCheckpoint();
    playVoice("cp");
    setMusicTheme(this.theme);
    this.pushHud(true);
  }

  private gameOver() {
    if (this.status !== "play") return;
    this.status = "over";
    this.speed = 0;
    this.slip = false;
    this.boost = 0;
    this.fever = false;
    this.shake = 0.9;
    this.wreck = 0.8;
    this.hitstop = 0;
    const score = this.scoreValue();
    const garage = useGarage.getState();
    const bestNew = garage.submitRun(score);
    const result: RunResult = {
      score,
      km: this.kmValue(),
      best: Math.max(garage.best, score),
      bestNew,
      passes: this.passes,
      smash: this.smash,
      gold: this.gold,
      wallet: this.wallet,
      checkpoints: this.checkpoints,
      comboBest: this.comboBest,
      vehicleId: garage.vehicleId,
    };
    this.result = result;
    this.popCallout("연료 방전!", "crash", 1.6);
    setEngine(0, false);
    playCrash();
    playGameOver();
    this.pushHud(true);
  }

  /* ------------------------- spawning ----------------------------- */

  private placeAt(kind: ActorKind, lane: number, z: number, color = 0, y = 0) {
    const a = this.actors.find((item) => !item.alive);
    if (!a) return null;
    a.alive = true;
    a.kind = kind;
    a.lane = lane;
    a.z = z;
    a.y = y;
    a.color = color;
    a.scored = false;
    a.fly = 0;
    a.flyVy = 0;
    a.flyVx = 0;
    a.flySpin = 0;
    a.seed = Math.random() * 100;
    return a;
  }

  private seedRoad() {
    this.placeAt("coin", 0, -22);
    this.placeAt("coin", 0, -25.5);
    this.placeAt("coin", 0, -29);
    this.placeAt("stripe", 0, -37);
    this.placeAt("car", -2, -34, 0);
    this.placeAt("car", 2, -40, 1);
    this.placeAt("fuel", 1, -50);
    this.placeAt("truck", -1, -58);
    this.placeAt("box", 2, -62);
    this.placeAt("car", 1, -72, 3);
    this.placeAt("car", -2, -80, 4);
  }

  private seedDemo() {
    this.placeAt("car", -1, -26, 2);
    this.placeAt("coin", 0, -20);
    this.placeAt("coin", 0, -24);
    this.placeAt("car", 2, -44, 5);
    this.placeAt("truck", -2, -58);
    this.placeAt("stripe", 1, -34);
    this.placeAt("box", 1, -66);
    this.placeAt("sport", 1, -84, 1);
  }

  private spawnGroup(demo: boolean) {
    const zBase = demo ? -64 - this.speed * 0.4 : -64 - this.speed * 0.18;
    const lanes = shuffled(LANES);
    const solidCount = demo ? 1 : this.distance < 420 ? 1 : Math.random() < 0.62 ? 2 : 1;
    const used = new Set<number>();
    const solidActors: Actor[] = [];

    for (let i = 0; i < lanes.length && solidActors.length < solidCount; i++) {
      const lane = lanes[i] as number;
      if (lane === undefined) continue;
      if (demo && lane === this.laneTarget) continue;
      if (used.has(lane)) continue;
      used.add(lane);
      const roll = Math.random();
      let kind: ActorKind = "car";
      if (roll < 0.08) kind = "barrier";
      else if (roll < 0.28) kind = "truck";
      else if (roll < 0.4) kind = "sport";
      else if (roll < 0.46) kind = "police";
      else if (roll < 0.5) kind = "ambulance";
      const z = zBase - solidActors.length * 7 - Math.random() * 3;
      const placed = this.placeAt(kind, lane, z, Math.floor(Math.random() * 6));
      if (placed) solidActors.push(placed);
    }

    /* jump arcs / air rings over some solid obstacles */
    if (solidActors.length > 0 && (demo ? Math.random() < 0.5 : Math.random() < 0.34) && (demo || this.distance > 220)) {
      const target = solidActors[0];
      if (target) {
        if (Math.random() < 0.45) {
          this.placeAt("ring", target.lane, target.z - 4, 0, 2.0);
          this.placeAt("coin", target.lane, target.z - 12, 0, 0.9);
          this.placeAt("coin", target.lane, target.z + 6, 0, 1.1);
        } else {
          const heights = [0.85, 1.55, 2.0, 1.55, 0.85];
          const offsets = [-9.6, -4.8, 0, 4.8, 9.6];
          for (let i = 0; i < heights.length; i++) {
            this.placeAt("coin", target.lane, target.z + (offsets[i] as number), 0, heights[i] as number);
          }
        }
        used.add(target.lane);
      }
    }

    /* items on open lanes */
    const open = lanes.filter((l) => !used.has(l));
    let itemsPlaced = 0;
    for (const lane of open) {
      if (itemsPlaced >= (demo ? 2 : 3)) break;
      const roll = Math.random();
      if (roll < 0.36) {
        const z = zBase + 5 - Math.random() * 4;
        this.placeAt("coin", lane, z);
        this.placeAt("coin", lane, z - 3.2);
        this.placeAt("coin", lane, z - 6.4);
        itemsPlaced += 1;
      } else if (roll < 0.48) {
        this.placeAt("fuel", lane, zBase + 2);
        itemsPlaced += 1;
      } else if (roll < 0.6) {
        this.placeAt("box", lane, zBase + 2);
        itemsPlaced += 1;
      } else if (roll < 0.78) {
        this.placeAt("stripe", lane, zBase + 4);
        itemsPlaced += 1;
      } else if (roll < 0.86 && (demo || this.checkpoints >= 1)) {
        this.placeAt("oil", lane, zBase + 2);
        itemsPlaced += 1;
      }
    }
  }

  /* ------------------------- demo (menu) -------------------------- */

  private stepDemo(dt: number) {
    this.demoElapsed += dt;
    const themeIdx = Math.floor(this.demoElapsed / 13) % THEME_COUNT;
    if (themeIdx !== this.theme) {
      this.theme = themeIdx;
      this.themeFlip = 1;
      setMusicTheme(themeIdx);
    }
    this.speed += (34 - this.speed) * (1 - Math.exp(-1.5 * dt));
    this.distance += this.speed * dt;

    this.demoTimer -= dt;
    if (this.demoTimer <= 0) {
      const blocked = new Set<number>();
      for (const a of this.actors) {
        if (a.alive && isVehicleKind(a.kind) && a.z > -46 && a.z < 4) blocked.add(a.lane);
      }
      const choices = LANES.filter((l) => !blocked.has(l) && l !== this.laneTarget);
      if (choices.length > 0) {
        this.laneTarget = choices[Math.floor(Math.random() * choices.length)] as number;
        this.squash = 0.95;
        this.emitTireSmoke();
      }
      this.demoTimer = 0.95 + Math.random() * 1.0;
      if (this.grounded && Math.random() < 0.38) {
        this.vy = JUMP_V * 0.92;
        this.grounded = false;
        this.airTime = 0;
        this.squash = 0.86;
      }
    }

    const before = this.x;
    this.x += (this.laneTarget * LANE_W - this.x) * (1 - Math.exp(-9 * dt));
    const vx = (this.x - before) / dt;
    this.lane = clampValue(Math.round(this.x / LANE_W), -2, 2);
    this.roll += (clampValue(-vx * 0.028, -0.3, 0.3) - this.roll) * (1 - Math.exp(-10 * dt));
    this.steerYaw += (clampValue(-vx * 0.022, -0.26, 0.26) - this.steerYaw) * (1 - Math.exp(-12 * dt));

    this.vy -= GRAVITY * dt;
    this.y += this.vy * dt;
    if (this.y <= 0) {
      if (!this.grounded) this.emitDustBurst(6);
      this.y = 0;
      this.vy = 0;
      this.grounded = true;
      this.airTime = 0;
    }

    const total = this.speed * dt;
    const sub = Math.max(1, Math.ceil(total / 0.9));
    const stepDist = total / sub;
    for (let s = 0; s < sub; s++) {
      for (const a of this.actors) {
        if (!a.alive) continue;
        a.z += stepDist;
        if (a.z > 3.2) a.alive = false;
      }
      if (this.status === "menu" && this.demoElapsed > 0.1 && this.distance >= this.nextSpawn) {
        this.spawnGroup(true);
        this.nextSpawn = this.distance + 24 + Math.random() * 8;
      }
    }
    this.demoJumpLatch = !this.grounded;
    void this.demoJumpLatch;
  }

  /* ------------------------- particles ---------------------------- */

  private nextSpark(): Spark | null {
    for (let i = 0; i < this.sparks.length; i++) {
      const idx = (this.sparkCursor + i) % this.sparks.length;
      const s = this.sparks[idx];
      if (s && s.life <= 0) {
        this.sparkCursor = (idx + 1) % this.sparks.length;
        return s;
      }
    }
    const s = this.sparks[this.sparkCursor % this.sparks.length] ?? null;
    this.sparkCursor = (this.sparkCursor + 1) % this.sparks.length;
    return s;
  }

  private burst(
    x: number,
    y: number,
    z: number,
    count: number,
    opts: { color?: number; speed?: number; up?: number; life?: number; size?: number; smoke?: boolean } = {},
  ) {
    const speed = opts.speed ?? 8;
    const up = opts.up ?? 6;
    const life = opts.life ?? 0.45;
    for (let i = 0; i < count; i++) {
      const s = this.nextSpark();
      if (!s) continue;
      s.x = x + (Math.random() - 0.5) * 1.2;
      s.y = y + Math.random() * 0.5;
      s.z = z + (Math.random() - 0.5) * 1.5;
      s.vx = (Math.random() - 0.5) * speed;
      s.vy = up * (0.4 + Math.random() * 0.8);
      s.vz = (Math.random() - 0.5) * speed * 0.5;
      s.life = life * (0.6 + Math.random() * 0.6);
      s.maxLife = s.life;
      s.color = opts.color ?? 2;
      s.size = (opts.size ?? 0.3) * (0.7 + Math.random() * 0.6);
      s.smoke = opts.smoke ?? false;
    }
  }

  private confetti(x: number, y: number, z: number, count: number) {
    const colors = [5, 2, 3, 7, 6];
    for (let i = 0; i < count; i++) {
      const s = this.nextSpark();
      if (!s) continue;
      s.x = x + (Math.random() - 0.5) * 2;
      s.y = y + Math.random() * 0.6;
      s.z = z + (Math.random() - 0.5) * 2;
      s.vx = (Math.random() - 0.5) * 11;
      s.vy = 5 + Math.random() * 8;
      s.vz = (Math.random() - 0.5) * 6;
      s.life = 0.55 + Math.random() * 0.45;
      s.maxLife = s.life;
      s.color = colors[Math.floor(Math.random() * colors.length)] as number;
      s.size = 0.3 + Math.random() * 0.16;
      s.smoke = false;
    }
  }

  private flame(x: number, z: number) {
    const n = 8 + this.combo * 3;
    for (let i = 0; i < n; i++) {
      const s = this.nextSpark();
      if (!s) continue;
      s.x = x + (Math.random() - 0.5) * 1.6;
      s.y = 0.35 + Math.random() * 0.8;
      s.z = z + (Math.random() - 0.5) * 1.2;
      s.vx = (Math.random() - 0.5) * 7;
      s.vy = 3 + Math.random() * 8;
      s.vz = (Math.random() - 0.5) * 4;
      s.life = 0.28 + Math.random() * 0.3;
      s.maxLife = s.life;
      s.color = Math.random() < 0.35 ? 0 : 1;
      s.size = 0.26 + Math.random() * 0.18;
      s.smoke = false;
    }
  }

  private emitTireSmoke() {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const s = this.nextSpark();
        if (!s) continue;
        s.x = this.x + side * 0.72 + (Math.random() - 0.5) * 0.2;
        s.y = 0.14;
        s.z = 1.35 + Math.random() * 0.3;
        s.vx = side * (0.6 + Math.random() * 1.2);
        s.vy = 0.5 + Math.random() * 0.7;
        s.vz = 1.5 + Math.random() * 2;
        s.life = 0.45 + Math.random() * 0.25;
        s.maxLife = s.life;
        s.color = 4;
        s.size = 0.42 + Math.random() * 0.24;
        s.smoke = true;
      }
    }
  }

  private emitDustBurst(count: number) {
    for (let i = 0; i < count; i++) {
      const s = this.nextSpark();
      if (!s) continue;
      const side = i % 2 === 0 ? -1 : 1;
      s.x = this.x + side * (0.5 + Math.random() * 0.8);
      s.y = 0.12;
      s.z = (Math.random() - 0.5) * 1.8;
      s.vx = side * (1.5 + Math.random() * 2.5);
      s.vy = 0.8 + Math.random() * 1.4;
      s.vz = (Math.random() - 0.5) * 2;
      s.life = 0.4 + Math.random() * 0.25;
      s.maxLife = s.life;
      s.color = 4;
      s.size = 0.46 + Math.random() * 0.26;
      s.smoke = true;
    }
  }

  private stepSparks(dt: number) {
    const wind = this.status === "play" ? this.speed * 0.85 : this.status === "menu" ? this.speed * 0.85 : 0;
    for (const s of this.sparks) {
      if (s.life <= 0) continue;
      s.life -= dt;
      if (s.life <= 0) {
        s.y = -99;
        continue;
      }
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      s.z += s.vz * dt + wind * dt;
      if (s.smoke) {
        s.vy += 0.6 * dt;
        s.vx *= 1 - 1.5 * dt;
        s.size += dt * 1.6;
      } else {
        s.vy -= 16 * dt;
      }
    }
  }

  private stepFloaters(dt: number) {
    for (const f of this.floaters) f.life -= dt / 0.95;
    if (this.floaters.some((f) => f.life <= 0)) {
      this.floaters = this.floaters.filter((f) => f.life > 0);
    }
  }

  private floater(text: string, x: number, tone: Floater["tone"] = "score") {
    this.floaters.push({ id: this.floaterSeq++, text, life: 1, x, y: 0, tone });
    if (this.floaters.length > 8) this.floaters.shift();
  }

  private popCallout(text: string, kind: CalloutKind, life = 0.9) {
    this.callout = text;
    this.calloutKind = kind;
    this.calloutLife = life;
    this.calloutLifeMax = life;
    this.calloutSeq += 1;
    this.calloutDirty = true;
    this.pushHud(true);
  }

  /* ------------------------- HUD bridge --------------------------- */

  private pushHud(force: boolean, dt = 0) {
    this.hudT += dt;
    if (!force && !this.calloutDirty && this.hudT < 0.06) return;
    this.hudT = 0;
    this.calloutDirty = false;
    const garage = useGarage.getState();
    useHud.getState().set({
      phase: this.status,
      score: this.scoreValue(),
      best: garage.best,
      fuel: Math.max(0, this.fuel),
      combo: this.combo,
      comboName: this.combo > 0 ? (COMBO_NAMES[Math.min(7, this.combo)] ?? "전설차!") : "",
      callout: this.callout,
      calloutKind: this.calloutKind,
      calloutId: this.calloutSeq,
      km: this.kmValue(),
      gold: this.gold,
      wallet: this.wallet,
      turbo: this.turbo,
      maxTurbo: MAX_TURBO,
      speed: this.speed,
      slip: this.slip,
      boosting: this.boost > 0,
      fever: this.fever,
      theme: this.theme,
      checkpoints: this.checkpoints,
      passes: this.passes,
      smash: this.smash,
      result: this.result,
      floaters: this.floaters.map((f) => ({ ...f })),
    });
  }
}

export const sim = new Sim();

/* ------------------------------------------------------------------ */
/* Keyboard controls                                                   */
/* ------------------------------------------------------------------ */

export function installControls() {
  const down = (event: KeyboardEvent) => {
    const code = event.code;
    const isSteer = code === "ArrowLeft" || code === "ArrowRight" || code === "KeyA" || code === "KeyD";
    const isJump = code === "Space" || code === "ArrowUp" || code === "KeyW";
    const isTurbo = code === "ShiftLeft" || code === "ShiftRight" || code === "KeyB";
    if (code === "Space" || code.startsWith("Arrow")) event.preventDefault();
    sim.keys.add(code);
    if (event.repeat) return;
    if (isSteer) {
      sim.nudge(code === "ArrowLeft" || code === "KeyA" ? -1 : 1);
      sim.holdReset();
    } else if (isJump) {
      sim.pressJump();
    } else if (isTurbo) {
      sim.requestTurbo();
    }
  };
  const up = (event: KeyboardEvent) => {
    sim.keys.delete(event.code);
    if (event.code === "Space" || event.code === "ArrowUp" || event.code === "KeyW") sim.releaseJump();
  };
  const clear = () => {
    sim.keys.clear();
    sim.releaseJump();
  };
  window.addEventListener("keydown", down);
  window.addEventListener("keyup", up);
  window.addEventListener("blur", clear);
  document.addEventListener("visibilitychange", clear);

  window.__controlsTest = {
    getYaw: () => sim.steerYaw,
    getRoll: () => sim.roll,
    getX: () => sim.x,
    getLane: () => sim.lane,
    getLaneTarget: () => sim.laneTarget,
    getSpeed: () => sim.speed,
    getJumpY: () => sim.y,
    getCombo: () => sim.combo,
    getVoiceLog: () => getVoiceLog(),
    depleteFuel: () => sim.debugDepleteFuel(),
    checkpoint: () => sim.debugCheckpoint(),
    approachCheckpoint: () => sim.debugApproachCheckpoint(),
    getTheme: () => sim.theme,
    setKeys: (codes: string[]) => {
      sim.keys.clear();
      for (const code of codes) sim.keys.add(code);
    },
  };

  return () => {
    window.removeEventListener("keydown", down);
    window.removeEventListener("keyup", up);
    window.removeEventListener("blur", clear);
    document.removeEventListener("visibilitychange", clear);
    delete window.__controlsTest;
  };
}

declare global {
  interface Window {
    __controlsTest?: {
      getYaw: () => number;
      getRoll: () => number;
      getX: () => number;
      getLane: () => number;
      getLaneTarget: () => number;
      getSpeed: () => number;
      getJumpY: () => number;
      getCombo: () => number;
      getVoiceLog: () => string[];
      depleteFuel: () => void;
      checkpoint: () => void;
      approachCheckpoint: () => void;
      getTheme: () => number;
      setKeys: (codes: string[]) => void;
    };
  }
}
