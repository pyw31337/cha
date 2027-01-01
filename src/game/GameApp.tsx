import { Suspense, lazy, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { InkOverlay } from "@/game/InkOverlay";
import { ComboImpact, DashCluster, SideRails, StageFrame } from "@/game/StageFx";
import { DIFFICULTIES, DIFFICULTY_ORDER, normalizeStage, stageForCombo, stagePalette } from "@/game/difficulty";
import { getAudioDebug, getSfxLog, playCrashKung, playPreview, playTurboLaunch, unlockAudio } from "@/game/audio";
import { pub } from "@/game/publicUrl";
import { CANNON_COOLDOWN, installControls, sim } from "@/game/sim";
import { getSettings, hydrateSettings, updateSettings, type Settings } from "@/game/settings";
import { useHud } from "@/game/store";
import { hydrateGarage, useGarage } from "@/game/vehicles";
import { LeaderboardModal, ResultSummary, useLeaderboardState } from "@/game/Leaderboard";

/** Inline style that kills the mobile browser's long-press image preview / callout menu. */
const touchShield = {
  touchAction: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
  WebkitUserDrag: "none",
} as React.CSSProperties;

const imgShield = {
  pointerEvents: "none",
  userSelect: "none",
  WebkitUserSelect: "none",
  WebkitTouchCallout: "none",
  WebkitUserDrag: "none",
} as React.CSSProperties;

const blockMenu = (e: { preventDefault: () => void }) => e.preventDefault();

function holdKey(code: string, down: boolean) {
  if (down) sim.keys.add(code);
  else sim.keys.delete(code);
}

const TONE_CLASS: Record<string, string> = {
  score: "text-white",
  gold: "text-[#ffe14a]",
  fuel: "text-[#7dff8a]",
  turbo: "text-[#ffb347]",
  air: "text-[#7fdcff]",
};

/* v6: the WebGL canvas is client-only and lazily loaded — keeping three.js out of the
   static-build SSR pass (the SPA shell prerender renders this component on Node). */
const RaceCanvas = lazy(() => import("@/game/RaceCanvas").then((m) => ({ default: m.RaceCanvas })));

export function GameApp() {
  const hud = useHud();
  const garage = useGarage();
  const lb = useLeaderboardState();
  const [ready, setReady] = useState(false);
  const [coarsePointer, setCoarsePointer] = useState(false);
  const [pausedOn, setPausedOn] = useState(false);
  const [settingsOn, setSettingsOn] = useState(false);
  const [boardOpen, setBoardOpen] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => getSettings());
  const paused = useRef(false);
  const rootRef = useRef<HTMLElement>(null);
  const submittedResult = useRef<unknown>(null);
  const lastPreviewAt = useRef(0);
  const previewThrottled = () => {
    const now = typeof performance !== "undefined" ? performance.now() : Date.now();
    if (now - lastPreviewAt.current < 110) return;
    lastPreviewAt.current = now;
    playPreview();
  };

  /* verification probe for the audio mixer (used by automated checks).
     CC0 에셋 로더 프로브(__chaAssets)는 realAssets.ts 가 자기 모듈 안에서 등록한다 —
     메인 번들에 three.js/RGBELoader 가 끌려 들어가지 않도록 GameApp 에서 import 하지 않는다. */
  useEffect(() => {
    (window as unknown as { __audioTest?: unknown }).__audioTest = {
      getAudioDebug,
      playPreview,
      getSfxLog,
      playTurboLaunch,
      playCrashKung,
    };
  }, []);

  /* hard block for context menu / image drag / long-press callout anywhere in the game */
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const stop = (e: Event) => e.preventDefault();
    root.addEventListener("contextmenu", stop);
    root.addEventListener("dragstart", stop);
    root.addEventListener("selectstart", stop);
    return () => {
      root.removeEventListener("contextmenu", stop);
      root.removeEventListener("dragstart", stop);
      root.removeEventListener("selectstart", stop);
    };
  }, []);

  /* persist every finished run to the shared leaderboard (local fallback included) */
  useEffect(() => {
    if (hud.phase !== "over" || !hud.result) return;
    if (submittedResult.current === hud.result) return;
    submittedResult.current = hud.result;
    void lb.recordRun({
      score: hud.result.score,
      /* leaderboard distance is metres (v3 mistakenly sent the sim's km×320 units,
         which showed a 3.92 km run as "1.25 km" on the board) */
      distance: Math.round(hud.result.km * 1000),
      maxCombo: hud.result.comboBest,
    });
  }, [hud.phase, hud.result, lb]);

  /* v8: 즉각 피드백 — 이벤트 순간 진동(지원 기기: 갤럭시 폰·태블릿 Chrome 등) */
  const lastImpact = useRef(0);
  useEffect(() => {
    if (hud.impactSeq === 0 || hud.impactSeq === lastImpact.current) return;
    lastImpact.current = hud.impactSeq;
    const nav = typeof navigator !== "undefined" ? (navigator as Navigator & { vibrate?: (p: number | number[]) => boolean }) : null;
    if (!nav || typeof nav.vibrate !== "function") return;
    try {
      if (hud.impactKind === "crash") nav.vibrate([45, 30, 70]);
      else if (hud.impactKind === "turbo") nav.vibrate([16, 24, 28]);
      else if (hud.impactKind === "smash") nav.vibrate(22);
      else if (hud.impactKind === "pass") nav.vibrate(10);
    } catch {
      /* vibration not allowed — ignore */
    }
  }, [hud.impactSeq, hud.impactKind]);

  useEffect(() => {
    setCoarsePointer(Boolean(window.matchMedia?.("(pointer: coarse)").matches));
    hydrateGarage();
    hydrateSettings();
    setSettings(getSettings());
    sim.toMenu();
    const detach = installControls();
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (!(paused.current && sim.status === "play")) sim.step(dt);
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    setReady(true);

    const onVisibility = () => {
      if (document.hidden && sim.status === "play") {
        paused.current = true;
        setPausedOn(true);
      }
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelAnimationFrame(frame);
      detach();
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  const patchSettings = useCallback((patch: Partial<Settings>) => {
    updateSettings(patch);
    setSettings(getSettings());
  }, []);

  function play() {
    unlockAudio();
    paused.current = false;
    setPausedOn(false);
    setSettingsOn(false);
    setBoardOpen(false);
    submittedResult.current = null;
    lb.clearRun();
    sim.start();
  }

  function togglePause() {
    if (sim.status !== "play") return;
    paused.current = !paused.current;
    setPausedOn(paused.current);
  }

  const kmLabel = hud.km >= 10 ? `${Math.round(hud.km)} km` : `${hud.km.toFixed(2)} km`;
  const fuelColor = hud.fuel > 50 ? "#7dff4a" : hud.fuel > 25 ? "#ffe14a" : "#ff4a3a";
  const fuelColor2 = hud.fuel > 50 ? "#2fd06a" : hud.fuel > 25 ? "#ff9a1a" : "#b3120a";
  const fuelLow = hud.fuel <= 25;
  const showSwipe = hud.phase === "play" && !pausedOn;
  const result = hud.result;
  const tankOn = hud.tank > 0;
  const tankLow = tankOn && hud.tank <= 2;
  const sportOn = hud.sport > 0 && !tankOn;
  const sportLow = sportOn && hud.sport <= 1.5;
  const cannonReady = hud.cannonCool <= 0;
  /* v5 combo stage (0 = bright coast → 7 zero zone → 8~9 오메가차 → 10~14 인피니티차 → 15+ 갓차) */
  const stage = hud.stage || stageForCombo(hud.combo);
  const normStage = normalizeStage(stage);
  const stageTier = normStage >= 15 ? "god" : normStage >= 10 ? "infinity" : normStage >= 8 ? "omega" : "base";
  const pal = stagePalette(stage);
  const madmax = normStage >= 5;
  const comboDark = normStage >= 4;
  const comboTimeFrac = hud.combo > 0 ? Math.max(0, Math.min(1, hud.comboLeft / Math.max(0.01, hud.comboTimerMax))) : 0;
  const diff = DIFFICULTIES[settings.difficulty] ?? DIFFICULTIES.normal;

  /* ---------------- swipe handling ---------------- */
  const swipe = useRef<{ id: number; x: number; y: number; used: boolean } | null>(null);
  const onSwipeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "mouse") return;
    swipe.current = { id: e.pointerId, x: e.clientX, y: e.clientY, used: false };
  };
  const onSwipeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = swipe.current;
    if (!s || s.id !== e.pointerId || s.used) return;
    const dx = e.clientX - s.x;
    const dy = e.clientY - s.y;
    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) {
      sim.nudge(dx > 0 ? 1 : -1);
      sim.holdReset();
      s.used = true;
    } else if (dy < -30) {
      sim.pressJump();
      s.used = true;
    }
  };
  const onSwipeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (swipe.current && swipe.current.id === e.pointerId) {
      sim.releaseJump();
      swipe.current = null;
    }
  };

  /* v6: the static SPA shell (GitHub Pages) is prerendered with the route's Suspense boundary empty.
     Render nothing on the hydration pass and mount the game on the first effect so the client tree
     matches that empty shell — otherwise React throws hydration error #418 and re-renders the tree. */
  if (!ready) return null;

  return (
    <main
      ref={rootRef}
      data-phase={hud.phase}
      onContextMenu={blockMenu}
      className="cha-game-root relative h-dvh w-full touch-none overflow-hidden bg-[#6fbdf7] text-white select-none"
      style={touchShield}
    >
      <div className="absolute inset-0">{ready ? (
        <Suspense fallback={null}>
          <RaceCanvas />
        </Suspense>
      ) : null}</div>

      {/* ink splatter / shockwave / fever flame canvas */}
      {hud.phase !== "menu" ? <InkOverlay /> : null}
      {/* v5: combo stage transformation — flames, madmax steel frame, zero zone core, omega vortex, infinity flash, god aurora */}
      {hud.phase === "play" ? <StageFrame stage={stage} milestonePulse={hud.milestonePulse} milestoneSeq={hud.milestoneSeq} /> : null}
      {hud.phase === "play" ? <SideRails stage={stage} combo={hud.combo} /> : null}
      {hud.phase === "play" && hud.callout && hud.calloutKind === "combo" ? (
        <ComboImpact key={`impact-${hud.calloutId}`} combo={hud.combo} name={hud.comboName} />
      ) : null}

      {/* turbo speed lines + flash + low fuel vignette + fever border */}
      {hud.phase === "play" && hud.boosting ? <div className="speedlines pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.boosting ? <div className="turbo-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && fuelLow ? <div className="fuel-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.fever ? <div className="fever-border pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.fever ? <div className="fever-tint pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.combo >= 5 && !hud.fever ? <div className="combo-edge pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && sportOn ? <div className="sport-border pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.callout && (hud.calloutKind === "cp" || hud.calloutKind === "turbo" || hud.calloutKind === "fever" || hud.calloutKind === "sport") ? (
        <div key={`flash-${hud.calloutId}`} className="fx-flash pointer-events-none absolute inset-0 z-[6]" />
      ) : null}
      {hud.callout && hud.calloutKind === "combo" && hud.combo >= 5 ? (
        <div key={`flash-${hud.calloutId}`} className="fx-flash-hot pointer-events-none absolute inset-0 z-[6]" />
      ) : null}

      {/* v8: 즉각 히트 플래시 — 터보(금빛)·충돌(쿵!)·스매시·코인·추월. GPU 비용 거의 없는 CSS 오버레이 */}
      {hud.phase === "play" && hud.impactSeq > 0 ? (
        <div
          key={`impact-${hud.impactSeq}`}
          data-testid="impact-flash"
          data-kind={hud.impactKind}
          className={`impact-flash impact-flash-${hud.impactKind} pointer-events-none absolute inset-0 z-[6]`}
        />
      ) : null}

      {/* ============================= IN-GAME HUD ============================= */}
      {hud.phase === "play" ? (
        <div
          data-testid="hud"
          data-stage={normStage}
          data-tier={stageTier}
          className={`pointer-events-none absolute inset-0 z-20 ${madmax ? "hud-madmax" : ""} ${stageTier !== "base" ? `hud-${stageTier}` : ""}`}
          style={{ ["--stage-main" as string]: pal.main, ["--stage-alt" as string]: pal.alt, ["--stage-rgb" as string]: pal.rgb } as React.CSSProperties}
        >
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/55 via-black/15 to-transparent" />

          {/* ------------- top bar: left fuel/coins · center score · right speed ------------- */}
          <div className="absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-1 p-2 sm:gap-3 sm:p-3">
            {/* LEFT: energy gauge + coins */}
            <div className="flex flex-col gap-1.5" data-testid="hud-left">
              <div
                className={`glass-panel w-[clamp(98px,28vw,210px)] rounded-2xl px-2 py-1.5 text-white sm:px-3 sm:py-2 ${
                  fuelLow ? "animate-pulse" : ""
                }`}
              >
                <div className="flex items-center justify-between text-[9px] leading-none font-semibold tracking-wide text-white/90 sm:text-[11px]">
                  <span className="flex items-center gap-1">
                    <UiArt file="icon-fuel.png" alt="연료" className="h-[14px] w-[14px] object-contain sm:h-4 sm:w-4" fallback={<FlameIcon color={fuelColor} />} />
                    연료
                  </span>
                  <span>{Math.round(hud.fuel)}%</span>
                </div>
                <div className="mt-1.5 h-[clamp(6px,2vw,10px)] overflow-hidden rounded-full border border-white/15 bg-black/50">
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width: `${Math.max(0, Math.min(100, hud.fuel))}%`,
                      background: `linear-gradient(90deg, ${fuelColor2}, ${fuelColor})`,
                    }}
                  />
                </div>
              </div>
              <div className="glass-chip flex w-fit items-center gap-1 rounded-full px-2.5 py-1 text-[11px] leading-none font-bold text-[#ffd84a] sm:text-sm">
                <UiArt file="icon-coin.png" alt="코인" className="h-[16px] w-[16px] object-contain sm:h-[18px] sm:w-[18px]" fallback={<CoinIcon />} /> {hud.gold}
              </div>
            </div>

            {/* CENTER: big score + combo badge + fever gauge + checkpoint progress */}
            <div className="flex min-w-0 flex-1 flex-col items-center">
              <p data-testid="hud-score" className="hud-score-glow font-display text-[clamp(24px,7vw,54px)] leading-none text-white" style={strokeStyle}>
                {hud.score.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[9px] leading-none font-black text-white/90 sm:text-[11px]" style={{ textShadow: "0 1px 2px #000" }}>
                BEST {hud.best.toLocaleString()} · {kmLabel}
              </p>

              {hud.combo > 0 ? (
                <div
                  key={hud.combo}
                  data-testid="combo-badge"
                  data-grade={normStage}
                  data-tier={stageTier}
                  className={`combo-badge glass-badge mt-1.5 flex flex-col gap-0.5 rounded-full px-2.5 leading-none sm:px-3.5 ${
                    comboDark ? "" : comboBadgeClass(hud.combo)
                  }`}
                  style={
                    comboDark
                      ? {
                          background: `linear-gradient(90deg, ${pal.main}, ${pal.alt})`,
                        }
                      : undefined
                  }
                >
                  <span className="flex items-center gap-1">
                    <span
                      className="font-display text-[clamp(14px,4.2vw,24px)]"
                      style={{
                        color: comboDark ? "#ffffff" : "#14181d",
                        textShadow: comboDark ? "2px 2px 0 rgba(0,0,0,0.6)" : "2px 2px 0 #fff6a8",
                      }}
                    >
                      {hud.comboName}
                    </span>
                    <span
                      className="font-display text-[clamp(16px,4.6vw,26px)]"
                      style={{ color: comboDark ? "#fff6c8" : "#e10600" }}
                    >
                      ×{hud.combo}
                    </span>
                  </span>
                  {/* combo window drain bar (shorter on higher difficulty) */}
                  <span className="block h-[4px] w-full overflow-hidden rounded-full bg-black/55" aria-hidden="true">
                    <span
                      data-testid="combo-timer"
                      className="block h-full rounded-full transition-[width] duration-100"
                      style={{ width: `${comboTimeFrac * 100}%`, background: comboDark ? "#ffffff" : "#e10600" }}
                    />
                  </span>
                </div>
              ) : null}

              {/* fever gauge */}
              <div className="mt-1 w-[clamp(118px,37vw,260px)]">
                <div className="h-[clamp(6px,2vw,10px)] overflow-hidden rounded-full border border-white/15 bg-black/50 shadow-[0_2px_10px_rgba(0,0,0,0.45)]">
                  <div
                    className={hud.fever ? "fever-gauge-on h-full" : "h-full transition-[width] duration-150"}
                    style={{
                      width: `${hud.fever ? (hud.feverLeft / Math.max(0.01, hud.feverMax)) * 100 : hud.feverGauge}%`,
                      background: hud.fever
                        ? "linear-gradient(90deg,#ff3b1a,#ff9a1a,#ffe14a,#fff6a8)"
                        : "linear-gradient(90deg,#ff5aa8,#ffd21a)",
                    }}
                  />
                </div>
                <p
                  className={`mt-0.5 text-center text-[8px] leading-none font-black tracking-[0.12em] sm:text-[10px] ${
                    hud.fever ? "animate-pulse text-[#ffe14a]" : hud.feverGauge >= 60 ? "text-[#ffb347]" : "text-white/85"
                  }`}
                  style={{ textShadow: "0 1px 2px #000" }}
                >
                  {hud.fever ? `🔥 FEVER ${hud.feverLeft.toFixed(1)}s 🔥` : hud.feverGauge >= 60 ? "FEVER 임박!" : "FEVER GAUGE"}
                </p>
              </div>

              {/* checkpoint progress mini bar with car icon */}
              <div className="mt-1 flex w-[clamp(118px,37vw,260px)] items-center gap-1">
                <div className="h-[5px] flex-1 overflow-hidden rounded-full border border-white/15 bg-black/45">
                  <div
                    className="h-full bg-gradient-to-r from-[#39e6ff] to-[#ffe14a] transition-[width] duration-200"
                    style={{ width: `${Math.max(0, Math.min(1, hud.cpProgress)) * 100}%` }}
                  />
                </div>
                <CarMiniIcon />
                <span className="w-[38px] text-right text-[8px] leading-none font-black text-white/90 sm:text-[10px]" style={{ textShadow: "0 1px 2px #000" }}>
                  {hud.cpRemain}m
                </span>
              </div>

              {/* keyboard hint (desktop) */}
              <p className="mt-1 hidden text-[10px] leading-none font-bold text-white/80 md:block" style={{ textShadow: "0 1px 2px #000" }}>
                ←→ 차선 · ↑/Space 점프(탱크 💣대포) · Shift/B 터보
              </p>

              {/* TANK duration bar */}
              {tankOn ? (
                <div
                  data-testid="tank-bar"
                  className={`glass-panel mt-1.5 w-[clamp(130px,42vw,280px)] rounded-xl px-2.5 py-1.5 text-[#c9f08e] ${
                    tankLow ? "animate-pulse" : ""
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] leading-none font-black tracking-widest sm:text-[11px]">
                    <span className="flex items-center gap-1">🛡️ TANK MODE</span>
                    <span>{hud.tank.toFixed(1)}s</span>
                  </div>
                  <div className="mt-1 h-[6px] overflow-hidden rounded-full border border-white/15 bg-black/50">
                    <div
                      className="h-full transition-[width] duration-150"
                      style={{
                        width: `${(hud.tank / Math.max(0.01, hud.tankMax)) * 100}%`,
                        background: tankLow ? "linear-gradient(90deg,#ff3b1a,#ffe14a)" : "linear-gradient(90deg,#7dff4a,#ffe14a)",
                      }}
                    />
                  </div>
                </div>
              ) : null}

              {/* SPORTS duration bar */}
              {sportOn ? (
                <div
                  data-testid="sport-bar"
                  className={`glass-panel mt-1.5 w-[clamp(130px,42vw,280px)] rounded-xl px-2.5 py-1.5 text-[#9fe8ff] ${
                    sportLow ? "animate-pulse" : ""
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] leading-none font-black tracking-widest sm:text-[11px]">
                    <span className="flex items-center gap-1">⚡ SPORTS MODE</span>
                    <span>{hud.sport.toFixed(1)}s</span>
                  </div>
                  <div className="mt-1 h-[6px] overflow-hidden rounded-full border border-white/15 bg-black/50">
                    <div
                      className="h-full transition-[width] duration-150"
                      style={{
                        width: `${(hud.sport / Math.max(0.01, hud.sportMax)) * 100}%`,
                        background: sportLow ? "linear-gradient(90deg,#ff3b1a,#ffe14a)" : "linear-gradient(90deg,#10e3ff,#fff23a)",
                      }}
                    />
                  </div>
                </div>
              ) : null}
            </div>

            {/* RIGHT: sound/pause/settings + speed */}
            <div className="flex flex-col items-end gap-1">
              <div className="pointer-events-auto flex items-center gap-1">
                <IconButton label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                  <UiArt file={settings.muted ? "btn-mute.png" : "btn-sound.png"} alt="소리" className="h-full w-full object-contain" fallback={settings.muted ? "🔇" : "🔊"} />
                </IconButton>
                <IconButton label={pausedOn ? "계속" : "일시정지"} onClick={togglePause}>
                  <UiArt file="btn-pause.png" alt="일시정지" className="h-full w-full object-contain" fallback={pausedOn ? "▶" : "Ⅱ"} />
                </IconButton>
                <IconButton
                  label="설정"
                  onClick={() => {
                    unlockAudio();
                    setSettingsOn(true);
                  }}
                >
                  <UiArt file="btn-settings.png" alt="설정" className="h-full w-full object-contain" fallback="⚙" />
                </IconButton>
              </div>
              <p data-testid="hud-difficulty" className="glass-chip mt-0.5 rounded-full px-2.5 py-1 text-[9px] leading-none font-bold text-[#ffe14a] sm:text-[10px]">
                {diff.emoji} {diff.label}
              </p>
              {hud.slip ? (
                <p className="glass-chip rounded-full px-2.5 py-1 text-[9px] leading-none font-bold text-[#7fe9ff] sm:text-[10px]">
                  💨 슬립스트림
                </p>
              ) : null}
            </div>
          </div>

          {/* bottom-center dash cluster: slanted digital km/h + segmented fuel/fever */}
          <DashCluster
            fuel={hud.fuel}
            fever={hud.fever}
            feverGauge={hud.feverGauge}
            feverLeft={hud.feverLeft}
            feverMax={hud.feverMax}
            speed={hud.speed}
            stage={stage}
          />

          {/* ---------------- callout (combo grades are shown by the big ×N ComboImpact layer) ---------------- */}
          {hud.callout && !(hud.calloutKind === "combo" && hud.callout === hud.comboName) ? (
            hud.calloutKind === "combo" && hud.combo >= 5 ? (
              <div
                key={hud.calloutId}
                data-testid="combo-callout"
                className="callout callout-big pointer-events-none absolute top-[27%] left-1/2 z-30 text-center font-display whitespace-nowrap text-[#ffe14a]"
                style={{
                  fontSize: `clamp(${32 + Math.min(3, hud.combo - 5) * 4}px, ${9 + Math.min(3, hud.combo - 5) * 1}vw, ${58 + Math.min(3, hud.combo - 5) * 5}px)`,
                }}
              >
                {hud.callout}
              </div>
            ) : (
              <div
                key={hud.calloutId}
                data-testid="callout"
                className={`callout pointer-events-none absolute top-[27%] left-1/2 z-30 text-center font-display whitespace-nowrap ${calloutClass(
                  hud.calloutKind,
                  hud.combo,
                )}`}
              >
                {hud.callout}
              </div>
            )
          ) : null}

          {/* floaters */}
          <div className="pointer-events-none absolute inset-0 z-10">
            {hud.floaters.map((floater) => (
              <span
                key={floater.id}
                className={`absolute top-[61%] font-display text-[clamp(15px,4.2vw,24px)] ${TONE_CLASS[floater.tone] ?? "text-white"}`}
                style={{
                  left: `${50 + floater.x * 24}%`,
                  opacity: Math.max(0, Math.min(1, floater.life * 1.2)),
                  transform: `translate(-50%, ${-(1 - floater.life) * 54}px) scale(${0.9 + Math.min(0.25, floater.life * 0.25)})`,
                  WebkitTextStroke: "3.5px #1a2740",
                  paintOrder: "stroke fill",
                }}
              >
                {floater.text}
              </span>
            ))}
          </div>

          {/* swipe layer */}
          {showSwipe ? (
            <div
              className="pointer-events-auto absolute inset-0 z-10"
              style={touchShield}
              onContextMenu={blockMenu}
              onPointerDown={onSwipeDown}
              onPointerMove={onSwipeMove}
              onPointerUp={onSwipeUp}
              onPointerCancel={onSwipeUp}
            />
          ) : null}

          {/* ---------------- bottom controls: LEFT turbo above ◀ · RIGHT jump/cannon above ▶ (touch devices only) ---------------- */}
          {showSwipe && coarsePointer ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-5">
              {/* left column */}
              <div className="pointer-events-auto flex flex-col items-center gap-2" data-testid="controls-left" onContextMenu={blockMenu} style={touchShield}>
                <div className="relative flex items-center justify-center">
                  <button
                    type="button"
                    aria-label="터보"
                    data-testid="turbo-button"
                    className={`relative flex h-[clamp(60px,17vw,88px)] w-[clamp(60px,17vw,88px)] items-center justify-center rounded-full transition-transform duration-75 active:scale-90 ${
                      hud.turbo <= 0 ? "opacity-40 grayscale" : ""
                    } ${hud.boosting ? "animate-pulse drop-shadow-[0_0_14px_rgba(255,200,60,0.95)]" : "hover:brightness-110"}`}
                    style={touchShield}
                    onContextMenu={blockMenu}
                    onDragStart={blockMenu}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        /* capture optional */
                      }
                      sim.requestTurbo();
                    }}
                    onPointerUp={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onPointerCancel={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onPointerLeave={() => {
                      /* hold released when the finger leaves the button */
                    }}
                  >
                    <UiArt file="btn-turbo.png" alt="터보" className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(0,0,0,0.4)]" fallback={<span className="text-3xl">🔥</span>} />
                    {/* turbo gauge ring (5 charges) */}
                    <svg
                      viewBox="0 0 100 100"
                      className="pointer-events-none absolute -inset-[8px] h-[calc(100%+16px)] w-[calc(100%+16px)] -rotate-90"
                      aria-hidden="true"
                    >
                      {Array.from({ length: hud.maxTurbo }, (_, i) => (
                        <circle
                          key={i}
                          cx="50"
                          cy="50"
                          r="47"
                          pathLength={100}
                          fill="none"
                          stroke={i < hud.turbo ? "#ffe14a" : "rgba(10,10,14,0.5)"}
                          strokeWidth="7"
                          strokeDasharray={`${100 / hud.maxTurbo - 2.6} 2.6`}
                          strokeDashoffset={(-(i * 100) / hud.maxTurbo) % 100}
                        />
                      ))}
                    </svg>
                  </button>
                </div>
                <ControlButton
                  label="왼쪽 차선"
                  testId="left-button"
                  file="btn-left.png"
                  onDown={() => {
                    holdKey("ArrowLeft", true);
                    sim.nudge(-1);
                    sim.holdReset();
                  }}
                  onUp={() => holdKey("ArrowLeft", false)}
                />
              </div>

              {/* right column */}
              <div className="pointer-events-auto flex flex-col items-center gap-2" data-testid="controls-right" onContextMenu={blockMenu} style={touchShield}>
                {tankOn ? (
                  <div className="relative flex items-center justify-center">
                    <button
                      type="button"
                      aria-label="대포"
                      data-testid="cannon-button"
                      className={`relative flex h-[clamp(60px,17vw,88px)] w-[clamp(60px,17vw,88px)] items-center justify-center rounded-full transition-transform duration-75 active:scale-90 ${
                        cannonReady ? "hover:brightness-110" : "opacity-70"
                      }`}
                      style={touchShield}
                      onContextMenu={blockMenu}
                      onDragStart={blockMenu}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {
                          /* capture optional */
                        }
                        sim.fireCannon();
                      }}
                      onPointerUp={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onPointerCancel={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      onPointerLeave={() => {
                        /* nothing held */
                      }}
                    >
                      <UiArt file="btn-cannon.png" alt="대포" className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(0,0,0,0.4)]" fallback={<span className="text-3xl">💣</span>} />
                    </button>
                    <svg viewBox="0 0 100 100" className="pointer-events-none absolute -inset-[8px] h-[calc(100%+16px)] w-[calc(100%+16px)] -rotate-90" aria-hidden="true">
                      <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(10,10,14,0.5)" strokeWidth="7" />
                      <circle
                        cx="50"
                        cy="50"
                        r="47"
                        pathLength={100}
                        fill="none"
                        stroke="#ffe14a"
                        strokeWidth="7"
                        strokeDasharray={`${Math.max(0, 100 - (hud.cannonCool / CANNON_COOLDOWN) * 100)} 100`}
                      />
                    </svg>
                  </div>
                ) : (
                  <div className="relative flex items-center justify-center">
                    <button
                      type="button"
                      aria-label="점프"
                      data-testid="jump-button"
                      className={`relative flex h-[clamp(60px,17vw,88px)] w-[clamp(60px,17vw,88px)] items-center justify-center rounded-full transition-transform duration-75 active:scale-90 ${
                        hud.grounded ? "hover:brightness-110 drop-shadow-[0_0_10px_rgba(255,225,74,0.55)]" : "opacity-60 saturate-50"
                      }`}
                      style={touchShield}
                      onContextMenu={blockMenu}
                      onDragStart={blockMenu}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {
                          /* capture optional */
                        }
                        sim.pressJump();
                      }}
                      onPointerUp={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        sim.releaseJump();
                      }}
                      onPointerCancel={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        sim.releaseJump();
                      }}
                      onPointerLeave={() => sim.releaseJump()}
                      onLostPointerCapture={() => sim.releaseJump()}
                    >
                      <UiArt file="btn-jump.png" alt="점프" className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(0,0,0,0.4)]" fallback={<span className="text-3xl">⬆</span>} />
                    </button>
                    <svg viewBox="0 0 100 100" className="pointer-events-none absolute -inset-[8px] h-[calc(100%+16px)] w-[calc(100%+16px)] -rotate-90" aria-hidden="true">
                      <circle cx="50" cy="50" r="47" fill="none" stroke="rgba(10,10,14,0.5)" strokeWidth="7" />
                      {hud.grounded ? (
                        <circle cx="50" cy="50" r="47" pathLength={100} fill="none" stroke="#ffe14a" strokeWidth="7" strokeDasharray="100 100" className="ready-glow" />
                      ) : null}
                    </svg>
                  </div>
                )}
                <ControlButton
                  label="오른쪽 차선"
                  testId="right-button"
                  file="btn-right.png"
                  onDown={() => {
                    holdKey("ArrowRight", true);
                    sim.nudge(1);
                    sim.holdReset();
                  }}
                  onUp={() => holdKey("ArrowRight", false)}
                />
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* pause overlay */}
      {pausedOn && hud.phase === "play" ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0b1430]/65 p-5">
          <div className="ink-modal w-full max-w-xs rounded-3xl bg-[#fff8ea] p-5 text-center text-[#1a1c1f]">
            <p className="font-display text-4xl text-[#e10600]" style={{ textShadow: "3px 3px 0 #ffd000" }}>
              일시정지
            </p>
            <button
              type="button"
              className="arcade-btn mt-4 w-full rounded-full bg-[#ffd000] py-3 font-display text-2xl"
              onClick={() => {
                paused.current = false;
                setPausedOn(false);
              }}
            >
              계속 달리기
            </button>
            <button type="button" className="ark-btn mt-2 w-full rounded-full bg-white py-2.5 font-display text-lg" onClick={play}>
              다시 시작
            </button>
            <button
              type="button"
              className="mt-2 w-full rounded-full py-2 text-sm font-bold text-[#5a5148] underline"
              onClick={() => {
                paused.current = false;
                setPausedOn(false);
                sim.toMenu();
              }}
            >
              타이틀로
            </button>
          </div>
        </div>
      ) : null}

      {/* ============================= TITLE SCREEN ============================= */}
      {hud.phase === "menu" ? (
        <div data-testid="title-screen" className="absolute inset-0 z-30 flex flex-col justify-end">
          <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end p-3">
            <div className="pointer-events-auto flex gap-1.5">
              <IconButton label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                <UiArt file={settings.muted ? "btn-mute.png" : "btn-sound.png"} alt="소리" className="h-full w-full object-contain" fallback={settings.muted ? "🔇" : "🔊"} />
              </IconButton>
              <IconButton
                label="설정"
                testId="settings-button-title"
                onClick={() => {
                  unlockAudio();
                  setSettingsOn(true);
                }}
              >
                <UiArt file="btn-settings.png" alt="설정" className="h-full w-full object-contain" fallback="⚙" />
              </IconButton>
            </div>
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#081226] via-[#081226]/40 to-transparent" />

          <div className="relative mx-auto w-full max-w-lg px-3 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-5">
            <div className="text-center">
              <p className="mb-1.5 inline-block -rotate-2 rounded-full border-[3px] border-[#111] bg-[#ff3b3b] px-3 py-0.5 text-[11px] font-black tracking-wide text-white shadow-[3px_3px_0_#111] sm:text-xs">
                🌧️ 비 오는 도시 질주 레이싱
              </p>
              <div className="relative mx-auto w-fit -rotate-2">
                <div className="comic-banner rounded-2xl px-3 py-1.5 sm:px-5">
                  <h1
                    className="font-display text-[clamp(38px,12.2vw,76px)] leading-[0.95] tracking-tight text-[#1a120c]"
                    style={{ textShadow: "3px 3px 0 #fff6a8" }}
                  >
                    박서준 차차차
                  </h1>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2 text-[11px] font-black sm:text-sm">
                <span className="ink-chip rounded-full bg-[#ffe14a] px-2.5 py-0.5 text-[#14181d]">🏆 최고 {garage.best.toLocaleString()}</span>
                <span className="ink-chip flex items-center gap-1 rounded-full bg-[#fff8ea] px-2.5 py-0.5 text-[#14181d]">
                  <CoinIcon /> {garage.wallet}
                </span>
                <span data-testid="title-difficulty" className="ink-chip rounded-full bg-[#14181d] px-2.5 py-0.5 text-[#7fe9ff]">
                  {diff.emoji} 난이도 {diff.label}
                </span>
                <button
                  type="button"
                  data-testid="leaderboard-button"
                  onClick={() => {
                    unlockAudio();
                    setBoardOpen(true);
                    void lb.refresh();
                  }}
                  className="ink-chip rounded-full bg-[#14181d] px-3 py-0.5 font-black text-[#ffe14a] transition-transform active:scale-95"
                >
                  🏆 리더보드
                </button>
              </div>
            </div>

            <button
              type="button"
              data-testid="start-button"
              onClick={play}
              className="arcade-btn mt-4 h-[clamp(64px,18.5vw,86px)] w-full rounded-full bg-gradient-to-b from-[#ffe14a] via-[#ffc21a] to-[#ff8a1a] font-display text-[clamp(28px,9vw,44px)] text-[#1a120c]"
            >
              달려라! 🏁
            </button>
            <p className="mt-2 text-center text-[10px] font-bold text-white/80 sm:text-xs" style={{ textShadow: "0 1px 2px #000" }}>
              ←→ 차선 · ↑/Space 점프 · Shift/B 터보 · 🛡탱크/⚡스포츠/🚀점프대 아이템!
            </p>
          </div>
        </div>
      ) : null}

      {/* ============================= RESULT SCREEN ============================= */}
      {/* v8(2027-01-01): 결과 요약 + 다시 달리기 / 타이틀로 / 랭킹 보기 버튼이 스크롤 없이 한 화면에.
         긴 리더보드 목록과 닉네임 편집기는 `🏆 랭킹 보기` 모달로 분리했다. */}
      {hud.phase === "over" && result ? (
        <div data-testid="result-screen" className="absolute inset-0 z-30 flex items-center justify-center bg-[#0b1430]/75 p-2 sm:p-4">
          <div className="result-pop ink-modal relative flex max-h-[96dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-[#fff8ea] text-[#1a1c1f]">
            <div className="relative flex shrink-0 items-center justify-between border-b-[3px] border-[#111] bg-gradient-to-r from-[#ffe14a] to-[#ff9a1a] px-4 py-1.5">
              <p className="font-display text-[clamp(22px,6.5vw,34px)] leading-none text-[#e10600]" style={{ textShadow: "2px 2px 0 #fff6a8" }}>
                주행 끝!
              </p>
              <span className="ink-chip rounded-full bg-[#fff8ea] px-2.5 py-0.5 text-[10px] font-black text-[#1a120c] sm:text-xs">
                {result.km >= 10 ? Math.round(result.km) : result.km.toFixed(2)} km
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-2.5 sm:p-3" data-testid="result-body">
              <ResultSummary state={lb} score={result.score} bestNew={result.bestNew} />
              <div className="mt-2 grid grid-cols-4 gap-1.5 text-[10px] font-bold sm:text-xs" data-testid="result-stats">
                <Stat label="주행 거리" value={`${result.km >= 10 ? Math.round(result.km) : result.km.toFixed(2)}km`} />
                <Stat label="최고 기록" value={result.best.toLocaleString()} />
                <Stat label="추월" value={`${result.passes}대`} />
                <Stat label="스매시" value={`${result.smash}대`} />
                <Stat label="이번 코인" value={`🪙+${result.gold}`} />
                <Stat label="보유 코인" value={`🪙${result.wallet}`} />
                <Stat label="최고 콤보" value={`×${result.comboBest}`} />
                <Stat label="체크포인트" value={`${result.checkpoints}개`} />
              </div>
            </div>
            {/* 버튼 바는 스크롤 영역 밖(shrink-0) — 작은 화면에서도 항상 바로 보인다 */}
            <div className="shrink-0 border-t-2 border-[#111]/15 bg-[#fff8ea] px-2.5 pt-2 pb-[max(10px,env(safe-area-inset-bottom))] sm:px-3" data-testid="result-actions">
              <button
                type="button"
                data-testid="retry-button"
                onClick={play}
                className="arcade-btn w-full rounded-full bg-gradient-to-b from-[#ffe14a] to-[#ff9a1a] py-2.5 font-display text-[clamp(22px,6.5vw,30px)] leading-none text-[#1a120c]"
              >
                다시 달리기! 🔁
              </button>
              <div className="mt-1.5 flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="result-title-button"
                  className="ark-btn flex-1 rounded-full bg-white py-2 font-display text-[17px] leading-none text-[#1a120c] sm:text-lg"
                  onClick={() => {
                    unlockAudio();
                    setBoardOpen(false);
                    sim.toMenu();
                  }}
                >
                  🏠 타이틀로
                </button>
                <button
                  type="button"
                  data-testid="result-leaderboard-open"
                  className="ark-btn flex-1 rounded-full bg-[#14181d] py-2 font-display text-[17px] leading-none text-[#ffe14a] sm:text-lg"
                  onClick={() => {
                    unlockAudio();
                    setBoardOpen(true);
                    void lb.refresh();
                  }}
                >
                  🏆 랭킹 보기
                </button>
                <IconButton label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                  <UiArt file={settings.muted ? "btn-mute.png" : "btn-sound.png"} alt="소리" className="h-full w-full object-contain" fallback={settings.muted ? "🔇" : "🔊"} />
                </IconButton>
                <IconButton label="설정" onClick={() => { unlockAudio(); setSettingsOn(true); }}>
                  <UiArt file="btn-settings.png" alt="설정" className="h-full w-full object-contain" fallback="⚙" />
                </IconButton>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ============================= LEADERBOARD MODAL ============================= */}
      {boardOpen ? <LeaderboardModal state={lb} onClose={() => setBoardOpen(false)} /> : null}

      {/* ============================= SETTINGS ============================= */}
      {settingsOn ? (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-3"
          data-testid="settings-panel"
          onClick={(e) => {
            if (e.target === e.currentTarget) setSettingsOn(false);
          }}
        >
          <div className="ink-modal flex max-h-[92dvh] w-full max-w-sm flex-col overflow-hidden rounded-3xl bg-[#fff8ea] text-[#1a1c1f]">
            <div className="flex shrink-0 items-center justify-between border-b-[3px] border-[#111] bg-gradient-to-r from-[#ffe14a] to-[#ff9a1a] px-4 py-2">
              <p className="font-display text-[clamp(24px,7vw,32px)] leading-none text-[#e10600]" style={{ textShadow: "2px 2px 0 #fff6a8" }}>
                ⚙ 설정
              </p>
              <button
                type="button"
                data-testid="settings-close"
                aria-label="설정 닫기"
                onClick={() => setSettingsOn(false)}
                className="ink-chip flex size-8 items-center justify-center rounded-full bg-white text-lg font-black text-[#14181d]"
              >
                ✕
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-3">
              <p className="mb-1 text-[10px] font-black tracking-widest text-[#7b7066]">🎚 난이도</p>
              <div className="grid grid-cols-2 gap-1.5" data-testid="difficulty-options">
                {DIFFICULTY_ORDER.map((id) => {
                  const d = DIFFICULTIES[id];
                  const on = settings.difficulty === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      data-testid={`difficulty-${id}`}
                      aria-pressed={on}
                      onClick={() => patchSettings({ difficulty: id })}
                      className={`rounded-2xl border-[2.5px] px-2 py-1.5 text-left transition-transform active:translate-y-[2px] ${
                        on
                          ? "scale-[1.02] border-[#111] bg-[#ffd000] text-[#14181d] shadow-[2px_2px_0_#111]"
                          : "border-[#cfc4b2] bg-white/70 text-[#4a4239]"
                      }`}
                    >
                      <span className="block font-display text-[18px] leading-none">
                        {d.emoji} {d.label}
                      </span>
                      <span className="mt-0.5 block text-[10px] leading-tight font-bold opacity-80">{d.short}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[10px] leading-snug font-bold text-[#7b7066]">
                난이도별로 트래픽 밀도·속도, 콤보 유지 시간, 근접 판정 폭, 연료 소모, 차선 변경 속도, 점수 배율이 달라져요. (쉬움 ×0.8 · 보통 ×1.0 · 어려움 ×1.3 · 지옥 ×1.7)
              </p>
              <p className="mt-3 mb-1 text-[10px] font-black tracking-widest text-[#7b7066]">✨ 그래픽 품질 (비 오는 도시 8대 효과)</p>
              <div className="grid grid-cols-3 gap-1.5" data-testid="gfx-quality-options">
                {(
                  [
                    { id: "auto", label: "🔄 자동", short: "선명하게" },
                    { id: "high", label: "🌟 높음", short: "전체 효과" },
                    { id: "low", label: "🍃 낮음", short: "가볍게" },
                  ] as const
                ).map((opt) => {
                  const on = settings.gfx === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`gfx-quality-${opt.id}`}
                      aria-pressed={on}
                      onClick={() => patchSettings({ gfx: opt.id })}
                      className={`rounded-2xl border-[2.5px] px-1.5 py-1.5 text-center transition-transform active:translate-y-[2px] ${
                        on
                          ? "scale-[1.02] border-[#111] bg-[#7fe9ff] text-[#14181d] shadow-[2px_2px_0_#111]"
                          : "border-[#cfc4b2] bg-white/70 text-[#4a4239]"
                      }`}
                    >
                      <span className="block font-display text-[16px] leading-none">{opt.label}</span>
                      <span className="mt-0.5 block text-[10px] leading-tight font-bold opacity-80">{opt.short}</span>
                    </button>
                  );
                })}
              </div>
              <p className="mt-1.5 text-[10px] leading-snug font-bold text-[#7b7066]">
                높음: PBR 재질·평면 반사·Bloom·모션블러·컬러 그레이딩·그림자·풀 파티클(화면 해상도 최대 2.5배). 자동: 폰·태블릿에서는 평면 반사·Bloom·모션블러·그림자를 끄고 컴포저 없이 가볍게 직접 렌더하며(픽셀 예산 안에서 선명한 해상도 유지, 프레임이 낮으면 한 단계 더 자동 강등), PC는 높음. 낮음: 같은 경량 경로에 해상도·파티클을 더 줄여 오래된 기기에서도 빠릿하게.
              </p>
              <ToggleRow label="🔇 전체 음소거" testId="toggle-muted" checked={settings.muted} onChange={(v) => patchSettings({ muted: v })} />
              <p className="mt-3 mb-1 text-[10px] font-black tracking-widest text-[#7b7066]">🔊 개별 볼륨 (0~100%)</p>

              <ToggleRow
                label="🎵 배경음악 (BGM)"
                testId="toggle-bgm"
                checked={settings.bgm}
                onChange={(v) => {
                  unlockAudio();
                  patchSettings({ bgm: v });
                }}
              />
              <VolumeRow
                label="배경음 크기"
                testId="bgm-volume"
                value={settings.bgmVol}
                disabled={!settings.bgm || settings.muted}
                accent="#4aa3d8"
                onChange={(v) => patchSettings({ bgmVol: v })}
              />

              <ToggleRow
                label="🔔 효과음 (SFX)"
                testId="toggle-sfx"
                checked={settings.sfx}
                onChange={(v) => {
                  unlockAudio();
                  patchSettings({ sfx: v });
                  if (v) playPreview();
                }}
              />
              <VolumeRow
                label="효과음 크기"
                testId="sfx-volume"
                value={settings.sfxVol}
                disabled={!settings.sfx || settings.muted}
                accent="#ff9a1a"
                hint="슬라이더를 움직이면 미리듣기 소리가 재생돼요"
                onChange={(v) => {
                  patchSettings({ sfxVol: v });
                  previewThrottled();
                }}
              />

              <ToggleRow
                label="🗣️ 응원 보이스 (박서준!)"
                testId="toggle-voice"
                checked={settings.voice}
                onChange={(v) => {
                  if (v) unlockAudio();
                  patchSettings({ voice: v });
                }}
              />
              <VolumeRow
                label="보이스 크기"
                testId="voice-volume"
                value={settings.voiceVol}
                disabled={!settings.voice || settings.muted}
                accent="#e2677f"
                hint="큰 순간에만 재생 (최소 9초 간격)"
                onChange={(v) => patchSettings({ voiceVol: v })}
              />

              <button
                type="button"
                data-testid="settings-done"
                className="arcade-btn mt-4 w-full rounded-full bg-[#ffd000] py-2.5 font-display text-2xl text-[#1a120c]"
                onClick={() => setSettingsOn(false)}
              >
                닫기
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

/* ------------------------------------------------------------------ */
/* Small UI pieces                                                     */
/* ------------------------------------------------------------------ */

const strokeStyle = { WebkitTextStroke: "5px #14181d", paintOrder: "stroke fill" } as const;

/** UI art asset slot: renders the compressed WebP from /ui/ (2027-01-01 압축), falls back if missing. */
function UiArt({ file, alt, className, fallback }: { file: string; alt: string; className?: string; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback ?? null}</>;
  return (
    <img
      src={pub(`/ui/${file.replace(/\.png$/i, ".webp")}`)}
      alt={alt}
      draggable={false}
      style={imgShield}
      className={`pointer-events-none select-none ${className ?? ""}`}
      onError={() => setFailed(true)}
      onDragStart={blockMenu}
      onContextMenu={blockMenu}
    />
  );
}

function comboBadgeClass(combo: number) {
  if (combo >= 7) return "bg-gradient-to-r from-[#ff3b1a] via-[#ffd21a] to-[#ff3b1a] scale-110";
  if (combo >= 5) return "bg-gradient-to-r from-[#ff9a1a] to-[#ffe14a] scale-105";
  if (combo >= 3) return "bg-[#ffb347]";
  return "bg-[#ffe14a]";
}

function calloutClass(kind: string, combo: number) {
  /* v3: compact, crisp callouts — never cover the road ahead */
  if (kind === "break") return "callout-break text-[clamp(26px,7.2vw,56px)] text-[#ff3b3b]";
  if (kind === "milestone") return "callout-milestone text-[clamp(24px,7.6vw,58px)] text-[#fff6a8]";
  if (kind === "crash") return "callout-crash text-[clamp(40px,12vw,84px)] text-[#ff3b3b]";
  if (kind === "cp") return "callout-cp text-[clamp(22px,6.5vw,46px)] text-[#7fe9ff]";
  if (kind === "turbo") return "callout-turbo text-[clamp(26px,8vw,56px)] text-[#ffb347]";
  if (kind === "fever") return "callout-fever text-[clamp(30px,9vw,64px)] text-[#ffe14a]";
  if (kind === "tank") return "callout-tank text-[clamp(28px,8.5vw,60px)] text-[#b6ff6a]";
  if (kind === "sport") return "callout-sport text-[clamp(28px,8.5vw,60px)] text-[#39e6ff]";
  if (kind === "stunt") return "callout-stunt text-[clamp(22px,6.5vw,48px)] text-[#7fe9ff]";
  if (kind === "smash") return "callout-smash text-[clamp(26px,7.5vw,54px)] text-[#ff7ad9]";
  if (kind === "combo") {
    if (combo >= 3) return "callout-big text-[clamp(26px,8vw,56px)] text-[#ff8a1e]";
    return "text-[clamp(24px,7.5vw,52px)] text-[#ffe14a]";
  }
  return "text-[clamp(20px,6vw,40px)] text-[#7fdcff]";
}

function IconButton({ label, onClick, children, testId }: { label: string; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      className="flex size-9 items-center justify-center rounded-full transition-transform duration-75 hover:brightness-110 active:scale-90 sm:size-11"
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ControlButton({
  label,
  file,
  testId,
  onDown,
  onUp,
}: {
  label: string;
  file: string;
  testId?: string;
  onDown: () => void;
  onUp: () => void;
}) {
  const activePointer = useRef<number | null>(null);
  const release = (id?: number) => {
    if (activePointer.current === null) return;
    if (id !== undefined && activePointer.current !== id) return;
    activePointer.current = null;
    onUp();
  };
  return (
    <button
      type="button"
      aria-label={label}
      data-testid={testId}
      className="flex h-[clamp(68px,20vw,98px)] w-[clamp(68px,20vw,98px)] items-center justify-center rounded-full transition-transform duration-75 hover:brightness-110 active:scale-90"
      style={touchShield}
      onContextMenu={blockMenu}
      onDragStart={blockMenu}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        /* per-button pointer capture keeps left + turbo multitouch independent */
        if (activePointer.current !== null) return;
        activePointer.current = e.pointerId;
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          /* capture optional */
        }
        onDown();
      }}
      onPointerUp={(e) => {
        e.preventDefault();
        e.stopPropagation();
        release(e.pointerId);
      }}
      onPointerCancel={(e) => release(e.pointerId)}
      onPointerLeave={(e) => release(e.pointerId)}
      onLostPointerCapture={(e) => release(e.pointerId)}
    >
      <UiArt file={file} alt={label} className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(0,0,0,0.4)]" fallback={<span className="text-3xl">{label === "왼쪽 차선" ? "◀" : "▶"}</span>} />
    </button>
  );
}

function ToggleRow({
  label,
  checked,
  onChange,
  testId,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-testid={testId}
      onClick={() => onChange(!checked)}
      className="mt-2 flex w-full items-center justify-between gap-2 rounded-2xl border-[2.5px] border-[#111] bg-white/75 px-3 py-2 text-left text-[13px] font-black text-[#1a1c1f] shadow-[2px_2px_0_#111] active:translate-y-[2px] active:shadow-none"
    >
      <span>{label}</span>
      <span
        className={`relative h-6 w-11 shrink-0 rounded-full border-[2.5px] border-[#111] transition-colors ${
          checked ? "bg-[#ffb21a]" : "bg-[#d8cfc0]"
        }`}
      >
        <span
          className={`absolute top-[1px] size-[18px] rounded-full border-2 border-[#111] bg-white transition-all ${
            checked ? "left-[19px]" : "left-[1px]"
          }`}
        />
      </span>
    </button>
  );
}

function VolumeRow({
  label,
  value,
  disabled,
  onChange,
  testId,
  accent = "#ff9a1a",
  hint,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  onChange: (v: number) => void;
  testId?: string;
  accent?: string;
  hint?: string;
}) {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return (
    <label
      className={`mt-2 block rounded-2xl border-[2.5px] border-[#111] bg-white/75 px-3 py-2 shadow-[2px_2px_0_#111] select-none ${
        disabled ? "opacity-45" : ""
      }`}
    >
      <span className="flex items-center justify-between text-[12px] font-black text-[#1a1c1f]">
        <span>{label}</span>
        <span data-testid={testId ? `${testId}-value` : undefined} className="font-display text-[15px] leading-none text-[#e10600]">
          {pct}%
        </span>
      </span>
      <span className="relative mt-2 block h-7">
        <span className="absolute inset-x-0 top-1/2 block h-3 -translate-y-1/2 rounded-full border-[2px] border-[#111] bg-[#1b1e24]" />
        <span
          className="absolute top-1/2 left-0 block h-3 -translate-y-1/2 rounded-full"
          style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${accent}, #ffe14a)` }}
        />
        <span
          className="pointer-events-none absolute top-1/2 block size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-[2.5px] border-[#111] bg-white shadow-[1px_2px_0_#111]"
          style={{ left: `calc(4% + ${pct * 0.92}%)` }}
        />
        <input
          data-testid={testId}
          type="range"
          min={0}
          max={100}
          value={pct}
          disabled={disabled}
          aria-label={label}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </span>
      {hint ? <span className="mt-1 block text-[10px] font-bold text-[#7b7066]">{hint}</span> : null}
    </label>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border-2 border-[#111] bg-[#f1e6d2] px-2.5 py-1.5 shadow-[2px_2px_0_#111]">
      <p className="text-[9px] font-bold text-[#7b7066] sm:text-[10px]">{label}</p>
      <p className="text-[13px] font-bold text-[#1a1c1f] sm:text-sm">{value}</p>
    </div>
  );
}

function CoinIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 32 32" aria-hidden="true" className="inline-block">
      <circle cx="16" cy="16" r="13" fill="#ffd000" stroke="#111" strokeWidth="3.5" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#b87a00" strokeWidth="3" />
    </svg>
  );
}

function FlameIcon({ color = "#ff8a1a" }: { color?: string }) {
  return (
    <svg width="12" height="14" viewBox="0 0 24 28" aria-hidden="true" className="inline-block">
      <path d="M12 1 C14 8 21 10 21 18 A9 9 0 0 1 3 18 C3 13 7 11 8 6 C10 9 11 9 12 1 Z" fill={color} stroke="#111" strokeWidth="2.5" strokeLinejoin="round" />
      <path d="M12 15 C14 18 16 19 16 22 A4 4 0 0 1 8 22 C8 20 10 19 12 15 Z" fill="#fff6a8" />
    </svg>
  );
}

function CarMiniIcon() {
  return (
    <svg width="18" height="12" viewBox="0 0 36 24" aria-hidden="true" className="shrink-0">
      <path d="M3 16 L6 10 L13 8 L17 4 L25 4 L28 8 L33 10 L33 16 Z" fill="#ffe14a" stroke="#111" strokeWidth="3" strokeLinejoin="round" />
      <circle cx="10" cy="17" r="3.2" fill="#111" />
      <circle cx="26" cy="17" r="3.2" fill="#111" />
    </svg>
  );
}
