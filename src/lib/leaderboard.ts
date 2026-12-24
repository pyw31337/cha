/* ------------------------------------------------------------------ */
/* Cross-device leaderboard client (REST + localStorage fallback)      */
/* ------------------------------------------------------------------ */
/*
 * Remote contract (Cloudflare Worker + D1 — see cha-leaderboard-worker/):
 *   GET  {base}/scores?limit=20        -> [{ id, name, score, distance, maxCombo, date }]
 *   POST {base}/scores  body: { name, score, distance, maxCombo, date }
 *                                       -> { entry: {...}, rank: number }
 *
 * Set VITE_LEADERBOARD_API at build time to point at your worker URL.
 * When the API is unreachable (offline / not deployed yet) every score is
 * kept in localStorage and merged with any remote rows when available.
 */

export type LeaderboardEntry = {
  id: string;
  name: string;
  score: number;
  /** Distance driven in metres. */
  distance: number;
  maxCombo: number;
  /** ISO timestamp string. */
  date: string;
  local?: boolean;
};

export type LeaderboardResult = {
  entries: LeaderboardEntry[];
  remoteOk: boolean;
  updatedAt: number;
};

export type SubmitScoreInput = {
  name: string;
  score: number;
  distance: number;
  maxCombo: number;
  date?: string;
};

export const DEFAULT_NICKNAME = "박서준";
export const NICKNAME_PRESETS = ["박서준", "아빠", "엄마"] as const;

/** Build-time override first, then the default worker URL. */
export const LEADERBOARD_API_URL =
  ((import.meta.env?.VITE_LEADERBOARD_API as string | undefined) || "").trim().replace(/\/+$/, "") ||
  "https://cha-leaderboard.pyw31337.workers.dev";

const NICK_KEY = "chacha-nickname-v1";
const LOCAL_KEY = "chacha-leaderboard-local-v1";
const MAX_LOCAL = 100;
const FETCH_TIMEOUT_MS = 4500;

const canStore = () => typeof window !== "undefined" && typeof window.localStorage !== "undefined";

export function sanitizeNickname(raw: string): string {
  const cleaned = String(raw ?? "")
    .replace(/[\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12);
  return cleaned || DEFAULT_NICKNAME;
}

export function getNickname(): string {
  if (!canStore()) return DEFAULT_NICKNAME;
  try {
    const stored = localStorage.getItem(NICK_KEY);
    return stored ? sanitizeNickname(stored) : DEFAULT_NICKNAME;
  } catch {
    return DEFAULT_NICKNAME;
  }
}

export function setNickname(name: string): string {
  const clean = sanitizeNickname(name);
  if (canStore()) {
    try {
      localStorage.setItem(NICK_KEY, clean);
    } catch {
      /* ignore quota */
    }
  }
  return clean;
}

function toNumber(value: unknown, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function toIsoDate(value: unknown): string {
  if (typeof value === "string" && value) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const ms = value < 1e12 ? value * 1000 : value;
    return new Date(ms).toISOString();
  }
  return new Date().toISOString();
}

export function normalizeEntry(raw: unknown, forceLocal = false): LeaderboardEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const row = raw as Record<string, unknown>;
  const name = sanitizeNickname(String(row.name ?? ""));
  const score = Math.max(0, Math.round(toNumber(row.score)));
  if (!Number.isFinite(score)) return null;
  return {
    id: String(row.id ?? `local-${score}-${name}`),
    name,
    score,
    distance: Math.max(0, Math.round(toNumber(row.distance))),
    maxCombo: Math.max(0, Math.round(toNumber(row.maxCombo ?? row.max_combo ?? row.combo))),
    date: toIsoDate(row.date ?? row.created_at ?? row.createdAt),
    local: forceLocal || Boolean(row.local),
  };
}

function entryKey(e: LeaderboardEntry) {
  return `${e.name.toLocaleLowerCase()}|${e.score}|${e.date.slice(0, 19)}|${e.distance}|${e.maxCombo}`;
}

function readLocalEntries(): LeaderboardEntry[] {
  if (!canStore()) return [];
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((row) => normalizeEntry(row, true))
      .filter((row): row is LeaderboardEntry => Boolean(row))
      .sort((a, b) => b.score - a.score || Date.parse(b.date) - Date.parse(a.date));
  } catch {
    return [];
  }
}

function writeLocalEntries(list: LeaderboardEntry[]) {
  if (!canStore()) return;
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(list.slice(0, MAX_LOCAL)));
  } catch {
    /* ignore quota */
  }
}

/** Merge remote + local rows, de-duplicate and sort by score. */
export function mergeLeaderboard(remote: LeaderboardEntry[], local: LeaderboardEntry[], limit = 20): LeaderboardEntry[] {
  const seen = new Map<string, LeaderboardEntry>();
  for (const row of [...remote, ...local]) {
    const key = entryKey(row);
    const existing = seen.get(key);
    if (!existing) {
      seen.set(key, { ...row, local: row.local && !remote.length ? true : row.local });
      continue;
    }
    // prefer the remote row (has server id) but keep local flag off
    if (existing.local && !row.local) seen.set(key, row);
  }
  return [...seen.values()]
    .sort((a, b) => b.score - a.score || Date.parse(a.date) - Date.parse(b.date))
    .slice(0, Math.max(1, limit));
}

export function rankOf(entries: LeaderboardEntry[], target: LeaderboardEntry): number {
  const key = entryKey(target);
  const idx = entries.findIndex((e) => entryKey(e) === key);
  return idx >= 0 ? idx + 1 : 0;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = FETCH_TIMEOUT_MS): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        ...(init.body ? { "Content-Type": "application/json" } : {}),
        ...(init.headers ?? {}),
      },
    });
  } finally {
    clearTimeout(timer);
  }
}

function parseScoresPayload(payload: unknown): unknown[] {
  if (Array.isArray(payload)) return payload;
  if (payload && typeof payload === "object") {
    const obj = payload as Record<string, unknown>;
    for (const key of ["scores", "entries", "results", "rows", "data"]) {
      if (Array.isArray(obj[key])) return obj[key] as unknown[];
    }
  }
  return [];
}

/** GET /scores?limit=N (returns [] when offline or not deployed yet). */
export async function fetchRemoteScores(limit = 20): Promise<LeaderboardEntry[]> {
  try {
    const res = await fetchWithTimeout(`${LEADERBOARD_API_URL}/scores?limit=${Math.max(1, Math.min(100, limit))}`);
    if (!res.ok) return [];
    const payload = await res.json();
    return parseScoresPayload(payload)
      .map((row) => normalizeEntry(row))
      .filter((row): row is LeaderboardEntry => Boolean(row))
      .sort((a, b) => b.score - a.score || Date.parse(b.date) - Date.parse(a.date));
  } catch {
    return [];
  }
}

/** Merged top list (remote when reachable + local history). */
export async function loadLeaderboard(limit = 20): Promise<LeaderboardResult> {
  const local = readLocalEntries();
  let remote: LeaderboardEntry[] = [];
  let remoteOk = false;
  try {
    const res = await fetchWithTimeout(`${LEADERBOARD_API_URL}/scores?limit=${Math.max(1, Math.min(100, limit))}`);
    if (res.ok) {
      const payload = await res.json();
      remote = parseScoresPayload(payload)
        .map((row) => normalizeEntry(row))
        .filter((row): row is LeaderboardEntry => Boolean(row));
      remoteOk = true;
    }
  } catch {
    remoteOk = false;
  }
  return {
    entries: mergeLeaderboard(remote, local, limit),
    remoteOk,
    updatedAt: Date.now(),
  };
}

/**
 * Save a run locally right away, then push it to the shared REST API when
 * available. Always resolves with the merged board + this run's rank.
 */
export async function submitScore(input: SubmitScoreInput): Promise<{
  entry: LeaderboardEntry;
  entries: LeaderboardEntry[];
  rank: number;
  remoteOk: boolean;
}> {
  const base: LeaderboardEntry = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name: sanitizeNickname(input.name),
    score: Math.max(0, Math.round(toNumber(input.score))),
    distance: Math.max(0, Math.round(toNumber(input.distance))),
    maxCombo: Math.max(0, Math.round(toNumber(input.maxCombo))),
    date: toIsoDate(input.date ?? new Date().toISOString()),
    local: true,
  };

  // 1) local-first save (always persists, even offline)
  const localList = readLocalEntries();
  localList.push(base);
  localList.sort((a, b) => b.score - a.score || Date.parse(b.date) - Date.parse(a.date));
  writeLocalEntries(localList);

  // 2) remote submit
  let remoteOk = false;
  let saved: LeaderboardEntry = base;
  let remote: LeaderboardEntry[] = [];
  try {
    const res = await fetchWithTimeout(`${LEADERBOARD_API_URL}/scores`, {
      method: "POST",
      body: JSON.stringify({
        name: base.name,
        score: base.score,
        distance: base.distance,
        maxCombo: base.maxCombo,
        date: base.date,
      }),
    });
    if (res.ok) {
      remoteOk = true;
      const payload = (await res.json().catch(() => null)) as unknown;
      const obj = payload && typeof payload === "object" ? (payload as Record<string, unknown>) : null;
      const rawEntry = obj?.entry ?? obj?.score ?? obj;
      const parsed = normalizeEntry(rawEntry);
      if (parsed) {
        saved = { ...parsed, local: false };
        // keep local copy in sync with the server id
        const idx = localList.findIndex((e) => entryKey(e) === entryKey(base));
        if (idx >= 0) localList[idx] = { ...base, ...saved, local: true };
        writeLocalEntries(localList);
      }
    }
  } catch {
    remoteOk = false;
  }

  // 3) refresh merged list for rank
  if (remoteOk) {
    try {
      const res = await fetchWithTimeout(`${LEADERBOARD_API_URL}/scores?limit=50`);
      if (res.ok) {
        const payload = await res.json();
        remote = parseScoresPayload(payload)
          .map((row) => normalizeEntry(row))
          .filter((row): row is LeaderboardEntry => Boolean(row));
      }
    } catch {
      remote = [];
    }
  }
  const entries = mergeLeaderboard(remote, readLocalEntries(), 20);
  const rank = rankOf(entries, saved) || rankOf(entries, base);
  return { entry: saved, entries, rank, remoteOk };
}

export function formatDistance(metres: number): string {
  const km = metres / 1000;
  return km >= 10 ? `${Math.round(km)} km` : `${km.toFixed(2)} km`;
}

export function formatBoardDate(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${mm}.${dd}`;
}
