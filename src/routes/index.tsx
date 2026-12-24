import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RaceCanvas } from "@/game/RaceCanvas";
import { InkOverlay } from "@/game/InkOverlay";
import { unlockAudio } from "@/game/audio";
import { pub } from "@/game/publicUrl";
import { CANNON_COOLDOWN, installControls, sim } from "@/game/sim";
import { getSettings, hydrateSettings, updateSettings, type Settings } from "@/game/settings";
import { useHud } from "@/game/store";
import { hydrateGarage, useGarage } from "@/game/vehicles";

export const Route = createFileRoute("/")({ component: Home });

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

function Home() {
  const hud = useHud();
  const garage = useGarage();
  const [ready, setReady] = useState(false);
  const [pausedOn, setPausedOn] = useState(false);
  const [settingsOn, setSettingsOn] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => getSettings());
  const paused = useRef(false);

  useEffect(() => {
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
    sim.start();
  }

  function togglePause() {
    if (sim.status !== "play") return;
    paused.current = !paused.current;
    setPausedOn(paused.current);
  }

  const kmLabel = hud.km >= 10 ? `${Math.round(hud.km)} km` : `${hud.km.toFixed(2)} km`;
  const kmh = Math.round(hud.speed * 3.6);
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

  return (
    <main
      data-phase={hud.phase}
      className="relative h-dvh w-full overflow-hidden bg-[#6fbdf7] text-white touch-none select-none"
    >
      <div className="absolute inset-0">{ready ? <RaceCanvas /> : null}</div>

      {/* ink splatter / shockwave / fever flame canvas */}
      {hud.phase !== "menu" ? <InkOverlay /> : null}

      {/* turbo speed lines + flash + low fuel vignette + fever border */}
      {hud.phase === "play" && hud.boosting ? <div className="speedlines pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.boosting ? <div className="turbo-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && fuelLow ? <div className="fuel-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.fever ? <div className="fever-border pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.fever ? <div className="fever-tint pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && sportOn ? <div className="sport-border pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.callout && (hud.calloutKind === "cp" || hud.calloutKind === "turbo" || hud.calloutKind === "fever" || hud.calloutKind === "sport") ? (
        <div key={`flash-${hud.calloutId}`} className="fx-flash pointer-events-none absolute inset-0 z-[6]" />
      ) : null}
      {hud.callout && hud.calloutKind === "combo" && hud.combo >= 5 ? (
        <div key={`flash-${hud.calloutId}`} className="fx-flash-hot pointer-events-none absolute inset-0 z-[6]" />
      ) : null}

      {/* ============================= IN-GAME HUD ============================= */}
      {hud.phase === "play" ? (
        <div data-testid="hud" className="pointer-events-none absolute inset-0 z-20">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-36 bg-gradient-to-b from-black/55 via-black/15 to-transparent" />

          {/* ------------- top bar: left fuel/coins · center score · right speed ------------- */}
          <div className="absolute inset-x-0 top-0 z-30 flex items-start justify-between gap-1 p-2 sm:gap-3 sm:p-3">
            {/* LEFT: energy gauge + coins */}
            <div className="flex flex-col gap-1.5" data-testid="hud-left">
              <div
                className={`ink-panel w-[clamp(86px,26vw,196px)] rounded-xl bg-[#fff8ea] px-1.5 py-1 text-[#14181d] sm:px-2.5 sm:py-1.5 ${
                  fuelLow ? "animate-pulse" : ""
                }`}
              >
                <div className="flex items-center justify-between text-[9px] leading-none font-black sm:text-xs">
                  <span className="flex items-center gap-1">
                    <UiArt file="icon-fuel.png" alt="연료" className="h-[14px] w-[14px] object-contain sm:h-4 sm:w-4" fallback={<FlameIcon color={fuelColor} />} />
                    연료
                  </span>
                  <span>{Math.round(hud.fuel)}%</span>
                </div>
                <div className="mt-1 h-[clamp(10px,2.8vw,15px)] overflow-hidden rounded-md border-[2.5px] border-[#111] bg-[#1b1e24]">
                  <div
                    className="h-full transition-[width] duration-150"
                    style={{
                      width: `${Math.max(0, Math.min(100, hud.fuel))}%`,
                      background: `linear-gradient(90deg, ${fuelColor2}, ${fuelColor})`,
                    }}
                  />
                </div>
              </div>
              <div className="ink-chip flex w-fit items-center gap-1 rounded-full bg-[#ffe14a] px-2 py-0.5 text-[11px] leading-none font-black text-[#14181d] sm:text-sm">
                <UiArt file="icon-coin.png" alt="코인" className="h-[16px] w-[16px] object-contain sm:h-[18px] sm:w-[18px]" fallback={<CoinIcon />} /> {hud.gold}
              </div>
            </div>

            {/* CENTER: big score + combo badge + fever gauge + checkpoint progress */}
            <div className="flex min-w-0 flex-1 flex-col items-center">
              <p className="font-display text-[clamp(24px,7vw,54px)] leading-none text-white" style={strokeStyle}>
                {hud.score.toLocaleString()}
              </p>
              <p className="mt-0.5 text-[9px] leading-none font-black text-white/90 sm:text-[11px]" style={{ textShadow: "0 1px 2px #000" }}>
                BEST {hud.best.toLocaleString()} · {kmLabel}
              </p>

              {hud.combo > 0 ? (
                <div
                  key={hud.combo}
                  data-testid="combo-badge"
                  className={`combo-badge mt-1 flex items-center gap-1 rounded-full border-[3px] border-[#111] px-2 leading-none shadow-[3px_3px_0_#111] sm:px-3 ${
                    comboBadgeClass(hud.combo)
                  }`}
                >
                  <span className="font-display text-[clamp(14px,4.2vw,24px)] text-[#14181d]" style={{ textShadow: "2px 2px 0 #fff6a8" }}>
                    {hud.comboName}
                  </span>
                  <span className="font-display text-[clamp(16px,4.6vw,26px)] text-[#e10600]">×{hud.combo}</span>
                </div>
              ) : null}

              {/* fever gauge */}
              <div className="mt-1 w-[clamp(118px,37vw,260px)]">
                <div className="h-[clamp(9px,2.6vw,14px)] overflow-hidden rounded-full border-[2.5px] border-[#111] bg-[#1b1e24] shadow-[2px_2px_0_#111]">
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
                <div className="h-[7px] flex-1 overflow-hidden rounded-full border-2 border-[#111] bg-black/50">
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
                  className={`ink-panel mt-1.5 w-[clamp(130px,42vw,280px)] rounded-xl bg-[#3d4a24] px-2 py-1 text-[#f4ffd8] ${
                    tankLow ? "animate-pulse" : ""
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] leading-none font-black tracking-widest sm:text-[11px]">
                    <span className="flex items-center gap-1">🛡️ TANK MODE</span>
                    <span>{hud.tank.toFixed(1)}s</span>
                  </div>
                  <div className="mt-1 h-[8px] overflow-hidden rounded-md border-2 border-[#111] bg-[#111]/70">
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
                  className={`ink-panel mt-1.5 w-[clamp(130px,42vw,280px)] rounded-xl bg-[#0b3a4e] px-2 py-1 text-[#d6fbff] ${
                    sportLow ? "animate-pulse" : ""
                  }`}
                >
                  <div className="flex items-center justify-between text-[9px] leading-none font-black tracking-widest sm:text-[11px]">
                    <span className="flex items-center gap-1">⚡ SPORTS MODE</span>
                    <span>{hud.sport.toFixed(1)}s</span>
                  </div>
                  <div className="mt-1 h-[8px] overflow-hidden rounded-md border-2 border-[#111] bg-[#111]/70">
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
              <p className="font-display text-[clamp(20px,5.8vw,38px)] leading-none text-white" style={strokeStyle}>
                {kmh}
                <span className="ml-0.5 text-[9px] font-bold sm:text-xs">km/h</span>
              </p>
              {hud.slip ? (
                <p className="ink-chip rounded-full bg-[#39e6ff] px-2 py-0.5 text-[9px] leading-none font-black text-[#0b2a3d] sm:text-[10px]">
                  💨 슬립스트림
                </p>
              ) : null}
            </div>
          </div>

          {/* ---------------- callout (comic balloon for 5+ combos) ---------------- */}
          {hud.callout ? (
            hud.calloutKind === "combo" && hud.combo >= 5 ? (
              <div
                key={hud.calloutId}
                data-testid="combo-balloon"
                className="callout-balloon pointer-events-none absolute top-[24%] left-1/2 z-30 -translate-x-1/2"
              >
                <div className="balloon-outline">
                  <div className="balloon-burst">
                    <span
                      className="font-display leading-none whitespace-nowrap text-[#fff6a8]"
                      style={{
                        fontSize: `clamp(${40 + Math.min(3, hud.combo - 5) * 6}px, ${12.5 + Math.min(3, hud.combo - 5) * 1.6}vw, ${96 + Math.min(3, hud.combo - 5) * 8}px)`,
                        WebkitTextStroke: "7px #111",
                        paintOrder: "stroke fill",
                      }}
                    >
                      {hud.callout}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div
                key={hud.calloutId}
                className={`callout pointer-events-none absolute top-[24%] left-1/2 z-30 -translate-x-1/2 text-center font-display whitespace-nowrap ${calloutClass(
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
                className={`absolute top-[46%] font-display text-[clamp(20px,5vw,32px)] ${TONE_CLASS[floater.tone] ?? "text-white"}`}
                style={{
                  left: `${50 + floater.x * 24}%`,
                  opacity: Math.max(0, Math.min(1, floater.life * 1.2)),
                  transform: `translate(-50%, ${-(1 - floater.life) * 54}px) scale(${0.9 + Math.min(0.25, floater.life * 0.25)})`,
                  WebkitTextStroke: "5px #1a2740",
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
              onPointerDown={onSwipeDown}
              onPointerMove={onSwipeMove}
              onPointerUp={onSwipeUp}
              onPointerCancel={onSwipeUp}
            />
          ) : null}

          {/* ---------------- bottom controls: LEFT turbo above ◀ · RIGHT jump/cannon above ▶ ---------------- */}
          {showSwipe ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-5">
              {/* left column */}
              <div className="pointer-events-auto flex flex-col items-center gap-2" data-testid="controls-left">
                <div className="relative flex items-center justify-center">
                  <button
                    type="button"
                    aria-label="터보"
                    data-testid="turbo-button"
                    className={`relative flex h-[clamp(60px,17vw,88px)] w-[clamp(60px,17vw,88px)] items-center justify-center rounded-full transition-transform duration-75 active:scale-90 ${
                      hud.turbo <= 0 ? "opacity-40 grayscale" : ""
                    } ${hud.boosting ? "animate-pulse drop-shadow-[0_0_14px_rgba(255,200,60,0.95)]" : "hover:brightness-110"}`}
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      sim.requestTurbo();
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
              <div className="pointer-events-auto flex flex-col items-center gap-2" data-testid="controls-right">
                {tankOn ? (
                  <div className="relative flex items-center justify-center">
                    <button
                      type="button"
                      aria-label="대포"
                      data-testid="cannon-button"
                      className={`relative flex h-[clamp(60px,17vw,88px)] w-[clamp(60px,17vw,88px)] items-center justify-center rounded-full transition-transform duration-75 active:scale-90 ${
                        cannonReady ? "hover:brightness-110" : "opacity-70"
                      }`}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        sim.fireCannon();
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
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        e.currentTarget.setPointerCapture(e.pointerId);
                        sim.pressJump();
                      }}
                      onPointerUp={() => sim.releaseJump()}
                      onPointerCancel={() => sim.releaseJump()}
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
          {/* ink splat decorations */}
          <div className="ink-splat pointer-events-none absolute top-[6%] -left-10 h-36 w-36 opacity-80" />
          <div className="ink-splat-neon pointer-events-none absolute top-[12%] -right-8 h-28 w-28 opacity-70" />

          <div className="relative mx-auto w-full max-w-lg px-3 pb-[max(14px,env(safe-area-inset-bottom))] sm:px-5">
            <div className="text-center">
              <p className="mb-1.5 inline-block -rotate-2 rounded-full border-[3px] border-[#111] bg-[#ff3b3b] px-3 py-0.5 text-[11px] font-black tracking-wide text-white shadow-[3px_3px_0_#111] sm:text-xs">
                🏖️ 해안도로 질주 레이싱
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
              <div className="mt-2 flex items-center justify-center gap-2 text-[11px] font-black sm:text-sm">
                <span className="ink-chip rounded-full bg-[#ffe14a] px-2.5 py-0.5 text-[#14181d]">🏆 최고 {garage.best.toLocaleString()}</span>
                <span className="ink-chip flex items-center gap-1 rounded-full bg-[#fff8ea] px-2.5 py-0.5 text-[#14181d]">
                  <CoinIcon /> {garage.wallet}
                </span>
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
      {hud.phase === "over" && result ? (
        <div data-testid="result-screen" className="absolute inset-0 z-30 flex items-center justify-center bg-[#0b1430]/70 p-3">
          <div className="result-pop ink-modal relative w-full max-w-sm overflow-hidden rounded-3xl bg-[#fff8ea] text-[#1a1c1f]">
            <div className="relative flex items-center justify-between border-b-[3px] border-[#111] bg-gradient-to-r from-[#ffe14a] to-[#ff9a1a] px-4 py-2">
              <p className="font-display text-[clamp(28px,8vw,40px)] leading-none text-[#e10600]" style={{ textShadow: "2px 2px 0 #fff6a8" }}>
                주행 끝!
              </p>
              {result.bestNew ? (
                <span className="bounce-badge ink-chip rounded-full bg-[#ff3b3b] px-2.5 py-1 font-display text-sm text-white">
                  🏆 신기록!
                </span>
              ) : null}
            </div>
            <div className="p-4">
              <p className="text-[11px] font-black text-[#6b6259]">최종 점수</p>
              <p className="font-display text-[clamp(40px,12vw,56px)] leading-none text-[#1a120c]">{result.score.toLocaleString()}</p>
              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[12px] font-bold sm:text-sm">
                <Stat label="주행 거리" value={`${result.km >= 10 ? Math.round(result.km) : result.km.toFixed(2)} km`} />
                <Stat label="최고 기록" value={result.best.toLocaleString()} />
                <Stat label="추월" value={`${result.passes}대`} />
                <Stat label="스매시" value={`${result.smash}대`} />
                <Stat label="이번 코인" value={`🪙 +${result.gold}`} />
                <Stat label="보유 코인" value={`🪙 ${result.wallet}`} />
                <Stat label="최고 콤보" value={`×${result.comboBest}`} />
                <Stat label="체크포인트" value={`${result.checkpoints}개`} />
              </div>
              <button
                type="button"
                data-testid="retry-button"
                onClick={play}
                className="arcade-btn mt-3 w-full rounded-full bg-gradient-to-b from-[#ffe14a] to-[#ff9a1a] py-3 font-display text-2xl text-[#1a120c]"
              >
                다시 달리기! 🔁
              </button>
              <div className="mt-2 flex items-center justify-between">
                <button
                  type="button"
                  className="rounded-full px-2 py-1 text-sm font-bold text-[#5a5148] underline"
                  onClick={() => {
                    unlockAudio();
                    sim.toMenu();
                  }}
                >
                  타이틀로
                </button>
                <div className="flex gap-1.5">
                  <IconButton label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                    <UiArt file={settings.muted ? "btn-mute.png" : "btn-sound.png"} alt="소리" className="h-full w-full object-contain" fallback={settings.muted ? "🔇" : "🔊"} />
                  </IconButton>
                  <IconButton label="설정" onClick={() => setSettingsOn(true)}>
                    <UiArt file="btn-settings.png" alt="설정" className="h-full w-full object-contain" fallback="⚙" />
                  </IconButton>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ============================= SETTINGS ============================= */}
      {settingsOn ? (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="ink-modal w-full max-w-sm rounded-3xl bg-[#fff8ea] p-4 text-[#1a1c1f]">
            <p className="font-display text-3xl text-[#e10600]" style={{ textShadow: "2px 2px 0 #ffd000" }}>
              설정
            </p>
            <ToggleRow label="🔇 전체 음소거" checked={settings.muted} onChange={(v) => patchSettings({ muted: v })} />
            <ToggleRow label="🎵 배경음악" checked={settings.bgm} onChange={(v) => patchSettings({ bgm: v })} />
            <VolumeRow label="음악 크기" value={settings.bgmVol} disabled={!settings.bgm || settings.muted} onChange={(v) => patchSettings({ bgmVol: v })} />
            <ToggleRow label="🔔 효과음" checked={settings.sfx} onChange={(v) => patchSettings({ sfx: v })} />
            <VolumeRow label="효과음 크기" value={settings.sfxVol} disabled={!settings.sfx || settings.muted} onChange={(v) => patchSettings({ sfxVol: v })} />
            <ToggleRow
              label="🗣️ 응원 보이스 (박서준!)"
              checked={settings.voice}
              onChange={(v) => {
                if (v) unlockAudio();
                patchSettings({ voice: v });
              }}
            />
            <VolumeRow label="보이스 크기" value={settings.voiceVol} disabled={!settings.voice || settings.muted} onChange={(v) => patchSettings({ voiceVol: v })} />
            <button
              type="button"
              className="arcade-btn mt-4 w-full rounded-full bg-[#ffd000] py-2.5 font-display text-2xl text-[#1a120c]"
              onClick={() => setSettingsOn(false)}
            >
              닫기
            </button>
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

/** UI art asset slot: renders the generated PNG from /ui/, falls back if missing. */
function UiArt({ file, alt, className, fallback }: { file: string; alt: string; className?: string; fallback?: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <>{fallback ?? null}</>;
  return <img src={pub(`/ui/${file}`)} alt={alt} draggable={false} className={className} onError={() => setFailed(true)} />;
}

function comboBadgeClass(combo: number) {
  if (combo >= 7) return "bg-gradient-to-r from-[#ff3b1a] via-[#ffd21a] to-[#ff3b1a] scale-110";
  if (combo >= 5) return "bg-gradient-to-r from-[#ff9a1a] to-[#ffe14a] scale-105";
  if (combo >= 3) return "bg-[#ffb347]";
  return "bg-[#ffe14a]";
}

function calloutClass(kind: string, combo: number) {
  if (kind === "crash") return "callout-crash text-[clamp(64px,20vw,140px)] text-[#ff3b3b]";
  if (kind === "cp") return "callout-cp text-[clamp(34px,10vw,72px)] text-[#7fe9ff]";
  if (kind === "turbo") return "callout-turbo text-[clamp(40px,12vw,88px)] text-[#ffb347]";
  if (kind === "fever") return "callout-fever text-[clamp(46px,14vw,104px)] text-[#ffe14a]";
  if (kind === "tank") return "callout-tank text-[clamp(44px,13vw,96px)] text-[#b6ff6a]";
  if (kind === "sport") return "callout-sport text-[clamp(42px,13vw,96px)] text-[#39e6ff]";
  if (kind === "stunt") return "callout-stunt text-[clamp(34px,10.5vw,80px)] text-[#7fe9ff]";
  if (kind === "smash") return "callout-smash text-[clamp(38px,11vw,84px)] text-[#ff7ad9]";
  if (kind === "combo") {
    if (combo >= 3) return "callout-big text-[clamp(42px,13vw,96px)] text-[#ff8a1e]";
    return "text-[clamp(38px,12vw,86px)] text-[#ffe14a]";
  }
  return "text-[clamp(28px,8vw,52px)] text-[#7fdcff]";
}

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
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
  onDown,
  onUp,
}: {
  label: string;
  file: string;
  onDown: () => void;
  onUp: () => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex h-[clamp(68px,20vw,98px)] w-[clamp(68px,20vw,98px)] items-center justify-center rounded-full transition-transform duration-75 hover:brightness-110 active:scale-90"
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        onDown();
      }}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      onLostPointerCapture={onUp}
    >
      <UiArt file={file} alt={label} className="h-full w-full object-contain drop-shadow-[0_3px_0_rgba(0,0,0,0.4)]" fallback={<span className="text-3xl">{label === "왼쪽 차선" ? "◀" : "▶"}</span>} />
    </button>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2.5 flex items-center justify-between text-sm font-bold">
      <span>{label}</span>
      <input type="checkbox" className="size-5 accent-[#e10600]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

function VolumeRow({
  label,
  value,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className={`mt-1 block text-xs font-bold ${disabled ? "opacity-45" : ""}`}>
      {label} {Math.round(value * 100)}
      <input
        className="mt-1 w-full accent-[#e10600]"
        type="range"
        min={0}
        max={100}
        value={Math.round(value * 100)}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value) / 100)}
      />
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
