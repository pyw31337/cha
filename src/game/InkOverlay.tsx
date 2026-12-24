import { useEffect, useRef } from "react";
import { sim, type FxEvent, type FxKind } from "@/game/sim";

type Splat = {
  born: number;
  life: number;
  power: number;
  color: string;
  accent: string;
  kind: FxKind;
  ax: number;
  ay: number;
  ring: boolean;
  seed: number;
  scale: number;
};

function mulberry32(a: number) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function paletteFor(color: number): { main: string; accent: string } {
  switch (color) {
    case 1:
      return { main: "255,122,26", accent: "18,18,24" };
    case 2:
      return { main: "255,225,74", accent: "18,18,24" };
    case 8:
      return { main: "18,18,24", accent: "255,225,74" };
    case 9:
      return { main: "255,59,26", accent: "18,18,24" };
    case 10:
      return { main: "255,47,160", accent: "255,225,74" };
    case 11:
      return { main: "57,230,255", accent: "18,18,24" };
    default:
      return { main: "18,18,24", accent: "255,140,30" };
  }
}

function makeSplats(ev: FxEvent, now: number, out: Splat[]) {
  const p = ev.power;
  const pal = paletteFor(ev.color);
  const side = ev.x >= 0 ? 1 : -1;
  const push = (ax: number, ay: number, power: number, life: number, scale: number, ring: boolean, color: string, accent: string) => {
    out.push({
      born: now,
      life,
      power,
      color,
      accent,
      kind: ev.kind,
      ax,
      ay,
      ring,
      seed: Math.floor(Math.random() * 1e9),
      scale,
    });
  };

  /* v3 restraint: small combo/graze hits and utility events no longer splatter the screen —
     only major beats get one compact, low-alpha ink accent near the car */
  if (ev.kind === "checkpoint" || ev.kind === "turbo" || ev.kind === "cannon" || ev.kind === "land") return;
  if ((ev.kind === "graze" || ev.kind === "combo") && p < 0.62) return;

  if (ev.kind === "fever" || ev.kind === "tank" || ev.kind === "stunt" || ev.kind === "sport") {
    const isCyan = ev.kind === "stunt" || ev.kind === "sport";
    push(0.5, isCyan ? 0.56 : 0.62, p * 0.6, 0.45, 0.5, true, isCyan ? "57,230,255" : pal.main, pal.accent);
    return;
  }

  const ay = 0.66 + (Math.random() - 0.5) * 0.04;
  const ax = 0.5 + ev.x * 0.06;
  const ring = ev.kind === "crash" || ev.kind === "explode";
  push(ax, ay, Math.min(1.4, p), ev.kind === "crash" ? 0.42 : 0.32 + p * 0.04, 0.42 + Math.min(0.18, p * 0.1), ring, pal.main, pal.accent);
  if (p >= 1.3) {
    push(side > 0 ? 0.98 : 0.02, 0.34, p * 0.3, 0.36, 0.36, false, pal.accent === "18,18,24" ? "18,18,24" : pal.accent, pal.main);
  }
}

function drawSplat(g: CanvasRenderingContext2D, s: Splat, now: number, w: number, h: number) {
  const age = (now - s.born) / s.life;
  if (age >= 1) return;
  const pop = age < 0.12 ? age / 0.12 : 1;
  const fade = Math.pow(1 - age, 2.0);
  const alpha = Math.min(0.52, fade * (0.2 + 0.12 * Math.min(1.6, s.power)));
  const minDim = Math.min(w, h);
  const R = minDim * (0.018 + 0.024 * Math.min(1.8, s.power)) * (0.55 + 0.45 * pop) * (1 + age * 0.18) * s.scale;
  const cx = s.ax * w;
  const cy = s.ay * h;
  const rnd = mulberry32(s.seed);

  g.save();
  g.translate(cx, cy);

  /* expanding shockwave ring */
  if (s.ring) {
    const rr = R * (0.8 + age * 3.0);
    g.strokeStyle = `rgba(${s.color},${alpha * 0.8})`;
    g.lineWidth = Math.max(1.5, R * 0.1 * (1 - age));
    g.beginPath();
    g.arc(0, 0, rr, 0, Math.PI * 2);
    g.stroke();
    g.strokeStyle = `rgba(18,18,24,${alpha * 0.55})`;
    g.lineWidth = Math.max(1.2, R * 0.055 * (1 - age));
    g.beginPath();
    g.arc(0, 0, rr * 1.09, 0, Math.PI * 2);
    g.stroke();
  }

  /* ink crack lines (crash / explode) */
  if (s.kind === "crash" || s.kind === "explode") {
    g.strokeStyle = `rgba(18,18,24,${alpha * 0.9})`;
    g.lineCap = "round";
    const cracks = s.kind === "crash" ? 8 : 5;
    for (let i = 0; i < cracks; i++) {
      const ang = (i / cracks) * Math.PI * 2 + rnd() * 0.5;
      const len = R * (0.9 + rnd() * 1.5) * (0.5 + age);
      g.lineWidth = (2 + rnd() * 3.5) * (1 - age * 0.6);
      g.beginPath();
      g.moveTo(Math.cos(ang) * R * 0.2, Math.sin(ang) * R * 0.2);
      g.lineTo(Math.cos(ang + 0.24) * len * 0.55, Math.sin(ang + 0.24) * len * 0.55);
      g.lineTo(Math.cos(ang) * len, Math.sin(ang) * len);
      g.stroke();
    }
  }

  /* main ragged ink blob */
  const pts = 14;
  g.fillStyle = `rgba(${s.color},${alpha})`;
  g.beginPath();
  for (let i = 0; i <= pts; i++) {
    const ang = (i / pts) * Math.PI * 2;
    const rr = R * (0.42 + rnd() * 0.58);
    const x = Math.cos(ang) * rr;
    const y = Math.sin(ang) * rr;
    if (i === 0) g.moveTo(x, y);
    else g.lineTo(x, y);
  }
  g.closePath();
  g.fill();

  /* accent splash layer */
  g.fillStyle = `rgba(${s.accent},${alpha * 0.85})`;
  for (let i = 0; i < 3; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = R * (0.45 + rnd() * 0.5);
    const r = R * (0.09 + rnd() * 0.1);
    g.beginPath();
    g.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, r * 1.6, r * 0.8, ang, 0, Math.PI * 2);
    g.fill();
  }

  /* droplets + brush streaks flying outward */
  const drops = 4 + Math.round(Math.min(1.5, s.power) * 4);
  g.fillStyle = `rgba(${s.color},${alpha * 0.9})`;
  for (let i = 0; i < drops; i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = R * (1.05 + rnd() * 0.85);
    const r = R * (0.05 + rnd() * 0.1);
    g.beginPath();
    g.ellipse(Math.cos(ang) * dist, Math.sin(ang) * dist, r * (1 + rnd() * 1.6), r, ang, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = `rgba(18,18,24,${alpha * 0.8})`;
  for (let i = 0; i < 2 + Math.round(s.power * 2); i++) {
    const ang = rnd() * Math.PI * 2;
    const dist = R * (0.95 + rnd() * 0.9);
    const r = R * (0.05 + rnd() * 0.09);
    g.beginPath();
    g.arc(Math.cos(ang) * dist, Math.sin(ang) * dist, r, 0, Math.PI * 2);
    g.fill();
  }

  g.restore();
}

function drawFever(g: CanvasRenderingContext2D, t: number, w: number, h: number, mix: number) {
  if (mix <= 0.02) return;
  const n = 14;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const x = (i + 0.5) * bw;
    const wob = Math.sin(t * 9 + i * 1.7) * 0.5 + 0.5;
    const fh = (18 + 46 * wob) * mix * (0.65 + 0.35 * Math.abs(Math.sin(i * 2.3 + 1)));
    const grad = g.createLinearGradient(0, h, 0, h - fh);
    grad.addColorStop(0, `rgba(255,90,20,${0.34 * mix})`);
    grad.addColorStop(0.45, `rgba(255,170,40,${0.22 * mix})`);
    grad.addColorStop(1, "rgba(255,225,80,0)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(x - bw * 0.78, h + 2);
    g.quadraticCurveTo(x - bw * 0.35, h - fh * 0.55, x + Math.sin(t * 12 + i) * 10, h - fh);
    g.quadraticCurveTo(x + bw * 0.35, h - fh * 0.55, x + bw * 0.78, h + 2);
    g.closePath();
    g.fill();
    /* black ink flame outline */
    g.strokeStyle = `rgba(18,18,24,${0.3 * mix})`;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x - bw * 0.4, h - fh * 0.28);
    g.quadraticCurveTo(x - bw * 0.1, h - fh * 0.7, x + Math.sin(t * 12 + i) * 8, h - fh * 0.98);
    g.stroke();
  }
  /* side flames */
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : w;
    const dir = side === 0 ? 1 : -1;
    const grad = g.createLinearGradient(x0, 0, x0 + dir * 46 * mix, 0);
    grad.addColorStop(0, `rgba(255,80,24,${0.3 * mix})`);
    grad.addColorStop(0.55, `rgba(255,166,36,${0.16 * mix})`);
    grad.addColorStop(1, "rgba(255,220,80,0)");
    g.fillStyle = grad;
    const tongues = 5;
    for (let i = 0; i < tongues; i++) {
      const y = (i / tongues) * h;
      const hh = h / tongues;
      const reach = (18 + 34 * (0.5 + 0.5 * Math.sin(t * 10 + i * 1.9 + side))) * mix;
      g.beginPath();
      g.moveTo(x0, y - hh * 0.5);
      g.quadraticCurveTo(x0 + dir * reach * 0.5, y - hh * 0.2, x0 + dir * reach, y);
      g.quadraticCurveTo(x0 + dir * reach * 0.5, y + hh * 0.2, x0, y + hh * 0.5);
      g.closePath();
      g.fill();
    }
  }
}

function drawSpeedLines(g: CanvasRenderingContext2D, t: number, w: number, h: number, _combo: number, boosting: boolean) {
  /* v3 restraint: only during boost/fever, thin & sparse at the far edges — the road stays clear */
  if (!boosting) return;
  const intensity = 0.55;
  const cx = w / 2;
  const cy = h * 0.58;
  const maxR = Math.hypot(w, h) * 0.62;
  const lines = 14;
  const tick = Math.floor(t * 16);
  for (let i = 0; i < lines; i++) {
    const rnd = mulberry32(tick * 131 + i * 17)();
    if (rnd > 0.5) continue;
    const ang = (i / lines) * Math.PI * 2 + rnd * 0.2;
    const r0 = maxR * (0.62 + rnd * 0.12);
    const r1 = maxR * (0.82 + rnd * 0.22);
    g.strokeStyle = rnd > 0.55 ? `rgba(255,170,60,${intensity * 0.42})` : `rgba(255,255,255,${intensity * 0.36})`;
    g.lineWidth = 0.7 + rnd * 1.1;
    g.lineCap = "round";
    g.beginPath();
    g.moveTo(cx + Math.cos(ang) * r0, cy + Math.sin(ang) * r0);
    g.lineTo(cx + Math.cos(ang) * r1, cy + Math.sin(ang) * r1);
    g.stroke();
  }
}

/**
 * Full-screen Canvas2D ink VFX layer: rough ink splatters & shockwaves on every
 * combo / crash / turbo / tank event, fever flame border, and combo speed lines.
 * Reads sim state directly (no React re-renders) for 60fps.
 */
export function InkOverlay() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const g = canvas.getContext("2d");
    if (!g) return;

    let w = 0;
    let h = 0;
    let dpr = 1;
    const resize = () => {
      /* low-res redraw: cap DPR and render smaller on phones — ink splats are soft
         shapes, so the upscaled canvas is visually identical at a fraction of the fill cost */
      const base = Math.min(1.25, window.devicePixelRatio || 1);
      dpr = window.innerWidth < 700 ? base * 0.8 : base;
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);

    let lastFxId = sim.fxSeq;
    const splats: Splat[] = [];
    let raf = 0;
    let dirty = false;
    const stats = { frames: 0, activeFrames: 0, skipped: 0, clears: 0 };
    (window as unknown as { __inkOverlayStats?: typeof stats }).__inkOverlayStats = stats;

    const loop = () => {
      const t = performance.now() / 1000;
      stats.frames += 1;

      /* consume new sim VFX events */
      if (sim.fx.length > 0) {
        for (const ev of sim.fx) {
          if (ev.id <= lastFxId) continue;
          lastFxId = ev.id;
          makeSplats(ev, t, splats);
        }
      }
      if (splats.length > 6) splats.splice(0, splats.length - 6);

      const playing = sim.status === "play";
      const boosting = playing && (sim.boost > 0 || sim.tank > 0 || sim.fever || sim.sport > 0);
      const speedIntensity = boosting ? 1 : 0;
      const feverMix = playing || sim.status === "over" ? sim.feverMix : 0;
      const active = splats.length > 0 || speedIntensity > 0.02 || feverMix > 0.02;

      if (active) {
        stats.activeFrames += 1;
        g.clearRect(0, 0, w, h);
        stats.clears += 1;
        if (playing) drawSpeedLines(g, t, w, h, sim.combo, boosting);
        drawFever(g, t, w, h, feverMix);
        for (const s of splats) drawSplat(g, s, t, w, h);
        for (let i = splats.length - 1; i >= 0; i--) {
          const s = splats[i]!;
          if (t - s.born >= s.life) splats.splice(i, 1);
        }
        dirty = true;
      } else {
        /* nothing on screen — skip all drawing (and only clear once) */
        stats.skipped += 1;
        if (dirty) {
          g.clearRect(0, 0, w, h);
          stats.clears += 1;
          dirty = false;
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  return <canvas ref={ref} aria-hidden="true" className="pointer-events-none absolute inset-0 z-[6] h-full w-full" />;
}
