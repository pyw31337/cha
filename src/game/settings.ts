export type Settings = {
  bgm: boolean;
  sfx: boolean;
  bgmVol: number;
  sfxVol: number;
};

const KEY = "chacha-settings";
const fallback: Settings = { bgm: true, sfx: true, bgmVol: 0.7, sfxVol: 0.8 };

function load(): Settings {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    return {
      bgm: parsed.bgm !== false,
      sfx: parsed.sfx !== false,
      bgmVol: clamp(parsed.bgmVol, 0.7),
      sfxVol: clamp(parsed.sfxVol, 0.8),
    };
  } catch {
    return fallback;
  }
}

function clamp(value: unknown, fallbackValue: number) {
  const n = typeof value === "number" ? value : fallbackValue;
  return Math.max(0, Math.min(1, n));
}

let current = load();
const listeners = new Set<(settings: Settings) => void>();

export function getSettings() {
  return current;
}

export function updateSettings(patch: Partial<Settings>) {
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
  return () => listeners.delete(listener);
}
