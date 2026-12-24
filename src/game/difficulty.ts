/* ------------------------------------------------------------------ */
/* v4 difficulty presets                                               */
/* ------------------------------------------------------------------ */

export type DifficultyId = "easy" | "normal" | "hard" | "hell";

export type Difficulty = {
  id: DifficultyId;
  label: string;
  emoji: string;
  short: string;
  /** How long a combo survives without another near-miss / smash (seconds). */
  comboTime: number;
  /** Near-miss outer window as a multiple of LANE_W (lower = tighter). */
  grazeWidth: number;
  /** Fuel burn multiplier. */
  fuelBurn: number;
  /** Lane-change exponential follow rate. */
  laneSnap: number;
  /** Spawn spacing multiplier (lower = denser). */
  spawnBase: number;
  /** Probability of a 2-car group once the ramp-in distance has passed. */
  doubleChance: number;
  /** Probability of a 3-car group. */
  tripleChance: number;
  /** Distance (m) before double groups can appear. */
  densityRamp: number;
  /** Relative closing speed of traffic (lower = traffic appears faster). */
  trafficRel: number;
  /** Power-up (tank / sports / ramp) spacing multiplier. */
  powerupGap: number;
  /** Crash fuel damage multiplier. */
  crashFuel: number;
  /** Saved-score multiplier so easier runs never inflate the leaderboard. */
  scoreMult: number;
};

export const DIFFICULTY_ORDER: DifficultyId[] = ["easy", "normal", "hard", "hell"];

export const DIFFICULTIES: Record<DifficultyId, Difficulty> = {
  easy: {
    id: "easy",
    label: "쉬움",
    emoji: "🌴",
    short: "여유로운 해안도로 · 콤보 3.6초",
    comboTime: 3.6,
    grazeWidth: 1.02,
    fuelBurn: 0.88,
    laneSnap: 15,
    spawnBase: 1.14,
    doubleChance: 0.34,
    tripleChance: 0,
    densityRamp: 1.5,
    trafficRel: 1.0,
    powerupGap: 0.82,
    crashFuel: 0.78,
    scoreMult: 0.8,
  },
  normal: {
    id: "normal",
    label: "보통",
    emoji: "🏁",
    short: "기본 난이도 · 콤보 2.3초",
    comboTime: 2.3,
    grazeWidth: 0.84,
    fuelBurn: 1.12,
    laneSnap: 19,
    spawnBase: 0.9,
    doubleChance: 0.8,
    tripleChance: 0.1,
    densityRamp: 0.82,
    trafficRel: 0.93,
    powerupGap: 1.02,
    crashFuel: 1.0,
    scoreMult: 1.0,
  },
  hard: {
    id: "hard",
    label: "어려움",
    emoji: "🔥",
    short: "촘촘한 트래픽 · 콤보 1.7초",
    comboTime: 1.7,
    grazeWidth: 0.74,
    fuelBurn: 1.3,
    laneSnap: 21,
    spawnBase: 0.78,
    doubleChance: 0.86,
    tripleChance: 0.3,
    densityRamp: 0.55,
    trafficRel: 0.86,
    powerupGap: 1.16,
    crashFuel: 1.15,
    scoreMult: 1.3,
  },
  hell: {
    id: "hell",
    label: "지옥",
    emoji: "💀",
    short: "매드맥스 질주 · 콤보 1.25초",
    comboTime: 1.25,
    grazeWidth: 0.66,
    fuelBurn: 1.55,
    laneSnap: 23,
    spawnBase: 0.66,
    doubleChance: 0.8,
    tripleChance: 0.55,
    densityRamp: 0.35,
    trafficRel: 0.78,
    powerupGap: 1.3,
    crashFuel: 1.3,
    scoreMult: 1.7,
  },
};

export const DEFAULT_DIFFICULTY: DifficultyId = "normal";

export function isDifficultyId(value: unknown): value is DifficultyId {
  return typeof value === "string" && (DIFFICULTY_ORDER as string[]).includes(value);
}

export function difficultyById(id: DifficultyId | undefined | null): Difficulty {
  return DIFFICULTIES[id && isDifficultyId(id) ? id : DEFAULT_DIFFICULTY];
}

/* ------------------------------------------------------------------ */
/* Combo stage palette                                                 */
/* 0 bright coast → 1~7 차차차!~하이퍼차! → 8~9 오메가차 → 10~14 인피니티차 → 15+ 갓차 */
/* ------------------------------------------------------------------ */

export type StagePalette = {
  stage: number;
  /** Primary neon colour. */
  main: string;
  /** Secondary / gradient end colour. */
  alt: string;
  /** Core white-ish highlight. */
  core: string;
  /** CSS rgba triple for glows. */
  rgb: string;
  label: string;
};

export const STAGE_PALETTE: StagePalette[] = [
  { stage: 0, main: "#7fdcff", alt: "#ffffff", core: "#ffffff", rgb: "127,220,255", label: "COAST" },
  { stage: 1, main: "#8dff3a", alt: "#d8ff4a", core: "#ffffff", rgb: "141,255,58", label: "차차차" },
  { stage: 2, main: "#b6ff2a", alt: "#5dff8a", core: "#ffffff", rgb: "182,255,42", label: "기똥차" },
  { stage: 3, main: "#25e6ff", alt: "#3f8dff", core: "#dffbff", rgb: "37,230,255", label: "기가차" },
  { stage: 4, main: "#c04bff", alt: "#ff3fd0", core: "#fff0ff", rgb: "192,75,255", label: "슈퍼차" },
  { stage: 5, main: "#ffb21a", alt: "#ff6a1a", core: "#fff6c8", rgb: "255,178,26", label: "메가차" },
  { stage: 6, main: "#ff2a1a", alt: "#ff7a1a", core: "#ffffff", rgb: "255,42,26", label: "울트라차" },
  { stage: 7, main: "#ff1a0a", alt: "#ffb21a", core: "#ffffff", rgb: "255,26,10", label: "하이퍼차" },
  /* beyond-max tiers (v5) */
  { stage: 8, main: "#b026ff", alt: "#ff2bd6", core: "#f6e6ff", rgb: "176,38,255", label: "오메가차" },
  { stage: 10, main: "#ffd24a", alt: "#ffffff", core: "#fffbe6", rgb: "255,210,74", label: "인피니티차" },
  { stage: 15, main: "#ff2a4a", alt: "#22e6ff", core: "#ffffff", rgb: "255,42,74", label: "갓차" },
];

export type StageTier = "base" | "omega" | "infinity" | "god";

/** Map any stage number to the palette entry it uses (8~9 → 8, 10~14 → 10, 15+ → 15). */
export function normalizeStage(stage: number): number {
  const s = Math.floor(Number.isFinite(stage) ? stage : 0);
  if (s <= 0) return 0;
  if (s <= 7) return s;
  if (s <= 9) return 8;
  if (s <= 14) return 10;
  return 15;
}

/** Combo count → stage number (same thresholds as the v5 tiers). */
export function stageForCombo(combo: number): number {
  const c = Math.floor(Number.isFinite(combo) ? combo : 0);
  if (c <= 0) return 0;
  if (c <= 7) return c;
  if (c <= 9) return 8;
  if (c <= 14) return 10;
  return 15;
}

export function tierOfStage(stage: number): StageTier {
  const s = normalizeStage(stage);
  if (s === 8) return "omega";
  if (s === 10) return "infinity";
  if (s === 15) return "god";
  return "base";
}

/** Beyond-max milestones: 8, 10, 12, 15, 20, 25, 30, … */
export function isMilestoneCombo(combo: number): boolean {
  return combo === 8 || combo === 10 || combo === 12 || combo === 15 || (combo > 15 && combo % 5 === 0);
}

/* 갓차 (15+): aurora prism neon cycle — crimson → cyan → gold → purple pulse */
const GOD_CYCLE = ["#ff2a4a", "#22e6ff", "#ffd24a", "#b44bff"];

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return `#${[r, g, bl].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

function godPalette(): StagePalette {
  const now = typeof performance !== "undefined" ? performance.now() : Date.now();
  const t = now / 1000;
  const phase = t * 1.15;
  const i = ((Math.floor(phase) % 4) + 4) % 4;
  const f = phase - Math.floor(phase);
  const a = GOD_CYCLE[i]!;
  const b = GOD_CYCLE[(i + 1) % 4]!;
  const c = GOD_CYCLE[(i + 2) % 4]!;
  const main = mixHex(a, b, f);
  const alt = mixHex(b, c, f);
  const [mr, mg, mb] = hexToRgb(main);
  return { stage: 15, main, alt, core: "#ffffff", rgb: `${mr},${mg},${mb}`, label: "갓차" };
}

const STAGE_LOOKUP = new Map<number, StagePalette>(STAGE_PALETTE.map((p) => [p.stage, p]));

export function stagePalette(stage: number): StagePalette {
  const s = normalizeStage(stage);
  if (s === 15) return godPalette();
  return STAGE_LOOKUP.get(s) ?? STAGE_PALETTE[0]!;
}

/* ------------------------------------------------------------------ */
/* v5 combo tuning (read by Sim, overridable for the 150-run simulation) */
/* ------------------------------------------------------------------ */

export type ComboTuning = {
  /** Combo window multiplier by bracket: 1~2, 3~4, 5~6, 7+. */
  timerMults: [number, number, number, number];
  /** Hard floor for the combo window (seconds). */
  timerFloor: number;
  /** Base near-miss window as a multiple of LANE_W (0.95 = v4). */
  grazeFactor: number;
  /** Near-miss window multiplier by combo bracket (tightens as combo grows). */
  grazeComboScale: [number, number, number, number];
  /** v4 behaviour switch: smash/tank/etc. also add combo (off in v5). */
  smashBuildsCombo: boolean;
  /** True: no combo growth while tank / sport / boost / stunt (invincible phases). */
  invincibleNoCombo: boolean;
  /** Max chance of a 2-lane wall once combo pressure is full. */
  wallChanceMax: number;
  /** Max chance of a staggered 3-lane slalom once combo pressure is full. */
  slalomChanceMax: number;
  /** Max relative traffic speed-up pressure from combo (trafficRel reduction). */
  speedPressureMax: number;
  /** Combo count that auto-starts fever (v4: 4, v5: 7 = 하이퍼차 reward). */
  feverArm: number;
  feverGainBase: number;
  feverGainTight: number;
  /* ---- v5 hard balance: invincible events, fuel economy, score/fever caps ---- */
  /** Multiplier on tank pickup spawn intervals (v4: 1, v5: 4 = 4× rarer). */
  tankGapMult: number;
  /** Multiplier on sport pickup spawn intervals (v4: 1, v5: 3.2× rarer). */
  sportGapMult: number;
  /** Hard cooldown (seconds) after the tank transformation ends (v4: 0, v5: 45). */
  tankCooldownSec: number;
  /** Hard cooldown (seconds) after the sport transformation ends (v4: 0, v5: 20). */
  sportCooldownSec: number;
  /** Tank duration in seconds (v4: 8.5, v5: 5.0). */
  tankTime: number;
  /** Sport dash duration in seconds (v4: 7, v5: 3.5). */
  sportTime: number;
  /** Fuel restored at a checkpoint (v4: 28, v5: 8). */
  checkpointFuel: number;
  /** Fuel restored by a fuel can (v4: 30, v5: 20). */
  fuelCanAmount: number;
  /** Chance a fuel can rolls in an open lane per spawn group (v4: 0.12, v5: 0.012). */
  fuelCanChance: number;
  /** Fuel burn = (burnBase + speed * burnSpeed) * burnMult * difficulty.fuelBurn (v4: 1.15 / 0.026). */
  burnBase: number;
  burnSpeed: number;
  /** Hard cap on the combo score multiplier (v4: 999 uncapped, v5: 8). */
  scoreComboCap: number;
  /** Hard cap on the total (combo × fever) score multiplier (v4: 999, v5: 10). */
  scoreFeverCap: number;
  /** Score multiplier while fever is active (v4: 2.5, v5: 2). */
  feverScoreMult: number;
  /** Multiplier on crash fuel damage (v4: 1, v5: 0.6 — crashes hurt but don't instantly drain the tank). */
  crashFuelScale: number;
  /** Fever duration hard cap in seconds (v4: 99, v5: 6 — no infinite fever). */
  feverMaxDur: number;
  /** True: one fever per combo streak (feverArm is exhausted until the streak breaks). */
  feverOnePerStreak: boolean;
};

export const COMBO_TUNING: ComboTuning = {
  timerMults: [1, 0.64, 0.4, 0.26],
  timerFloor: 0.4,
  grazeFactor: 0.95,
  grazeComboScale: [0.95, 0.88, 0.8, 0.72],
  smashBuildsCombo: false,
  invincibleNoCombo: true,
  wallChanceMax: 0.55,
  slalomChanceMax: 0.6,
  speedPressureMax: 0.1,
  feverArm: 7,
  feverGainBase: 12,
  feverGainTight: 12,
  tankGapMult: 4,
  sportGapMult: 3.2,
  tankCooldownSec: 45,
  sportCooldownSec: 20,
  tankTime: 5.0,
  sportTime: 3.5,
  checkpointFuel: 15,
  fuelCanAmount: 20,
  fuelCanChance: 0.016,
  burnBase: 1.0,
  burnSpeed: 0.022,
  crashFuelScale: 0.6,
  scoreComboCap: 8,
  scoreFeverCap: 10,
  feverScoreMult: 2,
  feverMaxDur: 6,
  feverOnePerStreak: true,
};

export function setComboTuning(patch: Partial<ComboTuning>) {
  Object.assign(COMBO_TUNING, patch);
}

export function resetComboTuning() {
  Object.assign(COMBO_TUNING, {
    timerMults: [1, 0.64, 0.4, 0.26],
    timerFloor: 0.4,
    grazeFactor: 0.95,
    grazeComboScale: [0.95, 0.88, 0.8, 0.72],
    smashBuildsCombo: false,
    invincibleNoCombo: true,
    wallChanceMax: 0.55,
    slalomChanceMax: 0.6,
    speedPressureMax: 0.1,
    feverArm: 7,
    feverGainBase: 12,
    feverGainTight: 12,
    tankGapMult: 4,
    sportGapMult: 3.2,
    tankCooldownSec: 45,
    sportCooldownSec: 20,
    tankTime: 5.0,
    sportTime: 3.5,
    checkpointFuel: 15,
    fuelCanAmount: 20,
    fuelCanChance: 0.016,
    burnBase: 1.0,
    burnSpeed: 0.022,
    crashFuelScale: 0.6,
    scoreComboCap: 8,
    scoreFeverCap: 10,
    feverScoreMult: 2,
    feverMaxDur: 6,
    feverOnePerStreak: true,
  } satisfies ComboTuning);
  COMBO_TUNING.timerMults = [1, 0.64, 0.4, 0.26];
  COMBO_TUNING.grazeComboScale = [0.95, 0.88, 0.8, 0.72];
}

export function comboBracket(combo: number): 0 | 1 | 2 | 3 {
  return combo <= 2 ? 0 : combo <= 4 ? 1 : combo <= 6 ? 2 : 3;
}

/** Combo window length for a given combo count + difficulty base time. */
export function comboTimerFor(combo: number, base: number): number {
  const c = Math.max(1, Math.floor(combo));
  const mult = COMBO_TUNING.timerMults[comboBracket(c)];
  return Math.max(COMBO_TUNING.timerFloor, base * mult);
}

