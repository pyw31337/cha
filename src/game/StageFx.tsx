import type { CSSProperties } from "react";
import { stagePalette } from "@/game/difficulty";

/* ------------------------------------------------------------------ */
/* v4 combo-stage transformation layers                                */
/*  Stage 0: bright coast                                             */
/*  Stage 1~2: neon lime edges + slim fever rails                    */
/*  Stage 3: electric cyan, flames begin                             */
/*  Stage 4: violet/magenta, edge vignette                           */
/*  Stage 5: gold/amber, madmax steel spikes start                   */
/*  Stage 6~7: crimson zero zone, white core, max rails + flames     */
/* ------------------------------------------------------------------ */

function stageVars(stage: number): CSSProperties {
  const pal = stagePalette(stage);
  return {
    ["--stage-main" as string]: pal.main,
    ["--stage-alt" as string]: pal.alt,
    ["--stage-core" as string]: pal.core,
    ["--stage-rgb" as string]: pal.rgb,
  };
}

export function StageFrame({ stage }: { stage: number }) {
  if (stage <= 0) return null;
  const s = Math.max(1, Math.min(7, Math.floor(stage)));
  const zero = s >= 6;
  const madmax = s >= 5;
  const dim = s >= 4 ? (zero ? 0 : (s - 3) / 2) : 0; /* 0 → 0.5 at stage 4 → 1 at stage 5 → covered by zero */
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[7] overflow-hidden"
      data-testid="stage-frame"
      data-stage={s}
      style={stageVars(s)}
    >
      {/* edge darkening vignette (stage 4+) — center road stays clear */}
      <div
        className="stage-vignette absolute inset-0"
        style={{ opacity: zero ? 1 : dim * 0.75 }}
      />
      {/* thin flame shimmer along all four edges (stage 1+) */}
      <div
        className="stage-flames absolute inset-0"
        style={{ opacity: zero ? 1 : madmax ? 0.85 : s >= 3 ? 0.66 : 0.48 }}
      />
      {/* madmax steel spikes / hazard frame (stage 5+) */}
      {madmax ? (
        <div className="mm-frame absolute inset-0" data-testid="madmax-frame">
          <div className="mm-strip mm-top" />
          <div className="mm-strip mm-bottom" />
          <div className="mm-strip mm-left" />
          <div className="mm-strip mm-right" />
          <div className="mm-corner mm-tl" />
          <div className="mm-corner mm-tr" />
          <div className="mm-corner mm-bl" />
          <div className="mm-corner mm-br" />
        </div>
      ) : null}
      {/* zero-zone white-hot inner edge (stage 6+) */}
      {zero ? <div className="zero-core absolute inset-0" /> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* DJMAX-style left / right neon fever rails with scrolling watermark  */
/* ------------------------------------------------------------------ */

export function SideRails({ stage, combo }: { stage: number; combo: number }) {
  if (stage <= 0 || combo <= 0) return null;
  const s = Math.max(1, Math.min(7, Math.floor(stage)));
  const pal = stagePalette(s);
  const opacity = s <= 2 ? 0.6 : s === 3 ? 0.72 : s === 4 ? 0.84 : s === 5 ? 0.92 : 1;
  const word = `FEVER ×${combo}   COMBO ×${combo}   ${pal.label.toUpperCase()}!   `;
  const text = word.repeat(6);
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[8] overflow-hidden"
      data-testid="side-rails"
      data-stage={s}
      style={{ ...stageVars(s), opacity }}
    >
      <div className="fever-rail fever-rail-left" aria-hidden="true">
        <span className="fever-rail-bar" />
        <span className="fever-rail-core" />
        <span className="fever-rail-text">{text}</span>
      </div>
      <div className="fever-rail fever-rail-right" aria-hidden="true">
        <span className="fever-rail-bar" />
        <span className="fever-rail-core" />
        <span className="fever-rail-text">{text}</span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Translucent big ×N multiplier impact on every new combo             */
/* ------------------------------------------------------------------ */

export function ComboImpact({ combo, name }: { combo: number; name: string }) {
  if (combo <= 0) return null;
  const s = Math.max(1, Math.min(7, Math.floor(combo)));
  const pal = stagePalette(s);
  return (
    <div
      className="combo-impact pointer-events-none absolute inset-0 z-[9] flex items-start justify-center overflow-hidden"
      data-testid="combo-impact"
      data-stage={s}
      style={stageVars(s)}
    >
      <div className="combo-impact-inner">
        <span className="combo-impact-x">×{combo}</span>
        <span className="combo-impact-name">
          {s >= 7 ? "MAX! " : ""}
          {name || pal.label}
        </span>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Bottom-center dash: segmented fuel / fever bar + slanted km/h       */
/* ------------------------------------------------------------------ */

const SEGMENTS = 12;

export function DashCluster({
  fuel,
  fever,
  feverGauge,
  feverLeft,
  feverMax,
  speed,
  stage,
}: {
  fuel: number;
  fever: boolean;
  feverGauge: number;
  feverLeft: number;
  feverMax: number;
  speed: number;
  stage: number;
}) {
  const kmh = Math.round(speed * 3.6);
  const pal = stagePalette(stage);
  const value = fever ? Math.max(0, Math.min(1, feverLeft / Math.max(0.01, feverMax))) : Math.max(0, Math.min(1, fuel / 100));
  const lit = Math.ceil(value * SEGMENTS);
  const segColor = fever
    ? "linear-gradient(180deg,#fff6a8,#ffb21a)"
    : fuel > 50
      ? "linear-gradient(180deg,#b6ff6a,#33d268)"
      : fuel > 25
        ? "linear-gradient(180deg,#ffe14a,#ff9a1a)"
        : "linear-gradient(180deg,#ff7a5a,#ff2a1a)";
  return (
    <div
      className="pointer-events-none absolute bottom-[max(4px,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-[2px] select-none"
      data-testid="dash-cluster"
      style={stageVars(stage)}
    >
      <div className="flex items-center gap-[5px]">
        <div className="dash-speed font-display leading-none">
          <span data-testid="dash-speed" className="dash-speed-num">
            {kmh}
          </span>
          <span className="dash-speed-unit">km/h</span>
        </div>
        <div className="dash-segbar flex items-center gap-[2px]" data-testid="dash-segments" aria-hidden="true">
          {Array.from({ length: SEGMENTS }, (_, i) => {
            const on = i < lit;
            return (
              <span
                key={i}
                className="dash-seg"
                style={{
                  background: on ? segColor : "rgba(12,14,20,0.6)",
                  boxShadow: on ? `0 0 6px ${fever ? "rgba(255,210,60,0.85)" : "rgba(120,255,120,0.55)"}` : undefined,
                  opacity: on ? 1 : 0.55,
                }}
              />
            );
          })}
        </div>
      </div>
      <span className="dash-label">
        {fever ? `🔥 FEVER ${feverLeft.toFixed(1)}s` : `연료 ${Math.round(fuel)}% · FEVER ${Math.round(feverGauge)}%`}
        <span className="dash-stage-pip" style={{ background: pal.main }} />
      </span>
    </div>
  );
}
