import {
  playBoost,
  playCannon,
  playCheckpoint,
  playCoin,
  playCombo,
  playCrash,
  playExplosion,
  playFeverEnd,
  playFeverStart,
  playFuel,
  playGameOver,
  playJump,
  playLand,
  playLane,
  playNearMiss,
  playPass,
  playRamp,
  playScrape,
  playSlice,
  playSkid,
  playSmash,
  playSportTransform,
  playStart,
  playStripe,
  playStunt,
  playTankTransform,
  playTurbo,
  playTurboLaunch,
  playCrashKung,
  playVoice,
  playComboGrade,
  playMilestone,
  playComboBreak,
  setBgmIntensity,
  getSfxLog,
  getVoiceLog,
  getVoiceLogDetailed,
  getComboVoiceLog,
  getComboVoiceState,
  setEngine,
  setFever,
  setHeat,
  setMusicTheme,
  type VoiceKind,
} from "@/game/audio";
import { MAX_TURBO, useHud, type CalloutKind, type Floater } from "@/game/store";
import { useGarage, type RunResult } from "@/game/vehicles";
import { COMBO_TUNING, comboBracket, comboTimerFor, isMilestoneCombo, stageForCombo, difficultyById, type Difficulty } from "@/game/difficulty";
import { getSettings } from "@/game/settings";

/* ------------------------------------------------------------------ */
/* Road geometry (shared with the 3D renderer)                         */
/* ------------------------------------------------------------------ */

export const LANE_W = 2.45;
export const LANES = [-2, -1, 0, 1, 2] as const;
export const ROAD_HALF = LANE_W * 2.5 + 1.25;
export const KM = 320;
export const THEME_COUNT = 3;
export const CHECKPOINT_GAP = 420;
export const TANK_TIME = 5.0;
export const CANNON_COOLDOWN = 0.35;
export const SPORT_TIME = 3.5;
export type StuntKind = "barrel" | "flat" | "cork" | "backflip";
export const STUNT_NAMES: Record<StuntKind, string> = {
  barrel: "BARREL ROLL!",
  flat: "FLAT SPIN 360!",
  cork: "CORKSCREW!",
  backflip: "BACKFLIP!",
};

/** v8: 즉각 피드백(히트 플래시·햅틱) 종류 */
export type ImpactKind = "none" | "turbo" | "crash" | "smash" | "coin" | "pass";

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
  | "ring"
  | "tank"
  | "sportItem"
  | "ramp"
  | "rampRoll";

export function isVehicleKind(kind: ActorKind) {
  return kind === "car" || kind === "truck" || kind === "sport" || kind === "police" || kind === "ambulance";
}

export type Actor = {
  alive: boolean;
  kind: ActorKind;
  lane: number;
  /** Lateral magnet offset (fever coin magnet / explosions / launched cars). */
  mag: number;
  z: number;
  y: number;
  color: number;
  scored: boolean;
  fly: number;
  flyVy: number;
  /** Lateral launch speed while flying (m/s). */
  flyVx: number;
  /** Forward launch speed while flying (m/s, relative to the player). */
  flyVz: number;
  flySpin: number;
  /** Ground bounces used while flying (tank/cannon launches skip across the road). */
  flyBounces: number;
  /** True when this launch can knock neighbouring traffic into a domino chain. */
  flyChain: boolean;
  /** Closest lateral gap seen while alongside the player (for near-miss judging). */
  minGap: number;
  seed: number;
};

export type FxKind =
  | "graze"
  | "combo"
  | "smash"
  | "crash"
  | "turbo"
  | "land"
  | "fever"
  | "checkpoint"
  | "cannon"
  | "explode"
  | "tank"
  | "stunt"
  | "sport"
  | "milestone"
  | "break";

export type FxEvent = {
  id: number;
  kind: FxKind;
  power: number;
  color: number;
  /** lateral offset of the source relative to the player, in lanes (-2..2). */
  x: number;
};

export type Shell = { x: number; y: number; z: number; vz: number; life: number };

export type SkidMark = {
  /** Absolute road distance (m) of the mark centre — anchored to the road. */
  s: number;
  xOff: number;
  yaw: number;
  len: number;
  width: number;
  life: number;
  maxLife: number;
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

/* v4: 7 combo grades — 차차차! → 기똥차! → 기가차! → 슈퍼차! → 메가차! → 울트라차! → 하이퍼차! */
export const COMBO_NAMES = ["", "차차차!", "기똥차!", "기가차!", "슈퍼차!", "메가차!", "울트라차!", "하이퍼차!"] as const;

/** v5: endless grades — 8~9 오메가차!, 10~14 인피니티차!, 15+ 갓차! */
export function comboNameFor(combo: number): string {
  if (combo <= 0) return "";
  if (combo <= 7) return COMBO_NAMES[combo] ?? "하이퍼차!";
  if (combo <= 9) return "오메가차!";
  if (combo <= 14) return "인피니티차!";
  return "갓차!";
}

/** Voice/log grade for a beyond-max milestone combo. */
export function beyondVoiceGrade(combo: number): number {
  if (combo <= 9) return 8;
  if (combo === 12) return 12;
  if (combo <= 14) return 10;
  if (combo === 15) return 15;
  return combo; // 20, 25, 30… → beyondGradeSpec caps rate at 1.35
}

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
  /** Duration of the current combo window (seconds) — set by difficulty on each combo. */
  comboTimerMax = 2.3;
  comboPulse = 0;
  /** Combo stage 0..7 (drives the world / HUD transformation). */
  stage = 0;
  /** Smoothed 0..1 darkening of the surroundings (combo 3→6). */
  darkMix = 0;
  /** Smoothed 0..1 "zero zone" (combo 5→6): world fades, road & cars glow. */
  zeroMix = 0;
  /** v5 beyond-max tiers: 0..1 smoothed after ×8 (omega), ×10 (infinity), ×15 (god). */
  omegaMix = 0;
  infinityMix = 0;
  godMix = 0;
  /** 1 → 0 pulse on every beyond-max milestone (×8, ×10, ×12, ×15, ×20…). */
  milestonePulse = 0;
  milestoneSeq = 0;
  /** True when the final fuel drain came from a crash impact (simulation metric). */
  deathByCrash = false;
  /** Highest combo grade shout already played in this run (resets when combo breaks). */
  private announcedGrade = 0;
  /** Difficulty score multiplier for the current run. */
  runMult = 1;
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

  /* fever */
  feverGauge = 0;
  feverT = 0;
  feverMax = 6;
  feverMix = 0;
  feverArm = 4;
  comboIdle = 0;

  /* tank transformation */
  tank = 0;
  tankMax = TANK_TIME;
  tankRecoil = 0;
  cannonCool = 0;
  cannonFlash = 0;
  nextTankAt = 150;
  /** v5 hard balance: seconds left before another tank pickup may spawn (set to 45s on tank end). */
  tankCooldown = 0;
  sportCooldown = 0;
  tankUses = 0;
  sportUses = 0;
  fuelCans = 0;
  /** v5 telemetry: total fuel burned / restored this run. */
  fuelBurned = 0;
  fuelGained = 0;
  shells: Shell[] = [];

  /* sports-car transformation */
  sport = 0;
  sportMax = SPORT_TIME;
  nextSportAt = 95;

  /* jump ramps & aerial stunts */
  nextRampAt = 100;
  stunt: StuntKind | null = null;
  stuntT = 0;
  stuntDur = 1;
  stuntGain = 0;

  /* impact */
  stun = 0;
  /** Post-crash body shake timer (0.5s) — visual jitter only, never a roll. */
  crashShake = 0;
  /** Crash pitch nod (1 → 0), a small bonnet dip instead of a barrel roll. */
  nod = 0;
  camPunch = 0;
  /** v8: 터보 순간 카메라 FOV 를 넓히는 킥(1→0) */
  dashKick = 0;
  /** v8: 즉각 피드백(히트 플래시·진동) 이벤트 시퀀스 */
  impactSeq = 0;
  impactKind: ImpactKind = "none";
  wasStunned = false;

  /* visual skid marks on the asphalt */
  skidMarks: SkidMark[] = [];
  private skidT = 0;
  private skidEmit = 0;
  /** v6: seconds since the last lane change (drives the early-combo 칼추월 bonus). */
  laneChangeT = 99;
  /** v6: fuel warning stages already announced this run (1 = 25%, 2 = 10%). */
  fuelWarnStage = 0;
  private fuelCanLock = 0;
  /** brief steering wobble after a side scrape (radians, decays) */
  yawKick = 0;
  rollKick = 0;

  /* input feel */
  jumpBuffer = 0;
  coyote = 0;
  bufferDir = 0;
  bufferT = 0;
  bestBeaten = false;
  /** Number of HUD store pushes so far (used by automated throttling checks). */
  hudPushes = 0;
  /** Debug-only showcase camera azimuth (radians, 0 = directly behind). */
  showcaseAz: number | null = null;

  /* VFX event queue (read by the DOM ink overlay) */
  fx: FxEvent[] = [];
  fxSeq = 0;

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
  actors: Actor[] = Array.from({ length: 80 }, (_, i) => ({
    alive: false,
    kind: "car" as ActorKind,
    lane: 0,
    mag: 0,
    z: 40,
    y: 0,
    color: 0,
    scored: false,
    fly: 0,
    flyVy: 0,
    flyVx: 0,
    flyVz: 0,
    flySpin: 0,
    flyBounces: 0,
    flyChain: false,
    minGap: 999,
    seed: i * 7.13,
  }));

  sparks: Spark[] = Array.from({ length: 240 }, () => ({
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
    return Math.floor((Math.floor(this.distance * 18) + this.points) * this.runMult);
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
    this.feverGauge = 0;
    this.feverT = 0;
    this.feverMix = 0;
    this.feverArm = 4;
    this.comboIdle = 0;
    this.comboTimerMax = this.diff().comboTime;
    this.stage = 0;
    this.darkMix = 0;
    this.zeroMix = 0;
    this.omegaMix = 0;
    this.infinityMix = 0;
    this.godMix = 0;
    this.milestonePulse = 0;
    this.milestoneSeq = 0;
    this.deathByCrash = false;
    this.feverArm = COMBO_TUNING.feverArm;
    this.announcedGrade = 0;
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
    this.stun = 0;
    this.crashShake = 0;
    this.nod = 0;
    this.wasStunned = false;
    this.yawKick = 0;
    this.rollKick = 0;
    this.laneChangeT = 99;
    this.fuelWarnStage = 0;
    this.fuelCanLock = 0;
    this.skidT = 0;
    this.skidEmit = 0;
    this.skidMarks = [];
    this.jumpBuffer = 0;
    this.coyote = 0;
    this.bufferDir = 0;
    this.bufferT = 0;
    this.camPunch = 0;
    this.dashKick = 0;
    this.impactSeq = 0;
    this.impactKind = "none";
    this.showcaseAz = null;
    this.tank = 0;
    this.tankMax = COMBO_TUNING.tankTime;
    this.tankRecoil = 0;
    this.cannonCool = 0;
    this.cannonFlash = 0;
    this.tankCooldown = 0;
    this.tankUses = 0;
    this.fuelCans = 0;
    this.fuelBurned = 0;
    this.fuelGained = 0;
    this.sport = 0;
    this.sportMax = COMBO_TUNING.sportTime;
    this.sportCooldown = 0;
    this.sportUses = 0;
    this.stunt = null;
    this.stuntT = 0;
    this.stuntDur = 1;
    this.stuntGain = 0;
    this.shells = [];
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
    this.stage = 0;
    this.darkMix = 0;
    this.zeroMix = 0;
    this.announcedGrade = 0;
    this.turbo = 2;
    this.theme = 0;
    this.themeFlip = 0;
    this.checkpoints = 0;
    this.nextCp = CHECKPOINT_GAP;
    this.nextSpawn = 40;
    this.nextTankAt = 190;
    this.nextSportAt = 130;
    this.nextRampAt = 150;
    this.feverMix = 0;
    this.feverGauge = 0;
    this.comboIdle = 0;
    this.shells = [];
    this.fx = [];
    this.result = null;
    this.wallet = useGarage.getState().wallet;
    this.demoElapsed = 0;
    this.demoTimer = 0.6;
    this.demoJumpLatch = false;
    this.calloutSeq += 1;
    this.calloutDirty = true;
    this.seedDemo();
    setHeat(0);
    setFever(false);
    setMusicTheme(0);
    this.pushHud(true);
  }

  /** Current difficulty preset (from saved settings). */
  diff(): Difficulty {
    return difficultyById(getSettings().difficulty);
  }

  start() {
    /* the hero car is always dad's GV80 — event items transform it instead */
    if (useGarage.getState().vehicleId !== "gv80") useGarage.getState().setVehicle("gv80");
    const garage = useGarage.getState();
    const d = this.diff();
    this.runMult = d.scoreMult;
    this.comboTimerMax = d.comboTime;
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
    this.nextSpawn = 42;
    /* 0~30s rhythm: first ramp & first transform arrive early, then steady traffic */
    this.nextTankAt = (150 + Math.random() * 50) * d.powerupGap * COMBO_TUNING.tankGapMult;
    this.nextSportAt = (135 + Math.random() * 35) * d.powerupGap * COMBO_TUNING.sportGapMult;
    this.nextRampAt = (92 + Math.random() * 22) * d.powerupGap;
    this.shells = [];
    this.fx = [];
    this.result = null;
    this.bestBeaten = false;
    this.wasSlip = false;
    this.slipCalloutLock = 0;
    this.calloutSeq += 1;
    this.calloutDirty = true;
    this.seedRoad();
    setHeat(0);
    setFever(false);
    setMusicTheme(0);
    playStart();
    this.pushHud(true);
  }

  /* ------------------------- input -------------------------------- */

  /** Apply a lane-change step if the car is free to steer. */
  private applyLane(dir: number) {
    const next = clampValue(this.laneTarget + dir, -2, 2);
    if (next === this.laneTarget) return false;
    this.laneTarget = next;
    this.laneChangeT = 0;
    this.squash = 0.94;
    if (this.grounded) {
      playLane();
      this.emitTireSmoke();
    }
    return true;
  }

  nudge(dir: number) {
    if (this.status !== "play") return;
    if (this.driftT > 0) {
      /* pre-input buffer: remember the steer and apply it as soon as the slide ends */
      this.bufferDir = dir;
      this.bufferT = 0.35;
      return;
    }
    this.applyLane(dir);
  }

  pressJump() {
    if (this.status !== "play") return;
    if (this.tank > 0) {
      this.fireCannon();
      return;
    }
    this.jumpHeld = true;
    /* jump input buffer + coyote time: pressing just before landing / just after
       leaving the ground still produces a jump on the first valid frame */
    if (this.grounded && this.y <= 0.06) {
      this.doJump();
    } else if (this.coyote > 0 && !this.stunt) {
      this.doJump();
    } else {
      this.jumpBuffer = 0.14;
    }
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
    this.jumpBuffer = 0;
    this.coyote = 0;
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
    this.camPunch = Math.max(0, this.camPunch - dt * 4.5);
    this.dashKick = Math.max(0, this.dashKick - dt * 3.2);
    this.crashShake = Math.max(0, this.crashShake - dt);
    this.nod += (0 - this.nod) * (1 - Math.exp(-9 * dt));
    this.tankRecoil = Math.max(0, this.tankRecoil - dt * 5.5);
    this.cannonFlash = Math.max(0, this.cannonFlash - dt * 7);
    this.feverMix += ((this.fever ? 1 : 0) - this.feverMix) * (1 - Math.exp(-6 * dt));
    if (this.status === "play") {
      /* stage smoothing: surroundings darken from combo 3 and enter the zero zone at 5→6; v5 tiers beyond ×7 */
      /* v6: keep the bright cartoon world through ×5 (early/mid combos stay vivid); the dark zero-zone
         eases in from ×6 and closes fully when the omega tier begins at ×8 */
      const darkTarget = clampValue((this.combo - 4) / 6, 0, 1);
      const zeroTarget = clampValue((this.combo - 5) / 3, 0, 1);
      const kMix = 1 - Math.exp(-2.4 * dt);
      this.darkMix += (darkTarget - this.darkMix) * kMix;
      this.zeroMix += (zeroTarget - this.zeroMix) * kMix;
      const kTier = 1 - Math.exp(-2.8 * dt);
      this.omegaMix += ((this.combo >= 8 ? 1 : 0) - this.omegaMix) * kTier;
      this.infinityMix += ((this.combo >= 10 ? 1 : 0) - this.infinityMix) * kTier;
      this.godMix += ((this.combo >= 15 ? 1 : 0) - this.godMix) * kTier;
      this.milestonePulse = Math.max(0, this.milestonePulse - dt * 1.5);
      this.stage = stageForCombo(this.combo);
    } else {
      this.darkMix += (0 - this.darkMix) * (1 - Math.exp(-3 * dt));
      this.zeroMix += (0 - this.zeroMix) * (1 - Math.exp(-3 * dt));
      this.omegaMix += (0 - this.omegaMix) * (1 - Math.exp(-3 * dt));
      this.infinityMix += (0 - this.infinityMix) * (1 - Math.exp(-3 * dt));
      this.godMix += (0 - this.godMix) * (1 - Math.exp(-3 * dt));
      this.stage = 0;
    }
    this.squash += (1 - this.squash) * (1 - Math.exp(-10 * dt));
    this.wreck = Math.max(0, this.wreck - dt);
    this.yawKick += (0 - this.yawKick) * (1 - Math.exp(-8 * dt));
    this.rollKick += (0 - this.rollKick) * (1 - Math.exp(-7 * dt));
    this.stepSkidMarks(dt);
    this.stepFloaters(dt);
    this.stepSparks(dt);
    this.stepShells(dt);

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

  private stepShells(dt: number) {
    if (this.shells.length === 0) return;
    for (const sh of this.shells) {
      sh.z += sh.vz * dt;
      sh.life -= dt;
    }
    this.shells = this.shells.filter((sh) => sh.life > 0 && sh.z > -90);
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
    if (this.cannonCool > 0) this.cannonCool -= dt;
    if (this.stun > 0) this.stun -= dt;
    if (this.tankCooldown > 0) this.tankCooldown = Math.max(0, this.tankCooldown - dt);
    if (this.sportCooldown > 0) this.sportCooldown = Math.max(0, this.sportCooldown - dt);
    this.comboIdle += dt;
    this.laneChangeT += dt;
    if (this.fuelCanLock > 0) this.fuelCanLock -= dt;
    /* v6 fuel tension: announce the 25% and 10% thresholds, and call out an approaching fuel can */
    if (this.fuel <= 25 && this.fuelWarnStage < 1) {
      this.fuelWarnStage = 1;
      this.popCallout("연료 25%! 연료캔을 노려!", "info", 1.15);
      this.floater("연료 부족!", 0, "fuel");
      this.shake = Math.max(this.shake, 0.25);
      playFuel();
    } else if (this.fuel <= 10 && this.fuelWarnStage < 2) {
      this.fuelWarnStage = 2;
      this.popCallout("연료 바닥!", "info", 1.15);
      this.floater("연료 위험!", 0, "fuel");
      this.shake = Math.max(this.shake, 0.35);
      this.flash = Math.max(this.flash, 0.2);
      playFuel();
    }
    if (this.fuel < 60 && this.fuelCanLock <= 0) {
      for (const a of this.actors) {
        if (!a.alive || a.kind !== "fuel") continue;
        if (a.z < -36 || a.z > -8) continue;
        this.floater("연료캔!", (a.lane / 2) * 0.5, "fuel");
        this.fuelCanLock = 2.2;
        break;
      }
    }

    /* lane-change pre-input buffer (applied the moment steering is free) */
    if (this.bufferT > 0) {
      this.bufferT -= dt;
      if (this.bufferT <= 0) {
        this.bufferDir = 0;
      } else if (this.driftT <= 0) {
        const dir = this.bufferDir;
        this.bufferDir = 0;
        this.bufferT = 0;
        this.applyLane(dir);
      }
    }

    /* skid-mark trail emission while sliding / scraping / braking hard */
    if (this.skidT > 0) {
      this.skidT -= dt;
      this.skidEmit -= dt;
      if (this.skidEmit <= 0) {
        this.skidEmit = 0.045;
        this.pushSkidPair();
      }
    } else {
      this.skidEmit = 0;
    }

    /* jump coyote time + buffered landing jump */
    if (this.grounded) this.coyote = 0.1;
    else this.coyote = Math.max(0, this.coyote - dt);
    if (this.jumpBuffer > 0) {
      this.jumpBuffer -= dt;
      if (this.grounded && this.y <= 0.06 && !this.tank) this.doJump();
    }

    /* new best score callout during the run (once per run) */
    if (!this.bestBeaten) {
      const best = useGarage.getState().best;
      if (best > 0 && this.scoreValue() > best) {
        this.bestBeaten = true;
        this.floater("최고기록 경신!", 0, "gold");
        this.flash = Math.max(this.flash, 0.35);
        playVoice("cp");
      }
    }

    /* fever timer */
    if (this.fever) {
      this.feverT -= dt;
      this.feverGauge = Math.max(0, Math.min(100, (this.feverT / Math.max(0.01, this.feverMax)) * 100));
      if (this.feverT <= 0) this.endFever();
    } else if (this.comboIdle > 3.2) {
      this.feverGauge = Math.max(0, this.feverGauge - dt * 11);
    }

    /* v4 combo window: a combo only survives while near-misses keep landing inside
       the difficulty's comboTimer — let it run out and the streak breaks */
    if (this.combo > 0) {
      this.comboLeft -= dt;
      if (this.comboLeft <= 0) this.breakCombo();
    }

    /* tank transformation timer */
    if (this.tank > 0) {
      this.tank -= dt;
      if (this.tank <= 2 && this.tank + dt > 2) {
        this.popCallout("탱크 해제 임박!", "info", 0.8);
      }
      if (this.tank <= 0) {
        this.tank = 0;
        this.tankRecoil = 0;
        /* v5 hard balance: ≥45s hard cooldown after the tank ends */
        this.tankCooldown = COMBO_TUNING.tankCooldownSec;
        this.shake = Math.max(this.shake, 0.35);
        this.flash = Math.max(this.flash, 0.4);
        this.popCallout("원래 차로 복귀!", "info", 0.9);
        this.fxPush("tank", 0.7, 9, 0);
        this.burst(this.x, 0.9, 0, 18, { color: 8, speed: 8, up: 6, life: 0.5, size: 0.36 });
        playLane();
      }
    }

    /* sports-car transformation timer */
    if (this.sport > 0) {
      this.sport -= dt;
      if (this.sport <= 0) {
        this.sport = 0;
        this.sportCooldown = COMBO_TUNING.sportCooldownSec;
        this.shake = Math.max(this.shake, 0.3);
        this.flash = Math.max(this.flash, 0.35);
        this.popCallout("원래 차로 복귀!", "info", 0.85);
        this.fxPush("sport", 0.6, 11, 0);
        this.burst(this.x, 0.8, 0, 16, { color: 11, speed: 9, up: 6, life: 0.5, size: 0.36 });
        playLane();
      }
    }

    /* aerial stunt progress + ink/flame ribbon sparks */
    if (this.stunt) {
      this.stuntT = Math.min(1, this.stuntT + dt / Math.max(0.2, this.stuntDur));
      const col = this.stunt === "barrel" || this.stunt === "cork" ? 11 : 3;
      this.burst(this.x, this.y + 0.5, 0.4, 2, { color: col, speed: 5, up: 2, life: 0.32, size: 0.34 });
      this.burst(this.x, this.y + 0.5, 0.4, 1, { color: 8, speed: 5, up: 2, life: 0.32, size: 0.36 });
    }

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
      /* lane change speed scales with difficulty */
      const snap = this.stun > 0 ? 9 : this.diff().laneSnap;
      this.x += (this.laneTarget * LANE_W - this.x) * (1 - Math.exp(-snap * dt));
      vx = (this.x - before) / dt;
    }
    this.lane = clampValue(Math.round(this.x / LANE_W), -2, 2);
    /* while stunned the body just shudders — no steer-induced roll */
    const rollTarget =
      this.stun > 0 || this.crashShake > 0 ? 0 : clampValue(-vx * 0.03 + this.rollKick, -0.34, 0.34);
    this.roll += (rollTarget - this.roll) * (1 - Math.exp(-(this.stun > 0 ? 22 : 11) * dt));
    const yawTarget = clampValue(-vx * 0.024 + this.yawKick, -0.42, 0.42);
    this.steerYaw += (yawTarget - this.steerYaw) * (1 - Math.exp(-16 * dt));

    /* jump physics */
    if (!this.jumpHeld && this.vy > 4 && !this.stunt) this.vy -= 30 * dt;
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
        if (this.jumpBuffer > 0 && !this.stunt && this.stun <= 0) this.doJump();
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
    if (this.fever) target *= 1.14;
    if (this.tank > 0) target = Math.max(target, cruise * 1.22);
    if (this.sport > 0) target = Math.max(target, Math.min(86, cruise * 1.55));
    if (this.boost > 0) target = Math.max(target * 1.2, Math.min(72, cruise * 1.36));
    let accel = this.boost > 0 ? 4.4 : 2.9;
    if (this.sport > 0) accel = Math.max(accel, 6.2);
    if (this.stun > 0) {
      /* crash recovery: brief stagger (0.5s) then re-accelerate */
      target *= 0.32;
      accel = 1.15;
    } else if (this.crashShake > 0) {
      accel = 1.8;
    } else if (this.stun <= 0 && this.wasStunned) {
      accel = 3.4;
    }
    this.wasStunned = this.stun > 0;
    this.speed += (target - this.speed) * (1 - Math.exp(-accel * dt));
    if (this.boost > 0) {
      this.boost -= dt;
      if (this.boost <= 0) this.boost = 0;
    }
    if (this.rush > 0) this.rush = Math.max(0, this.rush - dt);
    setEngine(this.speed, true, this.boost > 0 || this.rush > 0 || this.slip || this.tank > 0 || this.sport > 0);

    /* fuel — v5: burn rises with speed; checkpoint/can refuels are small so fuel stays a real constraint */
    const burn = this.boost > 0 ? 1.55 : this.fever || this.tank > 0 || this.sport > 0 ? 0.62 : this.slip ? 0.78 : 1;
    const fuelBurnAmt = dt * (COMBO_TUNING.burnBase + this.speed * COMBO_TUNING.burnSpeed) * burn * this.diff().fuelBurn;
    this.fuelBurned += Math.min(this.fuel, fuelBurnAmt);
    this.fuel -= fuelBurnAmt;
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
      const d = this.diff();
      if (this.distance >= this.nextCp) this.checkpoint();
      if (this.distance >= this.nextTankAt) {
        if (this.tankCooldown <= 0 && this.tank <= 0 && this.sport <= 0) {
          this.spawnTankPickup();
          this.nextTankAt = this.distance + (260 + Math.random() * 120) * d.powerupGap * COMBO_TUNING.tankGapMult;
        } else {
          /* still on hard cooldown — retry shortly */
          this.nextTankAt = this.distance + 60;
        }
      }
      if (this.distance >= this.nextSportAt) {
        if (this.sportCooldown <= 0 && this.tank <= 0 && this.sport <= 0) {
          this.spawnSportPickup();
          this.nextSportAt = this.distance + (300 + Math.random() * 120) * d.powerupGap * COMBO_TUNING.sportGapMult;
        } else {
          this.nextSportAt = this.distance + 60;
        }
      }
      if (this.distance >= this.nextRampAt) {
        this.spawnRamp();
        this.nextRampAt = this.distance + (150 + Math.random() * 70) * d.powerupGap;
      }
      if (this.distance >= this.nextSpawn) {
        this.spawnGroup(false);
        const base = (this.distance < 260 ? 21 : 29) * d.spawnBase;
        const spacing = Math.max(11, base - this.speed * 0.2);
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
    this.speed = Math.max(this.speed, 44);
    this.shake = Math.max(this.shake, 0.45);
    this.flash = Math.max(this.flash, 0.35);
    this.squash = 1.08;
    this.camPunch = Math.max(this.camPunch, 0.5);
    this.dashKick = Math.max(this.dashKick, 1);
    this.impact("turbo");
    this.floater("터보!", 0, "turbo");
    this.burst(this.x - 0.7, 0.5, 1.9, 5, { color: 1, speed: 7, up: 5, life: 0.35, size: 0.3 });
    this.burst(this.x + 0.7, 0.5, 1.9, 5, { color: 1, speed: 7, up: 5, life: 0.35, size: 0.3 });
    this.burst(this.x, 0.6, 1.6, 4, { color: 8, speed: 6, up: 5, life: 0.35, size: 0.26 });
    this.fxPush("turbo", 0.45, 1, 0);
    if (this.combo >= 4 && !this.fever && (!COMBO_TUNING.feverOnePerStreak || this.combo >= this.feverArm)) {
      this.startFever(4.5);
    } else {
      this.popCallout("터보!", "turbo", 1.05);
    }
    playTurbo();
    playTurboLaunch();
  }

  private startFever(dur = 6) {
    if (this.status !== "play") return;
    /* v5: fever duration is hard-capped and never extends past the cap (no infinite fever) */
    const cap = Math.min(COMBO_TUNING.feverMaxDur, Math.max(1, dur));
    if (!this.fever) {
      this.feverMax = cap;
      this.popCallout("피버 타임!", "fever", 1.5);
      this.flash = Math.max(this.flash, 0.65);
      this.shake = Math.max(this.shake, 0.5);
      this.camPunch = 1;
      this.fxPush("fever", 0.62, 10, 0);
      this.confetti(this.x, 1.2, -1, 7);
      this.burst(this.x, 1.0, 0, 12, { color: 1, speed: 11, up: 9, life: 0.6, size: 0.36 });
      this.burst(this.x, 1.0, 0, 7, { color: 8, speed: 10, up: 8, life: 0.6, size: 0.34 });
      this.burst(this.x, 1.0, 0, 5, { color: 10, speed: 10, up: 8, life: 0.6, size: 0.3 });
      playFeverStart();
      playVoice("turbo");
    }
    this.fever = true;
    this.feverT = Math.min(cap, Math.max(this.feverT, cap));
    this.feverGauge = 100;
    setFever(true);
    this.pushHud(true);
  }

  private endFever() {
    this.fever = false;
    this.feverT = 0;
    this.feverGauge = 0;
    /* v5: one fever per combo streak — feverArm is exhausted until the streak breaks or crashes */
    this.feverArm = COMBO_TUNING.feverOnePerStreak ? 1e9 : this.combo + 2;
    this.feverMix = 0;
    setFever(false);
    playFeverEnd();
    this.fxPush("tank", 0.5, 10, 0);
    this.pushHud(true);
  }

  private activateTank() {
    this.tank = COMBO_TUNING.tankTime;
    this.tankMax = COMBO_TUNING.tankTime;
    this.tankUses += 1;
    this.tankRecoil = 0;
    this.cannonCool = 0;
    this.sport = 0;
    this.flash = Math.max(this.flash, 0.7);
    this.shake = Math.max(this.shake, 0.65);
    this.camPunch = 1;
    this.popCallout("탱크 변신!", "tank", 1.5);
    this.fxPush("tank", 0.62, 8, 0);
    this.confetti(this.x, 1.2, -0.5, 7);
    this.burst(this.x, 1.0, -0.4, 12, { color: 8, speed: 11, up: 8, life: 0.6, size: 0.38 });
    this.burst(this.x, 1.0, -0.4, 9, { color: 1, speed: 11, up: 9, life: 0.55, size: 0.34 });
    this.emitDustBurst(7);
    playTankTransform();
    playVoice("turbo");
    this.pushHud(true);
  }

  /** Tank cannon: recoil, muzzle flash, ink smoke and a shell that blasts the road ahead. */
  fireCannon() {
    if (this.status !== "play" || this.tank <= 0 || this.cannonCool > 0) return;
    this.cannonCool = CANNON_COOLDOWN;
    this.tankRecoil = 1;
    this.cannonFlash = 1;
    this.squash = 0.9;
    this.shake = Math.max(this.shake, 0.45);
    this.shells.push({ x: this.x, y: 1.9, z: -3.0, vz: -150, life: 0.42 });
    if (this.shells.length > 5) this.shells.shift();
    this.burst(this.x, 1.9, -3.2, 9, { color: 8, speed: 8, up: 5, life: 0.45, size: 0.36 });
    this.burst(this.x, 1.9, -3.2, 8, { color: 1, speed: 9, up: 6, life: 0.38, size: 0.34 });
    this.burst(this.x, 1.9, -3.2, 5, { color: 0, speed: 11, up: 7, life: 0.28, size: 0.28 });
    this.fxPush("cannon", 0.5, 1, 0);
    playCannon();

    /* blast every solid ahead within the cannon cone */
    let hitAny = 0;
    for (const a of this.actors) {
      if (!a.alive || a.fly > 0 || a.scored) continue;
      if (!(isVehicleKind(a.kind) || a.kind === "barrier")) continue;
      const az = a.z;
      const axx = a.lane * LANE_W + a.mag;
      if (az > -1.3 || az < -72) continue;
      if (Math.abs(axx - this.x) > 5.6 + Math.abs(az) * 0.02) continue;
      this.explodeActor(a, az);
      hitAny += 1;
      if (hitAny >= 4) break;
    }
    this.pushHud(true);
  }

  /** Launch a vehicle for a tank / cannon hit: exaggerated four-way cartwheel + bounce + domino chain. */
  private launchBig(a: Actor, radial: number) {
    const ax = a.lane * LANE_W + a.mag;
    const side = ax - this.x >= 0 ? 1 : -1;
    a.scored = true;
    a.fly = 1.9 + Math.random() * 0.8;
    a.flyBounces = 0;
    a.flyChain = true;
    a.flyVy = 15 + Math.random() * 9;
    /* mostly thrown far ahead, sometimes popped backwards toward the camera */
    a.flyVz = Math.random() < 0.18 ? -(8 + Math.random() * 9) : 24 + Math.random() * 16;
    /* radial sideways kick: halves go left/right, with extra jitter so they fan out */
    const dir = radial !== 0 ? Math.sign(radial) : side;
    a.flyVx = dir * (9 + Math.random() * 10) + (ax - this.x) * 0.9 + (Math.random() - 0.5) * 5;
    a.flySpin = (Math.random() < 0.5 ? -1 : 1) * (14 + Math.random() * 10);
  }

  private explodeActor(a: Actor, _z: number) {
    const ax = a.lane * LANE_W + a.mag;
    const side = Math.random() < 0.5 ? -1 : 1;
    this.launchBig(a, side);
    this.smash += 1;
    this.passes += 1;
    this.points += 700;
    this.floater("+700", (a.lane / 2) * 0.55, "score");
    /* orange / white impact bloom */
    this.burst(ax, 0.9, a.z, 14, { color: 1, speed: 15, up: 12, life: 0.6, size: 0.42 });
    this.burst(ax, 0.9, a.z, 10, { color: 0, speed: 14, up: 11, life: 0.5, size: 0.4 });
    this.burst(ax, 0.9, a.z, 8, { color: 8, speed: 11, up: 9, life: 0.55, size: 0.36 });
    this.burst(ax, 0.9, a.z, 6, { color: 9, speed: 15, up: 11, life: 0.5, size: 0.32 });
    this.burst(ax, 0.9, a.z, 4, { color: 2, speed: 10, up: 8, life: 0.45, size: 0.28 });
    this.confetti(ax, 1.1, a.z, 4);
    this.fxPush("explode", 0.55, 1, a.lane - this.lane);
    this.shake = Math.max(this.shake, 0.62);
    this.camPunch = Math.min(1.2, this.camPunch + 0.5);
    this.flare = Math.min(1, this.flare + 0.4);
    playExplosion();
    this.addCombo(a, 1, true, undefined, "cannon");
  }

  /** Domino chain: a flying vehicle bowls into a nearby traffic car and launches it too. */
  private dominoCheck(a: Actor) {
    if (!a.flyChain) return;
    const ax = a.lane * LANE_W + a.mag;
    for (const b of this.actors) {
      if (b === a || !b.alive || b.scored || b.fly > 0) continue;
      if (!(isVehicleKind(b.kind) || b.kind === "barrier")) continue;
      if (b.z > 3 || b.z < -150) continue;
      const bx = b.lane * LANE_W + b.mag;
      if (Math.abs(bx - ax) > 1.8) continue;
      if (Math.abs(b.z - a.z) > 2.5) continue;
      this.dominoSmash(b, ax);
    }
  }

  private dominoSmash(b: Actor, srcX: number) {
    const bx = b.lane * LANE_W + b.mag;
    const side = bx - srcX >= 0 ? 1 : -1;
    b.scored = true;
    b.fly = 1.5 + Math.random() * 0.8;
    b.flyBounces = 0;
    b.flyChain = true;
    b.flyVy = 11 + Math.random() * 8;
    b.flyVz = Math.random() < 0.16 ? -(5 + Math.random() * 7) : 18 + Math.random() * 16;
    b.flyVx = side * (8 + Math.random() * 8) + (Math.random() - 0.5) * 4;
    b.flySpin = (Math.random() < 0.5 ? -1 : 1) * (12 + Math.random() * 10);
    this.smash += 1;
    this.passes += 1;
    this.points += 400;
    this.floater("도미노! +400", (b.lane / 2) * 0.55, "score");
    this.burst(bx, 0.9, b.z, 10, { color: 1, speed: 13, up: 10, life: 0.55, size: 0.38 });
    this.burst(bx, 0.9, b.z, 6, { color: 0, speed: 12, up: 9, life: 0.45, size: 0.34 });
    this.burst(bx, 0.9, b.z, 5, { color: 9, speed: 12, up: 9, life: 0.5, size: 0.3 });
    this.fxPush("explode", 0.42, 1, b.lane - this.lane);
    this.shake = Math.max(this.shake, 0.45);
    this.flare = Math.min(1, this.flare + 0.25);
    playSmash();
    this.addCombo(b, 0.8, true, "도미노!", "tank");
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
    this.burst(this.x, 0.25, 0.4, 8, { color: 8, speed: 6, up: 3, life: 0.45, size: 0.34 });
    this.fxPush("land", 0.5, 8, 0);
    let stuntDone = false;
    if (this.stunt) {
      const st = this.stunt;
      this.stunt = null;
      this.stuntT = 0;
      stuntDone = true;
      const gain = this.fever ? Math.round(this.stuntGain * 2) : this.stuntGain;
      this.points += gain;
      this.floater(`+${gain}`, 0, "score");
      this.popCallout(`${STUNT_NAMES[st]} 성공!`, "stunt", 1.35);
      this.turbo = Math.min(MAX_TURBO, this.turbo + 2);
      this.hitstop = Math.max(this.hitstop, 0.035);
      this.camPunch = 1;
      this.shake = Math.max(this.shake, 0.6);
      this.flash = Math.max(this.flash, 0.4);
      this.fxPush("stunt", 0.62, 2, 0);
      this.burst(this.x, 0.5, 0, 12, { color: 2, speed: 12, up: 9, life: 0.55, size: 0.34 });
      this.burst(this.x, 0.5, 0, 7, { color: 8, speed: 11, up: 8, life: 0.55, size: 0.34 });
      this.burst(this.x, 0.5, 0, 5, { color: 11, speed: 11, up: 8, life: 0.5, size: 0.3 });
      this.confetti(this.x, 0.9, 0, 5);
      playStunt();
    }
    if (airTime < 0.22) return;
    const reach = stuntDone ? LANE_W * 2.1 : LANE_W * 1.55;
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
      this.confetti(this.x, 0.7, 0, 3 + smashed);
      this.popCallout("스매시!", "smash", 0.95);
      this.fxPush("smash", 0.45, 1, 0);
    }
  }

  private updateActors(stepDist: number, dt: number) {
    /* v5: longer combos squeeze the traffic closure — a little speed pressure on top of the difficulty */
    const comboPressure = Math.min(1, Math.max(0, (this.combo - 2) / 6));
    const trafficRel =
      this.status === "play" ? Math.max(0.5, this.diff().trafficRel - comboPressure * COMBO_TUNING.speedPressureMax) : 1;
    for (const a of this.actors) {
      if (!a.alive) continue;
      if (a.fly > 0) {
        /* launched vehicle: tumbles away ahead of the player, laterally and upward,
           bouncing off the asphalt before it is cleared */
        a.fly -= dt;
        a.z -= a.flyVz * dt;
        a.mag += a.flyVx * dt;
        a.y += a.flyVy * dt;
        a.flyVy -= 30 * dt;
        if (a.y <= 0 && a.flyVy < 0) {
          if (a.flyBounces < 2 && Math.abs(a.flyVy) > 4.5) {
            a.y = 0;
            a.flyVy = -a.flyVy * 0.52;
            a.flyVx *= 0.72;
            a.flyVz *= 0.8;
            a.flySpin *= 0.78;
            a.flyBounces += 1;
            this.burst(a.lane * LANE_W + a.mag, 0.2, a.z, 5, { color: 4, speed: 4, up: 3, life: 0.35, size: 0.34, smoke: true });
            this.burst(a.lane * LANE_W + a.mag, 0.2, a.z, 4, { color: 1, speed: 8, up: 6, life: 0.35, size: 0.3 });
          } else {
            a.y = 0;
            a.flyVy = 0;
          }
        }
        if (this.status === "play") this.dominoCheck(a);
        if (a.fly <= 0 || a.y < -3 || a.z < -170 || a.z > 15) {
          a.alive = false;
          a.fly = 0;
          a.y = 0;
          a.flyChain = false;
        }
        continue;
      }
      const before = a.z;
      /* traffic rolls forward with the road (faster relative closing on higher difficulty); items stay planted */
      a.z += stepDist * (isVehicleKind(a.kind) ? trafficRel : 1);
      if (a.z > 3.2) {
        a.alive = false;
        continue;
      }
      /* fever / sports coin magnet: glide coins toward the player */
      if (a.kind === "coin" && (this.fever || this.sport > 0) && a.z > -30 && a.z < 2) {
        const want = this.x - a.lane * LANE_W;
        const pull = this.sport > 0 ? 30 : 22;
        a.mag += clampValue(want - a.mag, -pull * dt, pull * dt);
      }
      this.collide(a, before);
      if (this.status !== "play") return;
      /* near-miss judging: track the closest gap while the vehicle is alongside,
         and award it only once the vehicle has fully passed behind the car
         (a frontal overlap is always a crash, never a graze) */
      if (a.alive && !a.scored && a.fly <= 0 && isVehicleKind(a.kind) && a.z > -2.6 && a.z < 2.6) {
        const gap = Math.abs(a.lane * LANE_W + a.mag - this.x);
        if (gap < a.minGap) a.minGap = gap;
      }
      if (a.alive && a.z > 2.4) {
        if (isVehicleKind(a.kind) && !a.scored && a.fly <= 0) {
          this.considerGraze(a);
          if (!a.scored) this.awardPass(a);
        }
        a.alive = false;
      }
    }
  }

  /* ------------------------- collisions --------------------------- */

  private collide(a: Actor, _before: number) {
    if (!a.alive || a.scored || a.fly > 0) return;
    const ax = a.lane * LANE_W + a.mag;
    const dx = Math.abs(ax - this.x);
    const kind = a.kind;

    if (kind === "coin") {
      if (a.z < -1.2 || a.z > 1.5) return;
      if (dx > LANE_W * 0.74 && !((this.fever || this.sport > 0) && dx < 1.7)) return;
      if (a.y > 0.35) {
        if (Math.abs(this.y - a.y) > 1.25) return;
      } else if (this.y > 1.35) return;
      a.alive = false;
      this.gold += 1;
      this.wallet += 1;
      useGarage.getState().addWallet(1);
      const coinPts = this.fever ? 30 : 15;
      this.points += coinPts;
      this.floater(`+${coinPts}`, (a.lane / 2) * 0.55, "gold");
      this.burst(ax, a.y + 0.6, a.z, 5, { color: 2, speed: 4, up: 4, life: 0.3, size: 0.24 });
      this.impact("coin");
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
      const fuelGain = COMBO_TUNING.fuelCanAmount;
      const beforeFuel = this.fuel;
      this.fuel = Math.min(100, this.fuel + fuelGain);
      this.fuelGained += this.fuel - beforeFuel;
      this.fuelCans += 1;
      this.points += 40;
      this.floater(`연료 +${fuelGain}`, (a.lane / 2) * 0.5, "fuel");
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

    if (kind === "tank") {
      if (a.z < -1.6 || a.z > 1.6) return;
      if (dx > LANE_W * 0.9) return;
      if (this.y > 1.6) return;
      a.alive = false;
      this.activateTank();
      return;
    }

    if (kind === "sportItem") {
      if (a.z < -1.6 || a.z > 1.6) return;
      if (dx > LANE_W * 0.9) return;
      if (this.y > 1.6) return;
      a.alive = false;
      this.activateSport();
      return;
    }

    if (kind === "ramp" || kind === "rampRoll") {
      if (a.z < -2.0 || a.z > 1.7) return;
      if (dx > LANE_W * 0.85) return;
      if (this.y > 0.5) return;
      a.scored = true;
      if (this.tank > 0) return;
      this.launchRamp(kind === "rampRoll");
      return;
    }

    if (kind === "oil") {
      if (a.z < -1.4 || a.z > 1.3) return;
      if (dx > LANE_W * 0.56) return;
      if (this.tank > 0) {
        a.alive = false;
        this.burst(ax, 0.2, a.z, 8, { color: 8, speed: 6, up: 3, life: 0.4, size: 0.3 });
        return;
      }
      if (this.y >= 0.4) return;
      a.alive = false;
      this.driftT = 0.64;
      this.driftDir = Math.random() < 0.5 ? -1 : 1;
      this.roll = 0.3 * this.driftDir;
      this.skidT = 0.66;
      this.skidEmit = 0;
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

    /* transformed tank: plows through everything */
    if (this.tank > 0) {
      this.smashActor(a, pts + 200, "tank");
      this.shake = Math.max(this.shake, 0.4);
      return;
    }

    if (this.boost > 0 || this.sport > 0) {
      this.smashActor(a, pts, "boost");
      this.shake = Math.max(this.shake, 0.55);
      return;
    }
    if (this.y >= need) {
      this.smashActor(a, pts, "jump");
      return;
    }

    /* crash — forward impact physics:
       - the player's car NEVER rolls/spins: stunt is cancelled and roll is pinned to 0;
         only a small pitch nod + 0.5s body shudder are shown
       - the struck car ahead is launched away (forward + lateral + spin)
       - player speed drops to ~16~18% instantly, hitstop 58~68ms, then re-accelerates */
    this.stunt = null;
    this.stuntT = 0;
    this.roll = 0;
    this.driftT = 0;
    this.driftDir = 0;
    this.bufferDir = 0;
    this.bufferT = 0;
    this.jumpBuffer = 0;
    this.coyote = 0;
    const heavy = kind === "truck" || kind === "barrier";
    a.scored = true;
    a.fly = 1.15 + Math.random() * 0.3;
    a.flyVy = 9.2 + Math.random() * 3.6 + Math.min(4, this.speed * 0.07);
    a.flyVz = 16 + this.speed * 0.32 + Math.random() * 7 + (heavy ? 4 : 0);
    const dirX = ax - this.x >= 0 ? 1 : -1;
    a.flyVx = dirX * (5 + Math.random() * 5) + (this.x - ax) * 0.8;
    a.flySpin = (Math.random() < 0.5 ? -1 : 1) * (9 + Math.random() * 5);
    this.wreck = 0.5;
    this.crashShake = 0.5;
    this.nod = 1;
    const hadCombo = this.combo;
    this.combo = 0;
    this.comboLeft = 0;
    this.announcedGrade = 0;
    this.milestonePulse = 0;
    this.fever = false;
    this.feverT = 0;
    this.feverGauge = 0;
    this.feverArm = COMBO_TUNING.feverArm;
    this.feverMix = 0;
    this.comboIdle = 0;
    setFever(false);
    setHeat(0);
    setBgmIntensity(0);
    const hit = (kind === "truck" ? 24 : kind === "barrier" ? 10 : kind === "police" || kind === "ambulance" ? 17 : 15) * this.diff().crashFuel * COMBO_TUNING.crashFuelScale;
    this.fuel = Math.max(0, this.fuel - hit);
    this.hitstop = Math.max(this.hitstop, heavy ? 0.068 : 0.058);
    /* speed drops instantly to 15~18% of current speed */
    this.speed = Math.max(4, this.speed * (heavy ? 0.18 : 0.16));
    this.stun = 0.5;
    this.skidT = 0.6;
    this.skidEmit = 0;
    this.shake = 1.0;
    this.squash = 0.8;
    this.camPunch = 1;
    this.flare = Math.max(this.flare, 0.6);
    /* v5: a crash always resets the combo immediately — show + play COMBO BREAK! */
    if (hadCombo > 0) {
      this.popCallout("COMBO BREAK!", "break", 1.05);
      this.fxPush("break", 0.6, 9, a.lane - this.lane);
      playComboBreak();
    } else {
      this.popCallout("쿵!", "crash", 0.95);
    }
    this.burst(this.x, 0.8, -0.4, 13, { color: 1, speed: 11, up: 9, life: 0.55, size: 0.36 });
    this.burst(this.x, 0.8, -0.4, 9, { color: 8, speed: 9, up: 7, life: 0.55, size: 0.32 });
    this.burst(ax, 0.9, a.z, 8, { color: 2, speed: 9, up: 8, life: 0.45, size: 0.3 });
    this.confetti(this.x, 0.8, 0.5, 3);
    this.fxPush("crash", heavy ? 0.72 : 0.58, 1, a.lane - this.lane);
    this.impact("crash");
    playCrash();
    playCrashKung(heavy ? 1.25 : 1);
    if (this.fuel <= 0) {
      this.deathByCrash = true;
      this.gameOver();
    }
  }

  private smashActor(a: Actor, pts: number, source: "land" | "boost" | "jump" | "tank") {
    const tank = source === "tank";
    if (tank) {
      /* v4 tank plow: exaggerate the launch — four-way cartwheel, high bounce, domino chain */
      this.launchBig(a, 0);
      this.camPunch = Math.min(1.2, this.camPunch + 0.45);
      this.shake = Math.max(this.shake, 0.6);
      this.hitstop = Math.max(this.hitstop, 0.032);
    } else {
      a.scored = true;
      a.fly = 1.12 + Math.random() * 0.28;
      a.flyBounces = 0;
      a.flyChain = false;
      a.flyVy = 8.6 + Math.random() * 4.2;
      a.flyVz = 10 + 6 + Math.random() * 6;
      const side = a.lane * LANE_W + a.mag - this.x >= 0 ? 1 : -1;
      a.flyVx = side * (2.5 + Math.random() * 3.5) + (a.lane * LANE_W - this.x) * 0.5;
      a.flySpin = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 5);
    }
    this.smash += 1;
    this.passes += 1;
    const mult = this.fever ? COMBO_TUNING.feverScoreMult : 1;
    const gain = Math.round(pts * mult);
    this.points += gain;
    this.floater(`+${gain}`, (a.lane / 2) * 0.55, "score");
    this.flare = Math.min(1, this.flare + (tank ? 0.5 : 0.35));
    this.burst(a.lane * LANE_W, 0.9, a.z, tank ? 16 : 8, { color: 1, speed: tank ? 14 : 9, up: tank ? 11 : 8, life: 0.55, size: tank ? 0.4 : 0.32 });
    if (tank) this.burst(a.lane * LANE_W, 0.9, a.z, 10, { color: 0, speed: 13, up: 10, life: 0.5, size: 0.36 });
    this.burst(a.lane * LANE_W, 0.9, a.z, 5, { color: 8, speed: 8, up: 7, life: 0.45, size: 0.28 });
    this.confetti(a.lane * LANE_W, 1, a.z, 3);
    this.fxPush(tank ? "explode" : "smash", tank ? 0.5 : 0.34, 1, a.lane - this.lane);
    this.impact("smash");
    playSmash();
    if (source === "boost") this.hitstop = Math.max(this.hitstop, 0.05);
    const label = source === "boost" ? "터보 돌파!" : source === "tank" ? "탱크 돌파!" : "스매시!";
    this.addCombo(a, 1, true, label, source);
  }

  /** Combo window ran out — the streak is gone and the grade shouts reset. */
  private breakCombo() {
    if (this.combo <= 0) return;
    this.combo = 0;
    this.comboLeft = 0;
    this.announcedGrade = 0;
    this.comboIdle = 0;
    this.milestonePulse = 0;
    this.feverArm = COMBO_TUNING.feverArm;
    setHeat(0);
    setBgmIntensity(0);
    this.popCallout("COMBO BREAK!", "break", 0.85);
    this.floater("콤보 끊김", 0, "air");
    this.fxPush("break", 0.3, 2, 0);
    playComboBreak();
  }

  private addCombo(
    a: Actor | null,
    tightness: number,
    fromSmash: boolean,
    customCallout?: string,
    source: "graze" | "smash" | "tank" | "cannon" | "land" | "boost" | "jump" = "graze",
  ) {
    /* v5: only near-miss grazes grow the streak. Smash / tank / cannon / domino / boost /
       jump rewards give their callout + a small fever nudge but never extend the combo —
       this was the "invincible phase" that made 7-combo trivial. */
    const buildsStreak = source === "graze" || COMBO_TUNING.smashBuildsCombo;
    if (!buildsStreak) {
      this.popCallout(customCallout ?? (source === "boost" ? "터보 돌파!" : source === "tank" ? "탱크 돌파!" : "스매시!"), "smash", 0.85);
      this.flare = Math.min(0.95, this.flare + 0.12);
      if (!this.fever) {
        this.feverGauge = Math.min(100, this.feverGauge + 4);
        if (this.feverGauge >= 100) this.startFever();
      }
      return;
    }

    this.combo += 1;
    this.comboBest = Math.max(this.comboBest, this.combo);
    /* v5 stage-based combo window decay: 1~2 base → 3~4 ×0.82 → 5~6 ×0.68 → 7+ ×0.58, floor 0.95s */
    this.comboTimerMax = comboTimerFor(this.combo, this.diff().comboTime);
    this.comboLeft = this.comboTimerMax;
    this.comboPulse = 1;
    this.comboIdle = 0;
    const level = Math.min(7, this.combo);
    const milestone = this.combo > 7 && isMilestoneCombo(this.combo);
    /* v4: every new combo grade (1→7) triggers its own escalating shout; v5 milestones ×8/×10/×12/×15/×20… add beyond-max shouts */
    if (this.combo <= 7) {
      if (level > this.announcedGrade) {
        this.announcedGrade = level;
        playComboGrade(level, this.combo);
      }
    } else if (milestone) {
      this.announcedGrade = this.combo;
      playComboGrade(beyondVoiceGrade(this.combo), this.combo);
    }
    const kind = a?.kind;
    const base = fromSmash
      ? 260
      : kind === "truck"
        ? 220
        : kind === "sport" || kind === "police" || kind === "ambulance"
          ? 180
          : 140;
    const multBase = this.fever ? COMBO_TUNING.feverScoreMult : 1;
    const comboMult = Math.min(COMBO_TUNING.scoreComboCap, 1 + (this.combo - 1) * 0.5);
    /* v5 hard cap: combo × fever multiplier never exceeds scoreFeverCap (×10) */
    const mult = Math.min(COMBO_TUNING.scoreFeverCap, comboMult * multBase);
    const pts = Math.round((base + tightness * 120) * mult);
    this.points += pts;
    const ax = a ? a.lane * LANE_W + a.mag : this.x;
    const zSrc = a ? Math.min(a.z, 0) : 0;
    this.floater(`+${pts}`, a ? (a.lane / 2) * 0.55 : 0, "score");
    const name = comboNameFor(this.combo);
    this.popCallout(customCallout ?? name, "combo", this.combo >= 5 ? 1.2 : 0.95);
    this.flare = Math.min(0.95, 0.3 + this.combo * 0.1);
    this.shake = Math.min(0.55, this.shake + 0.08);
    const side = a ? a.lane - this.lane : 0;

    /* escalating juice: 1-2 sparks -> 3-4 flame burst+hitstop -> 5+ explosion */
    if (level >= 5) {
      this.hitstop = Math.max(this.hitstop, 0.03);
      this.camPunch = Math.min(1.2, this.camPunch + 0.9);
      this.shake = Math.max(this.shake, 0.5);
      this.flash = Math.max(this.flash, 0.35);
      this.flame(this.x, zSrc);
      this.burst(ax, 0.7, zSrc, 10, { color: 1, speed: 11, up: 9, life: 0.5, size: 0.36 });
      this.burst(ax, 0.7, zSrc, 6, { color: 2, speed: 10, up: 8, life: 0.45, size: 0.3 });
      this.burst(ax, 0.7, zSrc, 5, { color: 8, speed: 10, up: 8, life: 0.5, size: 0.34 });
      this.confetti(ax, 0.9, zSrc, 4);
      this.fxPush("combo", 0.5 + (level - 5) * 0.08, 10, side);
      playNearMiss(level, side);
    } else if (level >= 3) {
      this.hitstop = Math.max(this.hitstop, 0.02);
      this.camPunch = Math.min(1.2, this.camPunch + 0.5);
      this.shake = Math.max(this.shake, 0.3);
      this.flame(this.x, zSrc);
      this.burst(ax, 0.7, zSrc, 7, { color: 1, speed: 9, up: 7, life: 0.45, size: 0.3 });
      this.burst(ax, 0.7, zSrc, 4, { color: 9, speed: 10, up: 7, life: 0.45, size: 0.28 });
      this.burst(ax, 0.7, zSrc, 3, { color: 8, speed: 8, up: 6, life: 0.45, size: 0.28 });
      this.fxPush("combo", 0.32, 1, side);
      playNearMiss(level, side);
    } else {
      this.burst(ax, 0.7, zSrc, 4, { color: 2, speed: 7, up: 6, life: 0.35, size: 0.26 });
      this.burst(ax, 0.7, zSrc, 3, { color: 8, speed: 7, up: 6, life: 0.4, size: 0.26 });
      this.fxPush("graze", 0.2, 2, side);
      playNearMiss(level, side);
    }

    /* v5 beyond-max milestones (×8 오메가차, ×10 인피니티차, ×12, ×15 갓차, ×20, ×25, ×30…):
       siren/impact SFX + multiplier flash + colour shift + short voice (rate 1.25→1.35 cap) */
    if (milestone) {
      this.milestonePulse = 1;
      this.milestoneSeq += 1;
      this.flash = Math.max(this.flash, 0.45);
      this.shake = Math.max(this.shake, 0.55);
      this.camPunch = Math.min(1.25, this.camPunch + 1);
      this.hitstop = Math.max(this.hitstop, 0.035);
      this.flame(this.x, zSrc);
      this.burst(ax, 0.8, zSrc, 16, { color: 7, speed: 14, up: 11, life: 0.6, size: 0.4 });
      this.burst(ax, 0.8, zSrc, 12, { color: 10, speed: 13, up: 10, life: 0.55, size: 0.36 });
      this.burst(ax, 0.8, zSrc, 8, { color: 0, speed: 12, up: 9, life: 0.5, size: 0.34 });
      this.confetti(ax, 1, zSrc, 6);
      this.fxPush("milestone", 1, 7, side);
      this.popCallout(`${name} ×${this.combo}`, "milestone", 1.5);
      playMilestone(this.combo);
    }

    /* fever gauge + auto fever at feverArm (v5: ×7 하이퍼차) or full gauge */
    if (!this.fever) {
      this.feverGauge = Math.min(100, this.feverGauge + COMBO_TUNING.feverGainBase + tightness * COMBO_TUNING.feverGainTight);
      if (this.combo >= this.feverArm || this.feverGauge >= 100) this.startFever();
    }

    playCombo(level);
    /* Cheer voice is reserved for big beats: combo ×10, ×15, ×20… (the 1→7 grade shouts
       run on their own channel, so the ×5 beat is left to the grade shout) */
    if (this.combo >= 10 && this.combo % 5 === 0) {
      const slot = Math.min(7, 4 + Math.floor(this.combo / 5));
      playVoice(COMBO_VOICE[slot] ?? "combo7");
    }
    setHeat(this.combo);
    setBgmIntensity(this.combo);
    void source;
  }

  /** Near-miss ("아슬아슬!") judge — called only after the vehicle has fully passed. */
  private considerGraze(a: Actor) {
    if (a.scored || !a.alive || a.fly > 0) return;
    if (!isVehicleKind(a.kind)) return;
    /* v5: no combo growth during invincible phases (tank / sport / turbo boost / aerial stunt) */
    if (COMBO_TUNING.invincibleNoCombo && (this.tank > 0 || this.sport > 0 || this.boost > 0 || Boolean(this.stunt))) return;
    const gap = a.minGap;
    const hit = LANE_W * (a.kind === "truck" ? 0.62 : 0.48);
    /* near-miss window shrinks with difficulty AND tightens as the combo grows */
    const comboScale = COMBO_TUNING.grazeComboScale[comboBracket(this.combo)];
    const close = hit + LANE_W * COMBO_TUNING.grazeFactor * this.diff().grazeWidth * comboScale;
    if (gap <= hit || gap > close) return;
    a.scored = true;
    const tightness = clampValue(1 - (gap - hit) / (close - hit), 0, 1);
    this.passes += 1;
    const razor = tightness >= 0.68;
    this.impact("pass");
    const slipBonus = this.slip ? 80 : 0;
    if (slipBonus) {
      this.points += slipBonus;
      this.floater(`슬립 보너스 +${slipBonus}`, 0, "air");
    }
    const scrape = tightness >= 0.86;
    if (razor) {
      this.points += 120;
      this.floater(scrape ? "스침! 아슬아슬! +120" : "아슬아슬! +120", (a.lane / 2) * 0.5, "gold");
      this.flash = Math.max(this.flash, 0.28);
      this.shake = Math.max(this.shake, 0.32);
      this.camPunch = Math.min(1.2, this.camPunch + 0.35);
      this.hitstop = Math.max(this.hitstop, 0.022);
      this.fxPush("graze", 0.45, 2, a.lane - this.lane);
    }
    if (scrape) {
      /* glancing side-swipe: tire squeal + skid marks + brief wobble, never a crash */
      const dir = a.lane - this.lane >= 0 ? -1 : 1;
      this.yawKick = dir * 0.26;
      this.rollKick = dir * 0.12;
      this.skidT = Math.max(this.skidT, 0.3);
      this.skidEmit = 0;
      this.shake = Math.max(this.shake, 0.5);
      this.squash = 0.9;
      playScrape();
    }
    /* v6 칼추월: an early-combo (×1~4) graze that lands right after a lane change — crisp bonus + whoosh */
    if (this.combo <= 4 && this.laneChangeT <= 0.5) {
      this.points += 80;
      this.floater("칼추월! +80", (a.lane / 2) * 0.5, "gold");
      this.camPunch = Math.min(1.2, this.camPunch + 0.25);
      this.fxPush("graze", 0.5, 2, a.lane - this.lane);
      playSlice();
    }
    this.addCombo(a, tightness, false, scrape ? "스침!" : razor ? "아슬아슬!" : undefined);
  }

  private awardPass(a: Actor) {
    a.scored = true;
    this.passes += 1;
    this.points += 30;
    this.impact("pass");
  }

  private checkpoint() {
    this.checkpoints += 1;
    this.nextCp += CHECKPOINT_GAP;
    this.theme = (this.theme + 1) % THEME_COUNT;
    this.themeFlip = 1;
    const beforeFuel = this.fuel;
    this.fuel = Math.min(100, this.fuel + COMBO_TUNING.checkpointFuel);
    this.fuelGained += this.fuel - beforeFuel;
    this.turbo = Math.min(MAX_TURBO, this.turbo + 1);
    this.points += 800;
    this.flash = Math.max(this.flash, 0.6);
    this.shake = Math.max(this.shake, 0.35);
    this.floater("CHECKPOINT +800", 0, "fuel");
    this.popCallout("체크포인트!", "cp", 1.6);
    this.confetti(this.x, 1.4, -1, 9);
    this.burst(this.x, 1.2, -1, 11, { color: 2, speed: 11, up: 9, life: 0.7, size: 0.34 });
    this.burst(this.x, 1.2, -1, 7, { color: 8, speed: 10, up: 9, life: 0.7, size: 0.34 });
    this.fxPush("checkpoint", 0.6, 2, 0);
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
    this.feverMix = 0;
    this.feverT = 0;
    this.tank = 0;
    this.tankRecoil = 0;
    this.sport = 0;
    this.stunt = null;
    this.stun = 0;
    setFever(false);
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
    a.mag = 0;
    a.z = z;
    a.y = y;
    a.color = color;
    a.scored = false;
    a.fly = 0;
    a.flyVy = 0;
    a.flyVx = 0;
    a.flyVz = 0;
    a.flySpin = 0;
    a.flyBounces = 0;
    a.flyChain = false;
    a.minGap = 999;
    a.seed = Math.random() * 100;
    return a;
  }

  private seedRoad() {
    /* 0~30s rhythm: coin line → sports pickup → first ramp + airborne coins →
       landing smash → tank pickup — no dead air at the start */
    this.placeAt("coin", 0, -15);
    this.placeAt("coin", 0, -18.2);
    this.placeAt("coin", 0, -21.4);
    this.placeAt("coin", 0, -24.6);
    this.placeAt("stripe", 0, -32);
    this.placeAt("sportItem", -1, -40);
    this.placeAt("car", 2, -46, 0);
    this.placeAt("car", -2, -54, 1);
    this.placeAt("ramp", 1, -60);
    /* airborne coin arc over the ramp landing */
    this.placeAt("coin", 1, -72, 0, 0.85);
    this.placeAt("coin", 1, -79, 0, 1.55);
    this.placeAt("coin", 1, -86, 0, 2.0);
    this.placeAt("coin", 1, -93, 0, 1.55);
    this.placeAt("coin", 1, -100, 0, 0.85);
    this.placeAt("car", 1, -99, 3);
    this.placeAt("fuel", 0, -84);
    this.placeAt("truck", -1, -108);
    this.placeAt("box", 2, -104);
    this.placeAt("car", -2, -118, 4);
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
    this.placeAt("tank", 1, -30);
    this.placeAt("sportItem", -1, -46);
    this.placeAt("rampRoll", 0, -58);
  }

  /** Spawns the tank miniature pickup on an open lane ahead of the player. */
  private spawnTankPickup() {
    const lanes = shuffled(LANES);
    let chosen = 0;
    for (const lane of lanes) {
      let blocked = false;
      for (const a of this.actors) {
        if (!a.alive) continue;
        if (!(isVehicleKind(a.kind) || a.kind === "barrier" || a.kind === "tank")) continue;
        if (a.lane !== lane) continue;
        if (a.z > -116 && a.z < 6) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        chosen = lane;
        break;
      }
    }
    /* clear small items sitting exactly at the pickup spot */
    for (const a of this.actors) {
      if (!a.alive) continue;
      if (a.lane !== chosen) continue;
      if (a.kind !== "coin" && a.kind !== "fuel" && a.kind !== "box" && a.kind !== "stripe" && a.kind !== "oil") continue;
      if (a.z < -90 && a.z > -110) a.alive = false;
    }
    this.placeAt("tank", chosen, -100);
  }

  /** Choose an open lane (no solids ahead within the window) and clear small items there. */
  private pickOpenLane(windowNear: number, windowFar: number, avoid: Set<number> = new Set()) {
    const lanes = shuffled(LANES);
    let chosen = 0;
    let found = false;
    for (const lane of lanes) {
      if (avoid.has(lane)) continue;
      let blocked = false;
      for (const a of this.actors) {
        if (!a.alive) continue;
        if (!(isVehicleKind(a.kind) || a.kind === "barrier" || a.kind === "tank" || a.kind === "sportItem" || a.kind === "ramp" || a.kind === "rampRoll")) continue;
        if (a.lane !== lane) continue;
        if (a.z > windowFar && a.z < windowNear) {
          blocked = true;
          break;
        }
      }
      if (!blocked) {
        chosen = lane;
        found = true;
        break;
      }
    }
    if (!found) chosen = LANES[Math.floor(Math.random() * LANES.length)] as number;
    for (const a of this.actors) {
      if (!a.alive) continue;
      if (a.lane !== chosen) continue;
      if (a.kind !== "coin" && a.kind !== "fuel" && a.kind !== "box" && a.kind !== "stripe" && a.kind !== "oil") continue;
      if (a.z < windowFar && a.z > windowNear) a.alive = false;
    }
    return chosen;
  }

  private lastPickupLane = 0;

  private spawnSportPickup() {
    const chosen = this.pickOpenLane(6, -116, new Set([this.lastPickupLane]));
    this.lastPickupLane = chosen;
    this.placeAt("sportItem", chosen, -100);
  }

  private spawnRamp() {
    const chosen = this.pickOpenLane(6, -116);
    this.placeAt(Math.random() < 0.42 ? "rampRoll" : "ramp", chosen, -100);
  }

  private activateSport() {
    this.sport = COMBO_TUNING.sportTime;
    this.sportMax = COMBO_TUNING.sportTime;
    this.sportUses += 1;
    this.tank = 0;
    this.tankRecoil = 0;
    this.flash = Math.max(this.flash, 0.65);
    this.shake = Math.max(this.shake, 0.55);
    this.camPunch = 0.9;
    this.popCallout("스포츠카 변신!", "sport", 1.5);
    this.fxPush("sport", 0.62, 11, 0);
    this.confetti(this.x, 1.1, -0.4, 7);
    this.burst(this.x, 0.9, -0.4, 11, { color: 11, speed: 11, up: 8, life: 0.55, size: 0.34 });
    this.burst(this.x, 0.9, -0.4, 7, { color: 3, speed: 10, up: 7, life: 0.5, size: 0.3 });
    this.burst(this.x, 0.9, -0.4, 5, { color: 8, speed: 9, up: 7, life: 0.5, size: 0.32 });
    playSportTransform();
    playVoice("turbo");
    this.pushHud(true);
  }

  private launchRamp(roll: boolean) {
    this.vy = roll ? 17.5 : 16.2;
    this.grounded = false;
    this.airTime = 0;
    this.coyote = 0;
    this.jumpBuffer = 0;
    this.squash = 0.8;
    const pool: StuntKind[] = roll ? ["barrel", "cork", "barrel"] : ["flat", "backflip", "cork", "flat"];
    this.stunt = pool[Math.floor(Math.random() * pool.length)] ?? "flat";
    this.stuntT = 0;
    this.stuntDur = Math.max(0.85, (2 * this.vy) / GRAVITY);
    this.stuntGain = this.stunt === "barrel" || this.stunt === "cork" ? 850 : 700;
    this.camPunch = 0.85;
    this.shake = Math.max(this.shake, 0.4);
    this.popCallout(STUNT_NAMES[this.stunt], "stunt", 1.25);
    this.fxPush("stunt", 1.0, 11, 0);
    this.burst(this.x, 0.4, -1.0, 20, { color: 2, speed: 9, up: 6, life: 0.45, size: 0.34 });
    this.burst(this.x, 0.4, -1.0, 10, { color: 8, speed: 8, up: 5, life: 0.45, size: 0.34 });
    playRamp();
    this.pushHud(true);
  }

  private fxPush(kind: FxEvent["kind"], power: number, color: number, x: number) {
    this.fxSeq += 1;
    this.fx.push({ id: this.fxSeq, kind, power, color, x });
    if (this.fx.length > 40) this.fx.shift();
  }

  /** Debug hooks for the automated visual checks. */
  debugTank() {
    if (this.status === "play") this.activateTank();
  }

  debugSport() {
    if (this.status === "play") this.activateSport();
  }

  debugRamp(kind: "ramp" | "rampRoll" = "ramp") {
    if (this.status !== "play") return;
    this.placeAt(kind, this.lane, -12);
  }

  debugStunt(kind: StuntKind = "barrel") {
    if (this.status !== "play") return;
    this.vy = 17.5;
    this.grounded = false;
    this.airTime = 0;
    this.stunt = kind;
    this.stuntT = 0;
    this.stuntDur = 1.15;
    this.stuntGain = kind === "barrel" || kind === "cork" ? 850 : 700;
    this.popCallout(STUNT_NAMES[kind], "stunt", 1.25);
    this.fxPush("stunt", 1.0, 11, 0);
    this.pushHud(true);
  }

  debugCombo(n: number) {
    if (this.status !== "play") return;
    const target = Math.max(1, Math.floor(n));
    this.combo = Math.max(0, target - 1);
    this.feverArm = Math.max(this.feverArm, target + 2);
    this.addCombo(null, 0.9, false);
  }

  /** Test hook: jump straight to an arbitrary combo count (for ×5/×10/×15 voice checks). */
  debugComboAt(n: number) {
    if (this.status !== "play") return;
    const target = Math.max(1, Math.floor(n));
    this.combo = target - 1;
    this.feverArm = Math.max(this.feverArm, target + 5);
    this.addCombo(null, 0.9, false);
  }

  debugFever() {
    if (this.status === "play") this.startFever(6);
  }

  debugCannon() {
    if (this.status === "play" && this.tank > 0) {
      this.cannonCool = 0;
      this.fireCannon();
    }
  }

  /** Test hook: fill the road ahead with traffic for the tank domino showcase. */
  debugTankDomino() {
    if (this.status !== "play") return;
    this.debugClearAhead();
    this.tank = Math.max(this.tank, 8);
    this.tankMax = Math.max(this.tankMax, 8);
    this.cannonCool = 0;
    const rows: [number, number][] = [
      [0, -8],
      [1, -8.4],
      [-1, -8.4],
      [2, -10],
      [-2, -10],
      [0, -12],
      [1, -12.6],
      [-1, -12.6],
    ];
    rows.forEach(([lane, z], i) => this.placeAt(i % 3 === 2 ? "truck" : "car", lane, z, i % 6));
  }

  /** Test hook: keep a combo grade alive while the zero-zone transition settles. */
  debugHoldCombo(n: number) {
    if (this.status !== "play") return;
    if (n <= 0) {
      this.breakCombo();
      return;
    }
    if (this.combo <= 0) {
      this.debugComboAt(n);
      return;
    }
    this.comboLeft = this.comboTimerMax;
    this.stage = stageForCombo(this.combo);
  }

  /** Test hook: jump the smoothed stage mixes straight to their targets (screenshot capture in slow headless GPUs). */
  debugSetMix(zero: number, dark: number) {
    if (this.status !== "play") return;
    this.zeroMix = clampValue(zero, 0, 1);
    this.darkMix = clampValue(dark, 0, 1);
    this.omegaMix = this.combo >= 8 ? 1 : 0;
    this.infinityMix = this.combo >= 10 ? 1 : 0;
    this.godMix = this.combo >= 15 ? 1 : 0;
    this.milestonePulse = 0;
    this.stage = stageForCombo(this.combo);
  }

  debugSpawnAhead(kind: ActorKind = "car") {
    if (this.status !== "play") return;
    this.placeAt(kind, 0, -14, 1);
    this.placeAt(kind, 1, -18, 2);
  }

  debugClearAhead() {
    for (const a of this.actors) {
      if (a.z < 2) a.alive = false;
    }
  }

  debugShowcase(az: number | null) {
    this.showcaseAz = az;
  }

  /** Test hook: drop a car directly ahead in the player's lane to force a frontal crash. */
  debugCrash() {
    if (this.status !== "play") return;
    this.placeAt("car", this.lane, -7.5, 0);
  }

  /** v6 read-only snapshot for the self-play autopilot (automated playtests). */
  getPlayState() {
    return {
      status: this.status,
      distance: this.distance,
      speed: this.speed,
      fuel: this.fuel,
      combo: this.combo,
      comboLeft: this.comboLeft,
      comboTimerMax: this.comboTimerMax,
      comboBest: this.comboBest,
      stage: this.stage,
      fever: this.fever,
      feverT: this.feverT,
      feverGauge: this.feverGauge,
      tank: this.tank,
      tankCooldown: this.tankCooldown,
      sport: this.sport,
      boost: this.boost,
      x: this.x,
      lane: this.lane,
      laneTarget: this.laneTarget,
      y: this.y,
      grounded: this.grounded,
      stun: this.stun,
      turbo: this.turbo,
      passes: this.passes,
      smash: this.smash,
      checkpoints: this.checkpoints,
      gold: this.gold,
      callout: this.callout,
      calloutKind: this.calloutKind,
      actors: this.actors
        .filter((a) => a.alive && a.z > -64 && a.z < 4)
        .map((a) => ({ kind: a.kind, lane: a.lane, mag: a.mag, z: a.z, y: a.y, scored: a.scored, fly: a.fly })),
    };
  }

  /** Test hook: trigger a glancing side-swipe (scrape) without a crash. */
  debugScrape() {
    if (this.status !== "play") return;
    const dir = Math.random() < 0.5 ? -1 : 1;
    this.yawKick = dir * 0.26;
    this.rollKick = dir * 0.12;
    this.skidT = Math.max(this.skidT, 0.32);
    this.skidEmit = 0;
    this.shake = Math.max(this.shake, 0.5);
    this.squash = 0.9;
    this.floater("스침! 끼익!", 0, "gold");
    playScrape();
  }

  private spawnGroup(demo: boolean) {
    /* v4-fix: non-demo groups spawn further out so they fade in through the fog instead of popping in view */
    const zBase = demo ? -64 - this.speed * 0.4 : -84 - this.speed * 0.18;
    const lanes = shuffled(LANES);
    const d = this.diff();
    /* v5: longer combos raise the share of lane-blocking patterns (2-lane wall, staggered 3-lane slalom) */
    const comboPressure = demo ? 0 : Math.min(1, Math.max(0, (this.combo - 2) / 6));
    let solidCount = 1;
    if (demo) solidCount = 1;
    else if (this.distance >= 420 * d.densityRamp) {
      const r = Math.random();
      solidCount = r < d.tripleChance ? 3 : r < d.tripleChance + d.doubleChance ? 2 : 1;
    }
    const used = new Set<number>();
    const solidActors: Actor[] = [];
    const rollKind = (): ActorKind => {
      const roll = Math.random();
      if (roll < 0.08) return "barrier";
      if (roll < 0.28) return "truck";
      if (roll < 0.4) return "sport";
      if (roll < 0.46) return "police";
      if (roll < 0.5) return "ambulance";
      return "car";
    };
    const placeSolid = (lane: number, z: number) => {
      if (used.has(lane)) return;
      used.add(lane);
      const placed = this.placeAt(rollKind(), lane, z, Math.floor(Math.random() * 6));
      if (placed) solidActors.push(placed);
    };

    let pattern: "random" | "wall" | "slalom" = "random";
    if (!demo && this.distance >= 420 * d.densityRamp && comboPressure > 0) {
      const rp = Math.random();
      const slalomP = comboPressure * COMBO_TUNING.slalomChanceMax;
      const wallP = comboPressure * COMBO_TUNING.wallChanceMax;
      if (rp < slalomP) pattern = "slalom";
      else if (rp < slalomP + wallP) pattern = "wall";
    }

    if (pattern === "wall") {
      /* two adjacent lanes blocked at the same depth — a "wall" you must leave */
      const startLane = -2 + Math.floor(Math.random() * 4);
      placeSolid(startLane, zBase);
      placeSolid(startLane + 1, zBase - 0.5 - Math.random() * 1.2);
    } else if (pattern === "slalom") {
      /* three staggered lanes across the road — weave left/right/left */
      const picks = lanes.slice(0, 3);
      picks.forEach((lane, i) => placeSolid(lane, zBase - i * 4.4 - Math.random() * 1.1));
    } else {
      for (let i = 0; i < lanes.length && solidActors.length < solidCount; i++) {
        const lane = lanes[i] as number;
        if (lane === undefined) continue;
        if (demo && lane === this.laneTarget) continue;
        if (used.has(lane)) continue;
        used.add(lane);
        const z = zBase - solidActors.length * 7 - Math.random() * 3;
        const placed = this.placeAt(rollKind(), lane, z, Math.floor(Math.random() * 6));
        if (placed) solidActors.push(placed);
      }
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
      } else if (roll < 0.36 + COMBO_TUNING.fuelCanChance) {
        this.placeAt("fuel", lane, zBase + 2);
        itemsPlaced += 1;
      } else if (roll < 0.48) {
        this.placeAt("box", lane, zBase + 2);
        itemsPlaced += 1;
      } else if (roll < 0.72) {
        this.placeAt("stripe", lane, zBase + 4);
        itemsPlaced += 1;
      } else if (roll < 0.8 && (demo || this.checkpoints >= 1)) {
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
      if (this.status === "menu" && this.distance >= this.nextTankAt) {
        this.spawnTankPickup();
        this.nextTankAt = this.distance + 300 + Math.random() * 90;
      }
      if (this.status === "menu" && this.distance >= this.nextSportAt) {
        this.spawnSportPickup();
        this.nextSportAt = this.distance + 300 + Math.random() * 90;
      }
      if (this.status === "menu" && this.distance >= this.nextRampAt) {
        this.spawnRamp();
        this.nextRampAt = this.distance + 170 + Math.random() * 60;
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

  /** Lay a pair of dark tire marks just behind the car (anchored to road distance). */
  private pushSkidPair() {
    const yaw = roadYaw(this.distance) + this.steerYaw;
    for (const side of [-1, 1]) {
      this.skidMarks.push({
        s: this.distance - 0.55 + Math.random() * 0.2,
        xOff: this.x + side * 0.93,
        yaw,
        len: 2.4,
        width: 0.27,
        life: 2.8,
        maxLife: 2.8,
      });
    }
    if (this.skidMarks.length > 44) this.skidMarks.splice(0, this.skidMarks.length - 44);
  }

  private stepSkidMarks(dt: number) {
    if (this.skidMarks.length === 0) return;
    let alive = false;
    for (const m of this.skidMarks) {
      if (m.life > 0) {
        m.life -= dt;
        alive = true;
      }
    }
    if (!alive) this.skidMarks = [];
  }

  private stepFloaters(dt: number) {
    for (const f of this.floaters) f.life -= dt / 0.95;
    if (this.floaters.some((f) => f.life <= 0)) {
      this.floaters = this.floaters.filter((f) => f.life > 0);
    }
  }

  private floater(text: string, x: number, tone: Floater["tone"] = "score") {
    this.floaters.push({ id: this.floaterSeq++, text, life: 1, x, y: 0, tone });
    if (this.floaters.length > 5) this.floaters.shift();
  }

  private popCallout(text: string, kind: CalloutKind, life = 0.9) {
    this.callout = text;
    this.calloutKind = kind;
    this.calloutLife = life;
    this.calloutLifeMax = life;
    this.calloutSeq += 1;
    this.calloutDirty = true;
  }

  /** v8: 이벤트 순간의 즉각 피드백 신호(히트 플래시·진동·카메라 킥). HUD 로 바로 전달된다. */
  private impact(kind: ImpactKind) {
    this.impactSeq += 1;
    this.impactKind = kind;
    this.calloutDirty = true;
  }

  /* ------------------------- HUD bridge --------------------------- */

  private pushHud(force: boolean, dt = 0) {
    this.hudT += dt;
    /* HUD is throttled to ~10Hz; event-driven updates (force) still land immediately */
    if (!force && !this.calloutDirty && this.hudT < 0.095) return;
    this.hudT = 0;
    this.calloutDirty = false;
    this.hudPushes += 1;
    const garage = useGarage.getState();
    useHud.getState().set({
      phase: this.status,
      score: this.scoreValue(),
      best: garage.best,
      fuel: Math.max(0, this.fuel),
      combo: this.combo,
      comboName: comboNameFor(this.combo),
      comboLeft: Math.max(0, this.comboLeft),
      comboTimerMax: this.comboTimerMax,
      stage: this.stage,
      darkMix: this.darkMix,
      zeroMix: this.zeroMix,
      omegaMix: this.omegaMix,
      infinityMix: this.infinityMix,
      godMix: this.godMix,
      milestonePulse: this.milestonePulse,
      milestoneSeq: this.milestoneSeq,
      difficulty: getSettings().difficulty,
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
      feverGauge: this.feverGauge,
      feverLeft: this.feverT,
      feverMax: this.feverMax,
      tank: Math.max(0, this.tank),
      tankMax: this.tankMax,
      cannonCool: Math.max(0, this.cannonCool),
      sport: Math.max(0, this.sport),
      sportMax: this.sportMax,
      stunt: this.stunt,
      stuntName: this.stunt ? STUNT_NAMES[this.stunt] : "",
      grounded: this.grounded,
      cpProgress: clampValue(1 - (this.nextCp - this.distance) / CHECKPOINT_GAP, 0, 1),
      cpRemain: Math.max(0, Math.ceil(this.nextCp - this.distance)),
      theme: this.theme,
      checkpoints: this.checkpoints,
      passes: this.passes,
      smash: this.smash,
      result: this.result,
      impactSeq: this.impactSeq,
      impactKind: this.impactKind,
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
    getStage: () => sim.stage,
    getComboLeft: () => sim.comboLeft,
    getComboTimerMax: () => sim.comboTimerMax,
    getDarkMix: () => sim.darkMix,
    getZeroMix: () => sim.zeroMix,
    getOmegaMix: () => sim.omegaMix,
    getInfinityMix: () => sim.infinityMix,
    getGodMix: () => sim.godMix,
    getMilestoneSeq: () => sim.milestoneSeq,
    getMilestonePulse: () => sim.milestonePulse,
    getDeathByCrash: () => sim.deathByCrash,
    getDifficulty: () => sim.diff().id,
    getDifficultyConfig: () => sim.diff(),
    getSmashCount: () => sim.smash,
    getComboVoiceLog: () => getComboVoiceLog(),
    getComboVoiceState: () => getComboVoiceState(),
    getVoiceLog: () => getVoiceLog(),
    getVoiceLogDetailed: () => getVoiceLogDetailed(),
    getHudPushes: () => sim.hudPushes,
    getTurbo: () => sim.turbo,
    getStun: () => sim.stun,
    getCrashShake: () => sim.crashShake,
    getNod: () => sim.nod,
    getLaneBuffer: () => ({ dir: sim.bufferDir, t: sim.bufferT }),
    debugCrash: () => sim.debugCrash(),
    debugScrape: () => sim.debugScrape(),
    getSkidMarks: () => sim.skidMarks.length,
    getFlying: () =>
      sim.actors
        .filter((a) => a.alive && a.fly > 0)
        .map((a) => ({ kind: a.kind, z: +a.z.toFixed(2), y: +a.y.toFixed(2), mag: +a.mag.toFixed(2), flySpin: +a.flySpin.toFixed(2) })),
    depleteFuel: () => sim.debugDepleteFuel(),
    checkpoint: () => sim.debugCheckpoint(),
    approachCheckpoint: () => sim.debugApproachCheckpoint(),
    getTheme: () => sim.theme,
    getTank: () => sim.tank,
    getTankCooldown: () => sim.tankCooldown,
    getTankUses: () => sim.tankUses,
    getFeverArm: () => sim.feverArm,
    getFever: () => sim.fever,
    getFeverT: () => sim.feverT,
    getFeverMax: () => sim.feverMax,
    getFeverGauge: () => sim.feverGauge,
    debugTank: () => sim.debugTank(),
    debugSport: () => sim.debugSport(),
    debugRamp: (kind?: string) => sim.debugRamp(kind === "rampRoll" ? "rampRoll" : "ramp"),
    debugStunt: (kind?: string) => sim.debugStunt((kind as StuntKind | undefined) ?? "barrel"),
    getSport: () => sim.sport,
    getStunt: () => sim.stunt,
    getStuntT: () => sim.stuntT,
    debugCombo: (n: number) => sim.debugCombo(n),
    debugComboAt: (n: number) => sim.debugComboAt(n),
    debugFever: () => sim.debugFever(),
    debugTurbo: () => sim.requestTurbo(),
    getSfxLog: () => getSfxLog(),
    getImpact: () => ({ seq: sim.impactSeq, kind: sim.impactKind }),
    debugCannon: () => sim.debugCannon(),
    debugTankDomino: () => sim.debugTankDomino(),
    debugHoldCombo: (n: number) => sim.debugHoldCombo(n),
    debugSetMix: (z: number, d: number) => sim.debugSetMix(z, d),
    debugSpawnAhead: (kind?: string) => sim.debugSpawnAhead((kind as ActorKind | undefined) ?? "car"),
    debugClearAhead: () => sim.debugClearAhead(),
    debugShowcase: (az: number | null) => sim.debugShowcase(az),
    getPlayState: () => sim.getPlayState(),
    /** v6 test hook: advance the simulation n steps (the headless software GL renders at only a few fps). */
    tickSim: (steps = 1, dt = 0.033) => {
      for (let i = 0; i < Math.max(0, Math.min(20, Math.floor(steps))); i++) sim.step(dt);
    },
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
      getStage: () => number;
      getComboLeft: () => number;
      getComboTimerMax: () => number;
      getDarkMix: () => number;
      getZeroMix: () => number;
      getOmegaMix: () => number;
      getInfinityMix: () => number;
      getGodMix: () => number;
      getMilestoneSeq: () => number;
      getMilestonePulse: () => number;
      getDeathByCrash: () => boolean;
      getDifficulty: () => string;
      getDifficultyConfig: () => Difficulty;
      getSmashCount: () => number;
      getComboVoiceLog: () => { grade: number; text: string; rate: number; at: number; combo: number; file: string }[];
      getComboVoiceState: () => { lastComboGradePlayed: number; lastComboRate: number };
      getVoiceLog: () => string[];
      getVoiceLogDetailed: () => { kind: string; text: string; at: number }[];
      getHudPushes: () => number;
      getTurbo: () => number;
      getStun: () => number;
      getCrashShake: () => number;
      getNod: () => number;
      getLaneBuffer: () => { dir: number; t: number };
      debugCrash: () => void;
      debugScrape: () => void;
      getSkidMarks: () => number;
      getFlying: () => { kind: string; z: number; y: number; mag: number; flySpin: number }[];
      depleteFuel: () => void;
      checkpoint: () => void;
      approachCheckpoint: () => void;
      getTheme: () => number;
      getTank: () => number;
      getTankCooldown: () => number;
      getTankUses: () => number;
      getFeverArm: () => number;
      getFever: () => boolean;
      getFeverT: () => number;
      getFeverMax: () => number;
      getFeverGauge: () => number;
      debugTank: () => void;
      debugSport: () => void;
      debugRamp: (kind?: string) => void;
      debugStunt: (kind?: string) => void;
      getSport: () => number;
      getStunt: () => string | null;
      getStuntT: () => number;
      debugCombo: (n: number) => void;
      debugComboAt: (n: number) => void;
      debugFever: () => void;
      debugTurbo: () => void;
      getSfxLog: () => {
        turboLaunch: number;
        turboRequests: number;
        turboThrottled: number;
        turboBlocked: number;
        crashKung: number;
        crashRequests: number;
        crashThrottled: number;
        crashBlocked: number;
        crashChain: number;
        sfxEnabled: boolean;
        ctxState: string;
      };
      getImpact: () => { seq: number; kind: string };
      debugCannon: () => void;
      debugTankDomino: () => void;
      debugHoldCombo: (n: number) => void;
      debugSetMix: (zero: number, dark: number) => void;
      debugSpawnAhead: (kind?: string) => void;
      debugClearAhead: () => void;
      debugShowcase: (az: number | null) => void;
      getPlayState: () => {
        status: "menu" | "play" | "over";
        distance: number;
        speed: number;
        fuel: number;
        combo: number;
        comboLeft: number;
        comboTimerMax: number;
        comboBest: number;
        stage: number;
        fever: boolean;
        feverT: number;
        feverGauge: number;
        tank: number;
        tankCooldown: number;
        sport: number;
        boost: number;
        x: number;
        lane: number;
        laneTarget: number;
        y: number;
        grounded: boolean;
        stun: number;
        turbo: number;
        passes: number;
        smash: number;
        checkpoints: number;
        gold: number;
        callout: string;
        calloutKind: CalloutKind;
        actors: { kind: ActorKind; lane: number; mag: number; z: number; y: number; scored: boolean; fly: number }[];
      };
      tickSim: (steps?: number, dt?: number) => void;
      setKeys: (codes: string[]) => void;
    };
  }
}
