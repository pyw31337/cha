import { create } from "zustand";
import type { RunResult } from "@/game/vehicles";

export type Phase = "menu" | "play" | "over";

export type Floater = {
  id: number;
  text: string;
  life: number;
  x: number;
  y: number;
  tone: "score" | "gold" | "fuel" | "turbo" | "air";
};

export type CalloutKind = "combo" | "cp" | "crash" | "turbo" | "smash" | "info" | "fever" | "tank" | "sport" | "stunt" | "milestone" | "break";

type HudState = {
  phase: Phase;
  score: number;
  best: number;
  fuel: number;
  combo: number;
  comboName: string;
  comboLeft: number;
  comboTimerMax: number;
  stage: number;
  darkMix: number;
  zeroMix: number;
  omegaMix: number;
  infinityMix: number;
  godMix: number;
  milestonePulse: number;
  milestoneSeq: number;
  difficulty: string;
  callout: string;
  calloutKind: CalloutKind;
  calloutId: number;
  km: number;
  gold: number;
  wallet: number;
  turbo: number;
  maxTurbo: number;
  speed: number;
  slip: boolean;
  boosting: boolean;
  fever: boolean;
  feverGauge: number;
  feverLeft: number;
  feverMax: number;
  tank: number;
  tankMax: number;
  cannonCool: number;
  sport: number;
  sportMax: number;
  stunt: string | null;
  stuntName: string;
  grounded: boolean;
  cpProgress: number;
  cpRemain: number;
  theme: number;
  checkpoints: number;
  passes: number;
  smash: number;
  /** v8: 즉각 피드백(히트 플래시·진동) 이벤트 */
  impactSeq: number;
  impactKind: string;
  result: RunResult | null;
  floaters: Floater[];
  set: (patch: Partial<Omit<HudState, "set">>) => void;
};

export const MAX_TURBO = 5;

export const useHud = create<HudState>((set) => ({
  phase: "menu",
  score: 0,
  best: 0,
  fuel: 100,
  combo: 0,
  comboName: "",
  comboLeft: 0,
  comboTimerMax: 2.3,
  stage: 0,
  darkMix: 0,
  zeroMix: 0,
  omegaMix: 0,
  infinityMix: 0,
  godMix: 0,
  milestonePulse: 0,
  milestoneSeq: 0,
  difficulty: "normal",
  callout: "",
  calloutKind: "info",
  calloutId: 0,
  km: 0,
  gold: 0,
  wallet: 0,
  turbo: 2,
  maxTurbo: MAX_TURBO,
  speed: 0,
  slip: false,
  boosting: false,
  fever: false,
  feverGauge: 0,
  feverLeft: 0,
  feverMax: 6,
  tank: 0,
  tankMax: 5,
  cannonCool: 0,
  sport: 0,
  sportMax: 3.5,
  stunt: null,
  stuntName: "",
  grounded: true,
  cpProgress: 0,
  cpRemain: 420,
  theme: 0,
  checkpoints: 0,
  passes: 0,
  smash: 0,
  impactSeq: 0,
  impactKind: "none",
  result: null,
  floaters: [],
  set: (patch) => set(patch),
}));
