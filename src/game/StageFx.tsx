import type { CSSProperties } from "react";
import { normalizeStage, stagePalette } from "@/game/difficulty";

/* ------------------------------------------------------------------ */
/* v5 combo-stage transformation layers                                */
/*  Stage 0: bright coast                                              */
/*  Stage 1~2: neon lime edges + slim fever rails                      */
/*  Stage 3: electric cyan, flames begin                               */
/*  Stage 4: violet/magenta, edge vignette                             */
/*  Stage 5: gold/amber, madmax steel spikes start                     */
/*  Stage 6~7: crimson zero zone, white core, max rails + flames       */
/*  Stage 8~9: 오메가차 — deep purple / electric magenta, black-hole sky */
/*  Stage 10~14: 인피니티차 — gold / white flash overdrive, speed rails  */
/*  Stage 15+: 갓차 — aurora prism neon cycle (crimson→cyan→gold→purple) */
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

export function StageFrame({ stage, milestonePulse = 0, milestoneSeq = 0 }: { stage: number; milestonePulse?: number; milestoneSeq?: number }) {
  const s = normalizeStage(stage);
  if (s <= 0) return null;
  const zero = s >= 6;
  const madmax = s >= 5;
  const omega = s >= 8;
  const infinity = s >= 10;
  const god = s >= 15;
  const dim = s >= 4 ? (zero ? 0 : (s - 3) / 2) : 0; /* 0 → 0.5 at stage 4 → 1 at stage 5 → covered by zero */
  const tier = god ? "god" : infinity ? "infinity" : omega ? "omega" : "base";
  return (
    <div
      className="pointer-events-none absolute inset-0 z-[7] overflow-hidden"
      data-testid="stage-frame"
      data-stage={s}
      data-tier={tier}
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

      {/* v5 오메가차 (×8~9): deep purple / electric magenta + black-hole vortex */}
      {omega && !infinity ? (
        <div className="omega-layer absolute inset-0" data-testid="omega-layer">
          <div className="omega-tint absolute inset-0" />
          <div className="omega-vortex" aria-hidden="true" />
          <div className="omega-vortex omega-vortex-b" aria-hidden="true" />
          <div className="omega-ring absolute inset-0" />
        </div>
      ) : null}

      {/* v5 인피니티차 (×10~14): gold / white flash overdrive + blazing speed rails */}
      {infinity && !god ? (
        <div className="infinity-layer absolute inset-0" data-testid="infinity-layer">
          <div className="infinity-tint absolute inset-0" />
          <div className="infinity-rails" aria-hidden="true" />
          <div className="infinity-pulse absolute inset-0" />
        </div>
      ) : null}

      {/* v5 갓차 (×15+): aurora prism neon cycle */}
      {god ? (
        <div className="god-layer absolute inset-0" data-testid="god-layer">
          <div className="god-aurora" aria-hidden="true" />
          <div className="god-prism absolute inset-0" />
        </div>
      ) : null}

      {/* beyond-max milestone burst (×8, ×10, ×12, ×15, ×20, ×25, ×30…) */}
      {milestonePulse > 0.01 ? (
        <div
          key={`ms-${milestoneSeq}`}
          className="milestone-burst absolute inset-0"
          data-testid="milestone-burst"
          style={{ opacity: Math.min(1, milestonePulse) * 0.5 }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* DJMAX-style left / right neon fever rails with scrolling watermark  */
/* ------------------------------------------------------------------ */

export function SideRails({ stage, combo }: { stage: number; combo: number }) {
  if (stage <= 0 || combo <= 0) return null;
  const s = normalizeStage(stage);
  const pal = stagePalette(s);
  const opacity = s <= 2 ? 0.6 : s === 3 ? 0.72 : s === 4 ? 0.84 : s === 5 ? 0.92 : 1;
  const word = `FEVER ×${combo}   COMBO ×${combo}   ${pal.label.toUpperCase()}!   `;
  const text = word.repeat(6);
  const tier = s >= 15 ? "god" : s >= 10 ? "infinity" : s >= 8 ? "omega" : "base";
  return (
    <div
      className={`pointer-events-none absolute inset-0 z-[8] overflow-hidden side-rails-${tier}`}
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
  const s = normalizeStage(combo);
  const pal = stagePalette(s);
  const tier = s >= 15 ? "god" : s >= 10 ? "infinity" : s >= 8 ? "omega" : "base";
  return (
    <div
      className={`combo-impact pointer-events-none absolute inset-0 z-[9] flex items-start justify-center overflow-hidden combo-impact-${tier}`}
      data-testid="combo-impact"
      data-stage={s}
      data-tier={tier}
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
      className="pointer-events-none absolute bottom-[max(10px,env(safe-area-inset-bottom))] left-1/2 z-30 flex -translate-x-1/2 flex-col items-center gap-[2px] select-none"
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
