import { create } from "zustand";

export type Phase = "menu" | "play" | "over";

export type Floater = {
  id: number;
  text: string;
  life: number;
  x: number;
};

type HudState = {
  phase: Phase;
  score: number;
  best: number;
  fuel: number;
  combo: number;
  speed: number;
  callout: string;
  km: number;
  gold: number;
  turbo: number;
  slip: boolean;
  boosting: boolean;
  goal: string;
  floaters: Floater[];
  set: (patch: Partial<Omit<HudState, "set">>) => void;
};

export const useHud = create<HudState>((set) => ({
  phase: "menu",
  score: 0,
  best: 0,
  fuel: 100,
  combo: 0,
  speed: 0,
  callout: "",
  km: 0,
  gold: 0,
  turbo: 2,
  slip: false,
  boosting: false,
  goal: "체크 1km",
  floaters: [],
  set: (patch) => set(patch),
}));
