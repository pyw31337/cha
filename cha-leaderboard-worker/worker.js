/*
 * cha-leaderboard — Cloudflare Worker + D1 REST API for 박서준 차차차
 *
 *   GET   /scores?limit=20[&units=m]   -> [{ id, name, score, distance, maxCombo, date }]
 *   POST  /scores                      -> { entry: {...}, rank: number }
 *         body: { name, score, distance, maxCombo, date, distanceUnit? }
 *   PATCH /scores/:id                  -> { entry: {...}, rank: number }
 *         body: { name }   (rename a saved run in place — the result screen 저장 button)
 *   GET   /health                      -> { ok: true }
 *
 * Distance units: builds up to v6 posted the simulation distance (1 km = 320
 * units) and the board printed it as metres. Rows store `distance_unit`
 * ('sim' = legacy km×320, 'm' = metres). `GET ?units=m` converts legacy rows
 * to metres; clients that omit the parameter keep the old raw behaviour.
 *
 * Deploy:
 *   wrangler d1 execute cha-leaderboard --file=schema.sql --remote     (fresh DB)
 *   wrangler d1 execute cha-leaderboard --file=migrations/0001_distance_unit.sql --remote   (existing DB)
 *   wrangler deploy
 *
 * Then set VITE_LEADERBOARD_API to the worker URL when building the game,
 * or edit LEADERBOARD_API_URL in src/lib/leaderboard.ts.
 */

const SIM_UNITS_PER_KM = 320;

const ALLOWED_ORIGINS = [
  "https://pyw31337.github.io",
  "http://localhost:5173",
  "http://localhost:8080",
  "http://127.0.0.1:8080",
];

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "";
  const allow =
    ALLOWED_ORIGINS.includes(origin) || origin.startsWith("http://localhost") || origin.startsWith("http://127.0.0.1")
      ? origin
      : ALLOWED_ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

function json(data, status, request) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...corsHeaders(request),
    },
  });
}

function sanitizeName(raw) {
  const name = String(raw ?? "")
    .replace(/[\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 12);
  return name || "박서준";
}

function toInt(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.trunc(n) : fallback;
}

function toIsoDate(value) {
  const parsed = Date.parse(String(value ?? ""));
  if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  return new Date().toISOString();
}

function toMetres(distance, unit) {
  const d = Math.max(0, Number(distance) || 0);
  return unit === "m" ? Math.round(d) : Math.round((d * 1000) / SIM_UNITS_PER_KM);
}

function rowToEntry(row, metres = false) {
  const unit = row.distance_unit || "sim";
  return {
    id: row.id,
    name: row.name,
    score: row.score,
    distance: metres ? toMetres(row.distance, unit) : row.distance,
    maxCombo: row.max_combo,
    date: row.date,
  };
}

const COLS = "id, name, score, distance, distance_unit, max_combo, date";

async function rankFor(env, score) {
  const ahead = await env.DB.prepare("SELECT COUNT(*) AS n FROM scores WHERE score > ?").bind(score).first();
  return 1 + (ahead?.n ?? 0);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, "") || "/";

    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders(request) });
    }

    if (!env.DB) {
      return json({ error: "D1 binding DB is not configured" }, 500, request);
    }

    if (request.method === "GET" && path === "/health") {
      return json({ ok: true }, 200, request);
    }

    if (request.method === "GET" && path === "/scores") {
      const limit = Math.max(1, Math.min(100, toInt(url.searchParams.get("limit"), 20)));
      const metres = url.searchParams.get("units") === "m";
      const { results } = await env.DB.prepare(`SELECT ${COLS} FROM scores ORDER BY score DESC, date ASC LIMIT ?`)
        .bind(limit)
        .all();
      return json((results || []).map((row) => rowToEntry(row, metres)), 200, request);
    }

    if (request.method === "POST" && path === "/scores") {
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid JSON body" }, 400, request);
      }
      const name = sanitizeName(body?.name);
      const score = Math.max(0, Math.min(1_000_000_000, toInt(body?.score, -1)));
      /* new clients send metres with distanceUnit:"m"; older ones send the sim's km×320 units */
      const unit = body?.distanceUnit === "m" ? "m" : "sim";
      const distance = Math.max(0, Math.min(10_000_000, toInt(body?.distance, 0)));
      const maxCombo = Math.max(0, Math.min(999, toInt(body?.maxCombo, 0)));
      const date = toIsoDate(body?.date);
      if (score < 0) return json({ error: "score is required" }, 400, request);

      const inserted = await env.DB.prepare(
        `INSERT INTO scores (name, score, distance, distance_unit, max_combo, date) VALUES (?, ?, ?, ?, ?, ?) RETURNING ${COLS}`,
      )
        .bind(name, score, distance, unit, maxCombo, date)
        .first();

      const entry = inserted
        ? rowToEntry(inserted, unit === "m")
        : { id: null, name, score, distance, maxCombo, date };
      const rank = await rankFor(env, score);
      return json({ entry, rank }, 201, request);
    }

    /* PATCH /scores/:id { name } — save the finished run under a new nickname */
    const scoreMatch = path.match(/^\/scores\/(\d+)$/);
    if (request.method === "PATCH" && scoreMatch) {
      const id = Number(scoreMatch[1]);
      let body;
      try {
        body = await request.json();
      } catch {
        return json({ error: "invalid JSON body" }, 400, request);
      }
      if (typeof body?.name !== "string" || !body.name.trim()) {
        return json({ error: "name is required" }, 400, request);
      }
      const name = sanitizeName(body.name);
      const updated = await env.DB.prepare(`UPDATE scores SET name = ? WHERE id = ? RETURNING ${COLS}`)
        .bind(name, id)
        .first();
      if (!updated) return json({ error: "score not found" }, 404, request);
      const rank = await rankFor(env, updated.score);
      return json({ entry: rowToEntry(updated, true), rank }, 200, request);
    }

    return json({ error: "not found" }, 404, request);
  },
};
