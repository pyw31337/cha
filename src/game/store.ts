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

export type CalloutKind = "combo" | "cp" | "crash" | "turbo" | "smash" | "info";

type HudState = {
  phase: Phase;
  score: number;
  best: number;
  fuel: number;
  combo: number;
  comboName: string;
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
  theme: number;
  checkpoints: number;
  passes: number;
  smash: number;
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
  theme: 0,
  checkpoints: 0,
  passes: 0,
  smash: 0,
  result: null,
  floaters: [],
  set: (patch) => set(patch),
}));
