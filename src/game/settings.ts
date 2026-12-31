import { DEFAULT_DIFFICULTY, isDifficultyId, type DifficultyId } from "@/game/difficulty";

export type GfxQuality = "auto" | "high" | "low";

export type Settings = {
  bgm: boolean;
  sfx: boolean;
  voice: boolean;
  bgmVol: number;
  sfxVol: number;
  voiceVol: number;
  muted: boolean;
  difficulty: DifficultyId;
  /** 8대 그래픽 효과 품질: auto(기기 자동) / high(높음) / low(낮음) */
  gfx: GfxQuality;
};

function isGfxQuality(v: unknown): v is GfxQuality {
  return v === "auto" || v === "high" || v === "low";
}

const KEY = "chacha-settings-v2";
const fallback: Settings = {
  bgm: true,
  sfx: true,
  voice: true,
  bgmVol: 0.6,
  sfxVol: 0.9,
  voiceVol: 0.75,
  muted: false,
  difficulty: DEFAULT_DIFFICULTY,
  gfx: "auto",
};

function load(): Settings {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<Settings>;
      return {
        bgm: parsed.bgm !== false,
        sfx: parsed.sfx !== false,
        voice: parsed.voice !== false,
        bgmVol: clamp(parsed.bgmVol, fallback.bgmVol),
        sfxVol: clamp(parsed.sfxVol, fallback.sfxVol),
        voiceVol: clamp(parsed.voiceVol, fallback.voiceVol),
        muted: parsed.muted === true,
        difficulty: isDifficultyId(parsed.difficulty) ? parsed.difficulty : DEFAULT_DIFFICULTY,
        gfx: isGfxQuality(parsed.gfx) ? parsed.gfx : "auto",
      };
    }
    // Migrate the single-sound settings of the old 2D build.
    const legacy = localStorage.getItem("chacha-settings");
    if (legacy) {
      const parsed = JSON.parse(legacy) as Partial<Settings>;
      return {
        ...fallback,
        bgm: parsed.bgm !== false,
        sfx: parsed.sfx !== false,
        bgmVol: clamp(parsed.bgmVol, fallback.bgmVol),
        sfxVol: clamp(parsed.sfxVol, fallback.sfxVol),
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function clamp(value: unknown, fallbackValue: number) {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallbackValue;
  return Math.max(0, Math.min(1, n));
}

let current: Settings = { ...fallback };
let hydrated = false;
const listeners = new Set<(settings: Settings) => void>();

/** Read persisted settings after mount (keeps SSR and first client render identical). */
export function hydrateSettings() {
  if (hydrated || typeof window === "undefined") return;
  hydrated = true;
  current = load();
  listeners.forEach((listener) => listener(current));
}

export function getSettings() {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
  hydrateSettings();
  current = { ...current, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  listeners.forEach((listener) => listener(current));
}

export function subscribeSettings(listener: (settings: Settings) => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
