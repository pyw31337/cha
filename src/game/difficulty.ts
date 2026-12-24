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
/* Combo stage palette (0 = bright coast → 7 = zero zone / hyper)      */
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
];

export function stagePalette(stage: number): StagePalette {
  const s = Math.max(0, Math.min(7, Math.floor(stage)));
  return STAGE_PALETTE[s] ?? STAGE_PALETTE[0]!;
}
