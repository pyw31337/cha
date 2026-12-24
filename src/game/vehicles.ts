import { create } from "zustand";

export type VehicleId = "gv80" | "sport" | "minivan" | "monster";

export type VehicleColor = {
  name: string;
  body: string;
  accent: string;
};

export type VehicleDef = {
  id: VehicleId;
  name: string;
  short: string;
  badge: string;
  unlock: number;
  colors: VehicleColor[];
};

/**
 * 100% original procedural vehicles.
 * `gv80` is the homage to dad's white GV80 and is always available.
 * The others unlock as the player gathers gold coins over all runs.
 */
export const VEHICLES: VehicleDef[] = [
  {
    id: "gv80",
    name: "아빠 차 GV80",
    short: "GV80",
    badge: "🤍",
    unlock: 0,
    colors: [
      { name: "화이트", body: "#f3f6f9", accent: "#c3ccd5" },
      { name: "블랙", body: "#1d2126", accent: "#3b424a" },
      { name: "네이비", body: "#27406f", accent: "#16233f" },
    ],
  },
  {
    id: "sport",
    name: "번개 스포츠카",
    short: "스포츠",
    badge: "⚡",
    unlock: 30,
    colors: [
      { name: "레드", body: "#e31b2b", accent: "#ffffff" },
      { name: "옐로", body: "#ffc81a", accent: "#1b1e22" },
      { name: "오렌지", body: "#ff6a1a", accent: "#ffffff" },
    ],
  },
  {
    id: "minivan",
    name: "패밀리 미니밴",
    short: "미니밴",
    badge: "🚌",
    unlock: 70,
    colors: [
      { name: "블루", body: "#2c7bf0", accent: "#f4f7fb" },
      { name: "민트", body: "#22c3a0", accent: "#f4f7fb" },
      { name: "실버", body: "#c7cfd6", accent: "#2b3036" },
    ],
  },
  {
    id: "monster",
    name: "괴물 몬스터",
    short: "몬스터",
    badge: "🔥",
    unlock: 120,
    colors: [
      { name: "옐로", body: "#ffd21a", accent: "#1b1e22" },
      { name: "레드", body: "#e5322c", accent: "#ffe14a" },
      { name: "퍼플", body: "#8b4dff", accent: "#ffe14a" },
    ],
  },
];

export function vehicleById(id: string): VehicleDef {
  return VEHICLES.find((v) => v.id === id) ?? VEHICLES[0];
}

const KEY = "chacha-garage-v1";

export type RunResult = {
  score: number;
  km: number;
  best: number;
  bestNew: boolean;
  passes: number;
  smash: number;
  gold: number;
  wallet: number;
  checkpoints: number;
  comboBest: number;
  vehicleId: VehicleId;
};

type Saved = {
  vehicleId: VehicleId;
  colorIdx: number;
  wallet: number;
  best: number;
  runs: number;
};

function defaultSaved(): Saved {
  return { vehicleId: "gv80", colorIdx: 0, wallet: 0, best: 0, runs: 0 };
}

function readLegacyBest() {
  if (typeof window === "undefined") return 0;
  try {
    return Number(localStorage.getItem("inkrush-best") || 0) || 0;
  } catch {
    return 0;
  }
}

function loadSaved(): Saved {
  const fallback: Saved = { vehicleId: "gv80", colorIdx: 0, wallet: 0, best: readLegacyBest(), runs: 0 };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Saved>;
    const vehicle = vehicleById(String(parsed.vehicleId ?? "gv80"));
    const colorIdx = Math.max(0, Math.min(vehicle.colors.length - 1, Math.floor(Number(parsed.colorIdx) || 0)));
    return {
      vehicleId: vehicle.id,
      colorIdx,
      wallet: Math.max(0, Math.floor(Number(parsed.wallet) || 0)),
      best: Math.max(0, Math.floor(Number(parsed.best) || fallback.best)),
      runs: Math.max(0, Math.floor(Number(parsed.runs) || 0)),
    };
  } catch {
    return fallback;
  }
}

function persist(saved: Saved) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(KEY, JSON.stringify(saved));
  } catch {
    /* ignore quota */
  }
}

type GarageState = Saved & {
  setVehicle: (id: VehicleId) => void;
  setColor: (idx: number) => void;
  addWallet: (n: number) => void;
  submitRun: (score: number) => boolean;
  reset: () => void;
};

export const useGarage = create<GarageState>((set, get) => ({
  ...defaultSaved(),
  setVehicle: (id) => {
    const cur = get();
    const vehicle = vehicleById(id);
    const next: Saved = {
      vehicleId: vehicle.id,
      colorIdx: Math.min(cur.colorIdx, vehicle.colors.length - 1),
      wallet: cur.wallet,
      best: cur.best,
      runs: cur.runs,
    };
    persist(next);
    set(next);
  },
  setColor: (idx) => {
    const cur = get();
    const vehicle = vehicleById(cur.vehicleId);
    const colorIdx = Math.max(0, Math.min(vehicle.colors.length - 1, idx));
    const next: Saved = { vehicleId: cur.vehicleId, colorIdx, wallet: cur.wallet, best: cur.best, runs: cur.runs };
    persist(next);
    set({ colorIdx });
  },
  addWallet: (n) => {
    const cur = get();
    const next: Saved = {
      vehicleId: cur.vehicleId,
      colorIdx: cur.colorIdx,
      wallet: cur.wallet + n,
      best: cur.best,
      runs: cur.runs,
    };
    persist(next);
    set({ wallet: next.wallet });
  },
  submitRun: (score) => {
    const cur = get();
    const bestNew = score > cur.best;
    const next: Saved = {
      vehicleId: cur.vehicleId,
      colorIdx: cur.colorIdx,
      wallet: cur.wallet,
      best: Math.max(cur.best, score),
      runs: cur.runs + 1,
    };
    persist(next);
    set({ best: next.best, runs: next.runs });
    return bestNew;
  },
  reset: () => {
    const next: Saved = { vehicleId: "gv80", colorIdx: 0, wallet: 0, best: 0, runs: 0 };
    persist(next);
    set(next);
  },
}));

let garageHydrated = false;

/**
 * Load the saved garage (wallet, best, selected vehicle) after mount.
 * Kept out of module init so the prerendered HTML and the first client
 * render match (no hydration mismatch).
 */
export function hydrateGarage() {
  if (garageHydrated || typeof window === "undefined") return;
  garageHydrated = true;
  useGarage.setState(loadSaved());
}

/** Snapshot helper usable outside React (sim). */
export function garageSnapshot() {
  return useGarage.getState();
}

/** Next locked vehicle and how many coins remain to unlock it. */
export function nextUnlock(wallet: number) {
  const locked = VEHICLES.filter((v) => v.unlock > wallet).sort((a, b) => a.unlock - b.unlock)[0];
  if (!locked) return null;
  return { vehicle: locked, remain: locked.unlock - wallet };
}
