/**
 * 박서준 차차차 v5 — 150-run headless balance simulation (real Sim engine).
 *
 *   3 bots × 50 runs = 150 runs per tuning profile:
 *     Bot A — 초보 / 랜덤 반응 (3Hz, 180ms 반응 지연, 근처 장애물에만 확률적 회피)
 *     Bot B — 평균 유저 (10Hz, 220ms 지연, 24m 전방을 보고 안전한 인접 차선 선택)
 *     Bot C — 숙련 슬라롬 유저 (즉시 판단, 44m 전방, 근접 추월(그레이즈)을 스스로 설계)
 *
 *   Profiles: v4-baseline (튜닝 전, v4 룰 재현) → v5-draft (1차) → v5-final (2차, difficulty.ts 기본값)
 *
 *   Run:  node --import ./scripts/sim-loader.mjs scripts/sim-100-runs.ts
 *   Out:  /workspace/cha-shots-v5/sim-results.json  (or --out <path>)
 */
import { writeFileSync, mkdirSync } from "node:fs";
import path from "node:path";
import { Sim, LANE_W, LANES, isVehicleKind, type Actor } from "@/game/sim";
import { COMBO_TUNING, resetComboTuning, setComboTuning, type ComboTuning } from "@/game/difficulty";

/* ------------------------------------------------------------------ */
/* Deterministic RNG (mulberry32) — Math.random is swapped per run     */
/* ------------------------------------------------------------------ */

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const origRandom = Math.random;

/* ------------------------------------------------------------------ */
/* Tuning profiles                                                     */
/* ------------------------------------------------------------------ */

const OLD_EVENT_RULES = {
  tankGapMult: 1,
  sportGapMult: 1,
  tankCooldownSec: 0,
  sportCooldownSec: 0,
  tankTime: 8.5,
  sportTime: 7,
  checkpointFuel: 28,
  fuelCanAmount: 30,
  fuelCanChance: 0.12,
  burnBase: 1.15,
  burnSpeed: 0.026,
  crashFuelScale: 1,
  scoreComboCap: 999,
  scoreFeverCap: 999,
  feverScoreMult: 2.5,
  feverMaxDur: 99,
  feverOnePerStreak: false,
} as const;

const V4_BASELINE: ComboTuning = {
  timerMults: [1, 1, 1, 1],
  timerFloor: 0.95,
  grazeFactor: 0.95,
  grazeComboScale: [1, 1, 1, 1],
  smashBuildsCombo: true,
  invincibleNoCombo: false,
  wallChanceMax: 0,
  slalomChanceMax: 0,
  speedPressureMax: 0,
  feverArm: 4,
  feverGainBase: 14,
  feverGainTight: 14,
  ...OLD_EVENT_RULES,
};

/* v5 1차 초안: combo gates are already hard, but tank/fuel/score/fever rules are still the old v4 ones */
const V5_DRAFT: ComboTuning = {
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
  ...OLD_EVENT_RULES,
};

function applyTuning(t: ComboTuning) {
  resetComboTuning();
  setComboTuning({
    ...t,
    timerMults: [...t.timerMults] as ComboTuning["timerMults"],
    grazeComboScale: [...t.grazeComboScale] as ComboTuning["grazeComboScale"],
  });
}

/* ------------------------------------------------------------------ */
/* Bot helpers                                                         */
/* ------------------------------------------------------------------ */

type BotId = "A" | "B" | "C";
const BOT_LABEL: Record<BotId, string> = { A: "봇 A 초보/랜덤", B: "봇 B 평균 유저", C: "봇 C 숙련 슬라롬" };

/** Gap (metres) to the nearest solid ahead in `lane`; `look` when clear. */
function laneGap(s: Sim, lane: number, look: number, exclude: Actor | null = null): number {
  const lx = lane * LANE_W;
  let best = look;
  for (const a of s.actors) {
    if (a === exclude) continue;
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!(isVehicleKind(a.kind) || a.kind === "barrier")) continue;
    const ax = a.lane * LANE_W + a.mag;
    const halfW = a.kind === "truck" ? 1.62 : 1.3;
    if (Math.abs(ax - lx) > halfW) continue;
    if (a.z > 4 || a.z < -look - 2) continue;
    /* a car currently alongside (|z| ≤ 1.9) or just behind the tail (z ≤ 4) still blocks the lane */
    const gap = a.z >= -1.9 ? 0 : -a.z - 1.9;
    if (gap < best) best = gap;
  }
  return best;
}

/** True when a solid is currently alongside / within 3.6m ahead in this lane (unsafe to cross into right now). */
function laneBlockedNow(s: Sim, lane: number): boolean {
  const lx = lane * LANE_W;
  for (const a of s.actors) {
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!(isVehicleKind(a.kind) || a.kind === "barrier")) continue;
    const ax = a.lane * LANE_W + a.mag;
    if (Math.abs(ax - lx) > 1.3) continue;
    if (a.z > -3.6 && a.z < 3.2) return true;
  }
  return false;
}

/** Pick the reachable lane with the most room; returns the first step direction (0 = stay). */
function planLane(s: Sim, cur: number, look: number, maxSpan = 2, margin = 6): number {
  const gapNow = (l: number) => (laneBlockedNow(s, l) ? 0 : laneGap(s, l, look));
  let bestLane = cur;
  let bestG = gapNow(cur);
  for (let dist = 1; dist <= maxSpan; dist++) {
    for (const sign of [-1, 1]) {
      const l = cur + sign * dist;
      if (l < -2 || l > 2) continue;
      let pathClear = true;
      for (let k = 1; k < dist; k++) {
        if (laneBlockedNow(s, cur + sign * k)) pathClear = false;
      }
      if (!pathClear) continue;
      const g = gapNow(l);
      if (g > bestG + margin || (g > bestG && bestG < 14)) {
        bestG = g;
        bestLane = l;
      }
    }
  }
  return bestLane === cur ? 0 : Math.sign(bestLane - cur);
}

/** An adjacent vehicle that is just sliding past the player's rear (z ≈ 1.7…2.6) — safe to feint into. */
function passingAdjacent(s: Sim, lane: number): Actor | null {
  let best: Actor | null = null;
  for (const a of s.actors) {
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!isVehicleKind(a.kind)) continue;
    if (Math.abs(a.lane - lane) !== 1) continue;
    if (a.z < 1.6 || a.z > 2.62) continue;
    if (!best || a.z < best.z) best = a;
  }
  return best;
}

function nearestSolid(s: Sim, lane: number, look: number): Actor | null {
  const lx = lane * LANE_W;
  let best: Actor | null = null;
  let bestGap = look;
  for (const a of s.actors) {
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!(isVehicleKind(a.kind) || a.kind === "barrier")) continue;
    const ax = a.lane * LANE_W + a.mag;
    const halfW = a.kind === "truck" ? 1.62 : 1.3;
    if (Math.abs(ax - lx) > halfW) continue;
    if (a.z > 1.9 || a.z < -look - 2) continue;
    const gap = Math.max(0, -a.z - 1.9);
    if (gap < bestGap) {
      bestGap = gap;
      best = a;
    }
  }
  return best;
}

/** Does an adjacent vehicle pass by soon enough to graze while staying in `lane`? */
function grazeOpportunity(s: Sim, lane: number): boolean {
  for (const a of s.actors) {
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!isVehicleKind(a.kind)) continue;
    if (Math.abs(a.lane - lane) !== 1) continue;
    if (a.z > -1.6 || a.z < -22) continue;
    return true;
  }
  return false;
}

/** z (negative, nearer = larger) of a car in an adjacent lane of `lane` that we could graze. */
function adjacentCarZ(s: Sim, lane: number): number | null {
  let best: number | null = null;
  for (const a of s.actors) {
    if (!a.alive || a.fly > 0 || a.scored) continue;
    if (!isVehicleKind(a.kind)) continue;
    if (Math.abs(a.lane - lane) !== 1) continue;
    if (a.z > -1.2 || a.z < -48) continue;
    if (best === null || a.z > best) best = a.z;
  }
  return best;
}

type BotState = {
  nextThink: number;
  pendingDir: number;
  pendingAt: number;
  jumpReleaseAt: number;
  /** steered toward an adjacent car (스침) — direction + when to steer back */
  feintDir: number;
  feintBackAt: number;
  rnd: () => number;
};

function makeBot(id: BotId, rnd: () => number): BotState {
  return { nextThink: 0, pendingDir: 0, pendingAt: 0, jumpReleaseAt: 0, feintDir: 0, feintBackAt: 0, rnd };
}

function botStep(id: BotId, s: Sim, t: number, st: BotState) {
  const rnd = st.rnd;
  if (st.jumpReleaseAt > 0 && t >= st.jumpReleaseAt) {
    s.releaseJump();
    st.jumpReleaseAt = 0;
  }
  if (st.pendingDir !== 0 && t >= st.pendingAt) {
    s.nudge(st.pendingDir);
    st.pendingDir = 0;
  }
  /* finish a 스침 feint: steer back to the original lane */
  if (st.feintDir !== 0) {
    if (t >= st.feintBackAt) {
      s.nudge(-st.feintDir);
      st.feintDir = 0;
    }
    return;
  }
  if (t < st.nextThink) return;
  const cur = s.laneTarget;

  /* ---------------- Bot A: 초보 / 랜덤 반응 (3Hz, 0.16~0.28s 지연) ---------------- */
  if (id === "A") {
    st.nextThink = t + 0.28 + rnd() * 0.22;
    const g = laneGap(s, cur, 24);
    let dir = 0;
    if (g < 12) {
      if (rnd() < 0.6) dir = rnd() < 0.5 ? -1 : 1;
    } else if (rnd() < 0.14) {
      dir = rnd() < 0.5 ? -1 : 1;
    }
    if (dir !== 0 && (cur + dir < -2 || cur + dir > 2)) dir = -dir;
    if (dir !== 0 && st.pendingDir === 0) {
      st.pendingDir = dir;
      st.pendingAt = t + 0.16 + rnd() * 0.12;
    }
    if (g < 9 && s.grounded && s.stunt === null && rnd() < 0.3) {
      s.pressJump();
      st.jumpReleaseAt = t + 0.24;
    }
    if (s.turbo >= 4 && rnd() < 0.05) s.requestTurbo();
    return;
  }

  /* ---------------- Bot B: 평균 유저 (10Hz + 0.2s 지연, 60m 전방) ---------------- */
  if (id === "B") {
    st.nextThink = t + 0.095 + rnd() * 0.04;
    const look = 60;
    const gCur = laneGap(s, cur, look);
    let dir = 0;
    if (gCur < 30) dir = planLane(s, cur, look, 2, 7);
    if (dir !== 0 && st.pendingDir === 0) {
      st.pendingDir = dir;
      st.pendingAt = t + 0.18 + rnd() * 0.08;
    }
    /* 평균 유저: 콤보를 위해 가끔 옆차 바로 옆 차선으로 붙어 달린다 */
    if (dir === 0 && st.pendingDir === 0 && gCur >= 28 && !grazeOpportunity(s, cur) && s.combo >= 1 && s.tank <= 0 && s.sport <= 0 && s.boost <= 0 && s.stunt === null) {
      if (rnd() < 0.08) {
        for (const sd of [-1, 1]) {
          const l = cur + sd;
          if (l < -2 || l > 2) continue;
          if (laneBlockedNow(s, l) || laneGap(s, l, 60) < 28) continue;
          if (adjacentCarZ(s, l) !== null) {
            if (st.pendingDir === 0) {
              st.pendingDir = sd;
              st.pendingAt = t + 0.18 + rnd() * 0.08;
            }
            break;
          }
        }
      }
    }
    if (s.turbo >= 4 && gCur > 24 && s.boost <= 0 && rnd() < 0.2) s.requestTurbo();
    return;
  }

  /* ---------------- Bot C: 숙련 슬라롬 (20Hz 즉시, 120m 전방, 스침 설계) ---------------- */
  st.nextThink = t + 0.05;
  const look = 120;
  const gCur = laneGap(s, cur, look);
  if (gCur < 34) {
    const dir = planLane(s, cur, look, 2, 6);
    if (dir !== 0) s.nudge(dir);
    return;
  }
  const invincible = s.tank > 0 || s.sport > 0 || s.boost > 0 || s.stunt !== null;
  if (!invincible && !grazeOpportunity(s, cur) && gCur > 36) {
    let bestDir = 0;
    let bestZ = -999;
    for (const dir of [-1, 1]) {
      const l = cur + dir;
      if (l < -2 || l > 2) continue;
      if (laneBlockedNow(s, l) || laneGap(s, l, look) < 36) continue;
      const z = adjacentCarZ(s, l);
      if (z !== null && z > bestZ) {
        bestZ = z;
        bestDir = dir;
      }
    }
    if (bestDir !== 0) s.nudge(bestDir);
  }
  if (s.turbo >= 4 && s.combo === 0 && gCur > 38 && s.boost <= 0) s.requestTurbo();
}

/* ------------------------------------------------------------------ */
/* One run + one profile (150 runs)                                    */
/* ------------------------------------------------------------------ */

type RunResult = {
  bot: BotId;
  seed: number;
  time: number;
  score: number;
  distance: number;
  maxCombo: number;
  death: "crash" | "fuel" | "timeout";
  deadAirRatio: number;
  milestones: number;
  fevers: number;
  tanks: number;
  sports: number;
  tankUptimeRatio: number;
  feverUptimeRatio: number;
  endFuel: number;
  crashes: number;
  fuelCans: number;
  checkpoints: number;
  fuelBurned: number;
  fuelGained: number;
};

const DT = 1 / 60;
const MAX_TIME = 150;

function runOne(bot: BotId, seed: number): RunResult {
  Math.random = mulberry32(seed);
  const s = new Sim();
  s.start();
  const st = makeBot(bot, mulberry32(seed ^ 0x9e3779b9));
  let t = 0;
  let deadTime = 0;
  let lastEventT = 0;
  let prevSig = "";
  let fevers = 0;
  let prevFever = false;
  let prevMilestoneSeq = 0;
  let milestones = 0;
  let tankFrames = 0;
  let feverFrames = 0;
  let crashes = 0;
  let prevCrashShake = 0;
  const hist: string[] = [];
  let nextHist = 0;
  while (s.status === "play" && t < MAX_TIME) {
    botStep(bot, s, t, st);
    const fuelBefore = s.fuel;
    s.step(DT);
    t += DT;
    if (s.tank > 0) tankFrames += 1;
    if (s.fever) feverFrames += 1;
    if (process.env.SIM_TRACE === "1" && (bot === "B" || bot === "C") && t >= nextHist) {
      nextHist = t + 0.1;
      const around = s.actors.filter((a) => a.alive && !a.scored && (isVehicleKind(a.kind) || a.kind === "barrier") && Math.abs(a.z) < 25 && Math.abs(a.lane - s.laneTarget) <= 1).map((a) => `${a.kind[0]}L${a.lane} z${a.z.toFixed(1)}`).join(",");
      hist.push(`h t${t.toFixed(2)} x${s.x.toFixed(1)} tg${s.laneTarget} spd${s.speed.toFixed(0)} [${around}]`);
      if (hist.length > 80) hist.shift();
    }
    if (s.crashShake > 0.49 && prevCrashShake <= 0.49) {
      crashes += 1;
      if (process.env.SIM_TRACE === "1" && (bot === "B" || bot === "C") && crashes <= 2) {
        console.log("CRASH", bot, "t", t.toFixed(2), "lane", s.lane, "target", s.laneTarget, "x", s.x.toFixed(2), "spd", s.speed.toFixed(1), "combo", s.combo);
        console.log(hist.slice(-18).join("\n"));
      }
    }
    prevCrashShake = s.crashShake;
    if (process.env.SIM_TRACE === "1" && seed === 1000 + 131 * bot.charCodeAt(0)) {
      if (Math.floor(t / 5) !== Math.floor((t - DT) / 5)) {
        console.log("TRACE", bot, t.toFixed(0), "spd", s.speed.toFixed(1), "fuel", s.fuel.toFixed(1), "combo", s.combo, "cps", s.checkpoints, "cans", s.fuelCans, "crashes", crashes, "boost", s.boost.toFixed(1), "tank", s.tank.toFixed(1), "fever", s.fever);
      }
    }
    const sig = `${s.points}|${s.gold}|${s.passes}|${s.smash}|${s.combo}|${s.checkpoints}|${Math.round(s.tank)}|${Math.round(s.sport)}|${s.fever ? 1 : 0}|${s.fuel > fuelBefore + 0.5 ? 1 : 0}`;
    if (sig !== prevSig) {
      prevSig = sig;
      lastEventT = t;
    } else if (t - lastEventT > 1.2) {
      deadTime += DT;
    }
    if (s.fever && !prevFever) fevers += 1;
    prevFever = s.fever;
    if (s.milestoneSeq > prevMilestoneSeq) {
      milestones += s.milestoneSeq - prevMilestoneSeq;
      prevMilestoneSeq = s.milestoneSeq;
    }
  }
  const death: RunResult["death"] = s.status === "over" ? (s.deathByCrash ? "crash" : "fuel") : "timeout";
  return {
    bot,
    seed,
    time: t,
    score: s.scoreValue(),
    distance: s.distance,
    maxCombo: s.comboBest,
    death,
    deadAirRatio: t > 0 ? deadTime / t : 0,
    milestones,
    fevers,
    tanks: s.tankUses,
    sports: s.sportUses,
    tankUptimeRatio: t > 0 ? tankFrames * DT / t : 0,
    feverUptimeRatio: t > 0 ? feverFrames * DT / t : 0,
    endFuel: s.fuel,
    crashes,
    fuelCans: s.fuelCans,
    checkpoints: s.checkpoints,
    fuelBurned: s.fuelBurned,
    fuelGained: s.fuelGained,
  };
}

function mean(nums: number[]) {
  return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : 0;
}
function pct(n: number, d: number) {
  return d > 0 ? (n / d) * 100 : 0;
}
function round(v: number, digits = 1) {
  const m = 10 ** digits;
  return Math.round(v * m) / m;
}

function summarize(runs: RunResult[]) {
  const n = runs.length;
  const reach = (k: number) => pct(runs.filter((r) => r.maxCombo >= k).length, n);
  const deaths = { crash: 0, fuel: 0, timeout: 0 };
  for (const r of runs) deaths[r.death] += 1;
  const mat = (bot?: BotId) => {
    const list = bot ? runs.filter((r) => r.bot === bot) : runs;
    return {
      runs: list.length,
      avgSurvivalSec: round(mean(list.map((r) => r.time)), 1),
      avgScore: Math.round(mean(list.map((r) => r.score))),
      avgDistanceM: Math.round(mean(list.map((r) => r.distance))),
      avgMaxCombo: round(mean(list.map((r) => r.maxCombo)), 2),
      reach1: round(pct(list.filter((r) => r.maxCombo >= 1).length, list.length)),
      reach3: round(pct(list.filter((r) => r.maxCombo >= 3).length, list.length)),
      reach5: round(pct(list.filter((r) => r.maxCombo >= 5).length, list.length)),
      reach7: round(pct(list.filter((r) => r.maxCombo >= 7).length, list.length)),
      reach10: round(pct(list.filter((r) => r.maxCombo >= 10).length, list.length)),
      reach15: round(pct(list.filter((r) => r.maxCombo >= 15).length, list.length)),
      reach100: round(pct(list.filter((r) => r.maxCombo >= 100).length, list.length)),
      avgTanks: round(mean(list.map((r) => r.tanks)), 2),
      avgSports: round(mean(list.map((r) => r.sports)), 2),
      tankUptimePct: round(mean(list.map((r) => r.tankUptimeRatio * 100)), 1),
      feverUptimePct: round(mean(list.map((r) => r.feverUptimeRatio * 100)), 1),
      avgEndFuel: round(mean(list.map((r) => r.endFuel)), 1),
      highFuelEndPct: round(pct(list.filter((r) => r.endFuel >= 80).length, list.length)),
      avgCrashes: round(mean(list.map((r) => r.crashes)), 2),
      avgFuelCans: round(mean(list.map((r) => r.fuelCans)), 2),
      burnPerSec: round(mean(list.map((r) => r.fuelBurned / Math.max(1, r.time))), 2),
      gainPerSec: round(mean(list.map((r) => r.fuelGained / Math.max(1, r.time))), 2),
      avgCheckpoints: round(mean(list.map((r) => r.checkpoints)), 2),
      deathCrashPct: round(pct(list.filter((r) => r.death === "crash").length, list.length)),
      deathFuelPct: round(pct(list.filter((r) => r.death === "fuel").length, list.length)),
      timeoutPct: round(pct(list.filter((r) => r.death === "timeout").length, list.length)),
      deadAirPct: round(mean(list.map((r) => r.deadAirRatio * 100)), 1),
      avgMilestones: round(mean(list.map((r) => r.milestones)), 2),
      avgFevers: round(mean(list.map((r) => r.fevers)), 2),
    };
  };
  return { all: mat(), A: mat("A"), B: mat("B"), C: mat("C"), reach: { r1: round(reach(1)), r3: round(reach(3)), r5: round(reach(5)), r7: round(reach(7)), r10: round(reach(10)), r15: round(reach(15)), r100: round(pct(runs.filter((r) => r.maxCombo >= 100).length, n)) }, deaths };
}

function runProfile(name: string, tuning: ComboTuning, runsPerBot: number) {
  applyTuning(tuning);
  const runs: RunResult[] = [];
  for (const bot of ["A", "B", "C"] as BotId[]) {
    for (let i = 0; i < runsPerBot; i++) {
      runs.push(runOne(bot, 1000 + i * 7919 + bot.charCodeAt(0) * 131));
    }
  }
  Math.random = origRandom;
  return { name, tuning: { ...tuning, timerMults: [...tuning.timerMults], grazeComboScale: [...tuning.grazeComboScale] }, summary: summarize(runs), runs };
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

function arg(name: string, fallback: string) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}
const runsPerBot = Number(arg("--per-bot", "50"));
const outPath = arg("--out", "/workspace/cha-shots-v5/sim-results.json");
const only = arg("--only", "base,draft,final").split(",");
const tuneJson = arg("--tune", "");
if (tuneJson) {
  try {
    setComboTuning(JSON.parse(tuneJson));
  } catch {
    console.error("bad --tune json");
  }
}
/* snapshot the engine defaults BEFORE any profile run mutates COMBO_TUNING */
const FINAL_TUNING: ComboTuning = {
  ...COMBO_TUNING,
  timerMults: [...COMBO_TUNING.timerMults] as ComboTuning["timerMults"],
  grazeComboScale: [...COMBO_TUNING.grazeComboScale] as ComboTuning["grazeComboScale"],
};

const t0 = Date.now();
const baseline = only.includes("base") ? runProfile("v4-baseline (튜닝 전 · v4 룰 재현)", V4_BASELINE, runsPerBot) : null;
const draft = only.includes("draft") ? runProfile("v5-draft (1차 초안)", V5_DRAFT, runsPerBot) : null;
const final = only.includes("final") ? runProfile("v5-final (2차 재귀 튜닝)", FINAL_TUNING, runsPerBot) : null;
resetComboTuning();

const out = {
  generatedAt: new Date().toISOString(),
  engine: "src/game/sim.ts Sim (real rules: difficulty normal, traffic, fuel, collisions, combo timer, near-miss judging)",
  runsPerBot,
  totalRunsPerProfile: runsPerBot * 3,
  elapsedMs: Date.now() - t0,
  profiles: [baseline, draft, final].filter((p): p is NonNullable<typeof p> => p !== null).map((p) => ({ name: p.name, tuning: p.tuning, summary: p.summary })),
  // compact per-run rows (seed, bot, time, score, maxCombo, death) for the final profile
  finalRuns: (final ?? draft ?? baseline)?.runs.map((r) => ({ bot: r.bot, seed: r.seed, time: round(r.time, 1), score: r.score, maxCombo: r.maxCombo, death: r.death, deadAirPct: round(r.deadAirRatio * 100, 1) })),
};

mkdirSync(path.dirname(outPath), { recursive: true });

const line = (label: string, p: { name: string; summary: ReturnType<typeof summarize> }) => {
  const a = p.summary.all;
  const A = p.summary.A, B = p.summary.B, C = p.summary.C;
  console.log(`\n=== ${p.name} ===`);
  console.log(`ALL  runs=${a.runs} survival=${a.avgSurvivalSec}s score=${a.avgScore} maxCombo=${a.avgMaxCombo} deadAir=${a.deadAirPct}% crash/fuel=${a.deathCrashPct}/${a.deathFuelPct}%`);
  console.log(`reach 1/3/5/7/10/15 %: ${a.reach1} / ${a.reach3} / ${a.reach5} / ${a.reach7} / ${a.reach10} / ${a.reach15}`);
  for (const [id, m] of [["A", A], ["B", B], ["C", C]] as const) {
    console.log(`BOT ${id}: survival=${m.avgSurvivalSec}s score=${m.avgScore} maxCombo=${m.avgMaxCombo} reach 1/3/5/7/10/15/100 = ${m.reach1}/${m.reach3}/${m.reach5}/${m.reach7}/${m.reach10}/${m.reach15}/${m.reach100}% deadAir=${m.deadAirPct}% crash/fuel/timeout=${m.deathCrashPct}/${m.deathFuelPct}/${m.timeoutPct}% tanks=${m.avgTanks}(${m.tankUptimePct}%) feverUp=${m.feverUptimePct}% endFuel=${m.avgEndFuel} highFuelEnd=${m.highFuelEndPct}% crashes=${m.avgCrashes} cans=${m.avgFuelCans} cps=${m.avgCheckpoints} burn/s=${m.burnPerSec} gain/s=${m.gainPerSec} milestones=${m.avgMilestones}`);
  }
};
[baseline, draft, final].filter((p): p is NonNullable<typeof p> => p !== null).forEach((p) => line(p.name, p));

if (final) {
  const b = final.summary.B;
  const a = final.summary.all;
  const criteria = {
    avgMaxCombo_B_2_5_to_6: b.avgMaxCombo >= 2.5 && b.avgMaxCombo <= 6.0,
    reach7_B_10_to_25: b.reach7 >= 10 && b.reach7 <= 25,
    reach100_all_zero: a.reach100 === 0,
    highFuel_80pct_end_zero: a.highFuelEndPct === 0,
  };
  console.log("\n=== PASS CRITERIA (final profile) ===");
  console.log(JSON.stringify({ B_avgMaxCombo: b.avgMaxCombo, B_reach7: b.reach7, all_reach100: a.reach100, all_highFuelEndPct: a.highFuelEndPct, criteria }, null, 1));
  out.criteria = { B_avgMaxCombo: b.avgMaxCombo, B_reach7: b.reach7, all_reach100: a.reach100, all_highFuelEndPct: a.highFuelEndPct, ...criteria };
}
out.elapsedMs = Date.now() - t0;
writeFileSync(outPath, JSON.stringify(out, null, 2));
console.log(`\nSaved ${outPath} (${Date.now() - t0}ms)`);
