import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RaceCanvas } from "@/game/RaceCanvas";
import { unlockAudio } from "@/game/audio";
import { getSettings, hydrateSettings, updateSettings, type Settings } from "@/game/settings";
import { installControls, sim } from "@/game/sim";
import { useHud } from "@/game/store";
import { VEHICLES, hydrateGarage, nextUnlock, vehicleById, useGarage, type VehicleId } from "@/game/vehicles";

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
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const paused = useRef(false);
  const toastTimer = useRef(0);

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

  const flashToast = useCallback((text: string) => {
    const id = Date.now();
    setToast({ id, text });
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1800);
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

  function selectVehicle(id: VehicleId) {
    unlockAudio();
    const def = vehicleById(id);
    if (garage.wallet < def.unlock) {
      flashToast(`🪙 코인 ${def.unlock - garage.wallet}개 더 모으면 열려요!`);
      return;
    }
    garage.setVehicle(id);
    flashToast(`${def.badge} ${def.name} 선택!`);
  }

  const kmLabel = hud.km >= 10 ? `${Math.round(hud.km)} km` : `${hud.km.toFixed(2)} km`;
  const kmh = Math.round(hud.speed * 3.6);
  const fuelColor = hud.fuel > 50 ? "#6dff4a" : hud.fuel > 25 ? "#ffe14a" : "#ff4a3a";
  const fuelLow = hud.fuel <= 25;
  const showSwipe = hud.phase === "play" && !pausedOn;
  const selectedDef = vehicleById(garage.vehicleId);
  const next = nextUnlock(garage.wallet);
  const result = hud.result;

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

      {/* turbo speed lines + flash + low fuel vignette */}
      {hud.phase === "play" && hud.boosting ? <div className="speedlines pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && hud.boosting ? <div className="turbo-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.phase === "play" && fuelLow ? <div className="fuel-vignette pointer-events-none absolute inset-0 z-[5]" /> : null}
      {hud.callout && (hud.calloutKind === "cp" || hud.calloutKind === "turbo") ? (
        <div key={`flash-${hud.calloutId}`} className="fx-flash pointer-events-none absolute inset-0 z-[6]" />
      ) : null}

      {/* ============================= IN-GAME HUD ============================= */}
      {hud.phase === "play" ? (
        <div data-testid="hud" className="pointer-events-none absolute inset-0 z-20">
          <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-black/50 via-black/15 to-transparent" />
          {/* top left: score / best / coins / fuel */}
          <div className="absolute top-2 left-2 z-30 sm:top-3 sm:left-3">
            <p className="font-display text-[clamp(30px,8vw,54px)] leading-none text-white" style={strokeStyle}>
              {hud.score.toLocaleString()}
            </p>
            <div className="mt-1 flex items-center gap-2 text-[11px] font-bold sm:text-xs">
              <span className="rounded-full bg-black/40 px-2 py-0.5 text-white/90">최고 {hud.best.toLocaleString()}</span>
              <span className="flex items-center gap-1 rounded-full bg-black/40 px-2 py-0.5 text-[#ffe14a]">
                <CoinIcon /> {hud.gold}
              </span>
            </div>
            <div className="mt-2 w-[min(46vw,210px)]">
              <div className="mb-0.5 flex items-center justify-between text-[9px] font-bold text-white/90">
                <span style={{ textShadow: "0 1px 2px #000" }}>연료</span>
                <span style={{ textShadow: "0 1px 2px #000" }}>{Math.round(hud.fuel)}%</span>
              </div>
              <div className="h-3.5 overflow-hidden rounded-full border-2 border-[#14181d] bg-black/50 shadow-[0_2px_0_rgba(0,0,0,0.35)]">
                <div
                  className={`h-full rounded-full transition-[width] duration-150 ${fuelLow ? "animate-pulse" : ""}`}
                  style={{ width: `${Math.max(0, Math.min(100, hud.fuel))}%`, background: fuelColor }}
                />
              </div>
            </div>
          </div>

          {/* top center: combo badge */}
          <div className="absolute top-2 left-1/2 z-30 -translate-x-1/2">
            {hud.combo > 0 ? (
              <div
                key={hud.combo}
                className="combo-badge flex items-center gap-1.5 rounded-full border-2 border-[#14181d] bg-[#ffe14a] px-3 py-1 font-display text-[clamp(16px,4.6vw,24px)] leading-none text-[#1a120c] shadow-[0_3px_0_rgba(0,0,0,0.4)]"
              >
                <span>{hud.comboName}</span>
                <span className="text-[#e10600]">×{hud.combo}</span>
              </div>
            ) : null}
          </div>

          {/* top right: buttons + speed + distance */}
          <div className="absolute top-2 right-2 z-30 flex flex-col items-end sm:top-3 sm:right-3">
            <div className="pointer-events-auto flex items-center gap-1.5">
              <IconButton label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                {settings.muted ? "🔇" : "🔊"}
              </IconButton>
              <IconButton label={pausedOn ? "계속" : "일시정지"} onClick={togglePause}>
                {pausedOn ? "▶" : "Ⅱ"}
              </IconButton>
              <IconButton
                label="설정"
                onClick={() => {
                  unlockAudio();
                  setSettingsOn(true);
                }}
              >
                ⚙
              </IconButton>
            </div>
            <p className="mt-1 font-display text-[clamp(22px,6.5vw,38px)] leading-none text-white" style={strokeStyle}>
              {kmh}
              <span className="ml-1 text-[10px] font-bold sm:text-xs">km/h</span>
            </p>
            <p className="mt-0.5 text-[11px] font-bold text-white/90" style={{ textShadow: "0 1px 2px #000" }}>
              {kmLabel}
            </p>
            {hud.slip ? (
              <p className="mt-1 rounded-full bg-[#0c5f9e]/80 px-2 py-0.5 text-[10px] font-bold text-[#9ee6ff]">💨 슬립스트림</p>
            ) : null}
          </div>

          {/* callout */}
          {hud.callout ? (
            <div
              key={hud.calloutId}
              className={`callout pointer-events-none absolute top-[21%] left-1/2 z-30 -translate-x-1/2 text-center font-display whitespace-nowrap ${calloutClass(hud.calloutKind, hud.combo)}`}
            >
              {hud.callout}
            </div>
          ) : null}

          {/* floaters */}
          <div className="pointer-events-none absolute inset-0 z-10">
            {hud.floaters.map((floater) => (
              <span
                key={floater.id}
                className={`absolute top-[44%] font-display text-[clamp(20px,5vw,32px)] ${TONE_CLASS[floater.tone] ?? "text-white"}`}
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

          {/* bottom touch controls */}
          {showSwipe ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-0 z-30 flex items-end justify-between gap-2 px-2 pb-[max(8px,env(safe-area-inset-bottom))] sm:px-4">
              <div className="pointer-events-auto flex items-end gap-2">
                <ControlButton label="왼쪽 차선" onDown={() => { holdKey("ArrowLeft", true); sim.nudge(-1); sim.holdReset(); }} onUp={() => holdKey("ArrowLeft", false)}>
                  <Chevron dir="left" />
                </ControlButton>
                <ControlButton label="오른쪽 차선" onDown={() => { holdKey("ArrowRight", true); sim.nudge(1); sim.holdReset(); }} onUp={() => holdKey("ArrowRight", false)}>
                  <Chevron dir="right" />
                </ControlButton>
              </div>
              <p className="pointer-events-none hidden pb-6 text-center text-[11px] font-bold text-white/75 md:block">
                ←→ 차선 · ↑ / Space 점프 · Shift / B 터보
              </p>
              <div className="pointer-events-auto flex items-end gap-2">
                <button
                  type="button"
                  aria-label="터보"
                  data-testid="turbo-button"
                  className={`relative flex h-[clamp(60px,17vw,86px)] w-[clamp(60px,17vw,86px)] flex-col items-center justify-center rounded-full border-4 border-[#14181d] bg-gradient-to-b from-[#ff8a1a] to-[#e5352c] font-display text-[clamp(12px,3vw,16px)] leading-none text-white shadow-[0_4px_0_rgba(0,0,0,0.45)] active:translate-y-0.5 active:shadow-none ${
                    hud.turbo <= 0 ? "opacity-50 grayscale" : ""
                  } ${hud.boosting ? "ring-4 ring-[#ffe14a] animate-pulse" : ""}`}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    sim.requestTurbo();
                  }}
                >
                  <span className="text-[clamp(18px,5vw,26px)] leading-none">🔥</span>
                  <span>터보</span>
                  <span className="absolute -top-2 left-1/2 flex -translate-x-1/2 gap-0.5">
                    {Array.from({ length: hud.maxTurbo }, (_, i) => (
                      <i
                        key={i}
                        className={`block h-1.5 w-2.5 rounded-sm border border-[#14181d] ${i < hud.turbo ? "bg-[#ffe14a]" : "bg-black/50"}`}
                      />
                    ))}
                  </span>
                </button>
                <ControlButton
                  label="점프"
                  variant="jump"
                  onDown={() => sim.pressJump()}
                  onUp={() => sim.releaseJump()}
                >
                  <JumpIcon />
                </ControlButton>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* pause overlay */}
      {pausedOn && hud.phase === "play" ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0b1430]/60 p-5">
          <div className="w-full max-w-xs rounded-3xl border-4 border-[#14181d] bg-[#fff8ea] p-5 text-center text-[#1a1c1f] shadow-2xl">
            <p className="font-display text-3xl text-[#e10600]">일시정지</p>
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
            <button
              type="button"
              className="mt-2 w-full rounded-full border-2 border-[#1a120c] bg-white py-2.5 font-display text-lg"
              onClick={play}
            >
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
              차량 선택으로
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
                {settings.muted ? "🔇" : "🔊"}
              </IconButton>
              <IconButton
                label="설정"
                onClick={() => {
                  unlockAudio();
                  setSettingsOn(true);
                }}
              >
                ⚙
              </IconButton>
            </div>
          </div>
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#081226] via-[#081226]/45 to-transparent" />

          <div className="relative mx-auto w-full max-w-lg px-3 pb-[max(12px,env(safe-area-inset-bottom))] sm:px-5">
            <div className="text-center">
              <p className="mb-1 inline-block rounded-full border-2 border-black/50 bg-[#ff3b3b] px-3 py-0.5 text-[11px] font-bold tracking-wide text-white shadow sm:text-xs">
                🏖️ 해안도로 질주 레이싱
              </p>
              <h1 className="title-glow font-display text-[clamp(46px,14.5vw,86px)] leading-[0.95] tracking-tight" style={titleStroke}>
                박서준 차차차
              </h1>
              <div className="mt-1.5 flex items-center justify-center gap-2 text-[11px] font-bold sm:text-sm">
                <span className="rounded-full bg-black/45 px-2.5 py-0.5 text-white">🏆 최고 {garage.best.toLocaleString()}</span>
                <span className="rounded-full bg-black/45 px-2.5 py-0.5 text-[#ffe14a]">
                  <CoinIcon /> {garage.wallet}
                </span>
              </div>
            </div>

            {/* vehicle chips */}
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {VEHICLES.map((v) => {
                const unlocked = garage.wallet >= v.unlock;
                const active = garage.vehicleId === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    data-testid={`vehicle-${v.id}`}
                    data-unlocked={unlocked ? "true" : "false"}
                    aria-pressed={active}
                    className={`relative shrink-0 rounded-2xl border-2 px-2.5 py-2 text-left transition ${
                      active
                        ? "border-[#ffe14a] bg-white/25 ring-2 ring-[#ffe14a]"
                        : "border-white/40 bg-black/40 hover:bg-black/55"
                    } ${unlocked ? "" : "opacity-75"}`}
                    onClick={() => selectVehicle(v.id)}
                  >
                    <span className="flex items-center gap-1.5 text-[13px] font-bold text-white">
                      <i
                        className="inline-block h-4 w-4 rounded-full border-2 border-white/80"
                        style={{ background: v.colors[0]?.body ?? "#fff" }}
                      />
                      {v.short}
                    </span>
                    <span className="mt-0.5 block text-[10px] font-bold text-white/80">
                      {unlocked ? v.name : `🔒 🪙 ${v.unlock}`}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* color dots */}
            <div className="mt-1 flex items-center justify-center gap-2">
              <span className="text-[10px] font-bold text-white/80">{selectedDef.name}</span>
              {selectedDef.colors.map((c, i) => (
                <button
                  key={c.name}
                  type="button"
                  aria-label={`${c.name} 색상`}
                  title={c.name}
                  className={`size-6 rounded-full border-2 transition sm:size-7 ${
                    garage.colorIdx === i ? "scale-110 border-white ring-2 ring-[#ffe14a]" : "border-black/40"
                  }`}
                  style={{ background: c.body }}
                  onClick={() => {
                    unlockAudio();
                    garage.setColor(i);
                  }}
                />
              ))}
            </div>

            <button
              type="button"
              data-testid="start-button"
              onClick={play}
              className="arcade-btn mt-2.5 h-[clamp(62px,18vw,80px)] w-full rounded-full bg-gradient-to-b from-[#ffe14a] via-[#ffc21a] to-[#ff8a1a] font-display text-[clamp(28px,9vw,42px)] text-[#1a120c]"
            >
              달려라! 🏁
            </button>

            {toast ? (
              <div
                key={toast.id}
                className="toast-pop pointer-events-none absolute inset-x-0 -top-10 mx-auto w-fit rounded-full border-2 border-[#14181d] bg-white px-4 py-1.5 text-sm font-bold text-[#1a1c1f] shadow-lg"
              >
                {toast.text}
              </div>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* ============================= RESULT SCREEN ============================= */}
      {hud.phase === "over" && result ? (
        <div data-testid="result-screen" className="absolute inset-0 z-30 flex items-center justify-center bg-[#0b1430]/65 p-3">
          <div className="result-pop w-full max-w-sm rounded-3xl border-4 border-[#1a120c] bg-[#fff8ea] p-4 text-[#1a1c1f] shadow-2xl">
            <div className="flex items-center justify-between">
              <p className="font-display text-[clamp(28px,8vw,40px)] leading-none text-[#e10600]">주행 끝!</p>
              {result.bestNew ? (
                <span className="bounce-badge rounded-full border-2 border-[#1a120c] bg-[#ffe14a] px-2.5 py-1 font-display text-sm text-[#1a120c]">
                  🏆 신기록!
                </span>
              ) : null}
            </div>
            <p className="mt-1 text-[11px] font-bold text-[#6b6259]">최종 점수</p>
            <p className="font-display text-[clamp(40px,12vw,56px)] leading-none text-[#1a120c]">
              {result.score.toLocaleString()}
            </p>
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
            {next ? (
              <div className="mt-2 rounded-xl bg-[#f1e6d2] px-3 py-1.5 text-[11px] font-bold sm:text-xs">
                다음 차량 <span className="text-[#e10600]">{next.vehicle.name}</span> 까지 🪙 {next.remain}개!
                <div className="mt-1 h-2 overflow-hidden rounded-full bg-black/15">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-[#ff8a1a] to-[#ffe14a]"
                    style={{ width: `${Math.min(100, (result.wallet / next.vehicle.unlock) * 100)}%` }}
                  />
                </div>
              </div>
            ) : (
              <p className="mt-2 text-center text-[11px] font-bold text-[#6b6259]">🎉 모든 차량 해금 완료!</p>
            )}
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
                차량 바꾸기
              </button>
              <div className="flex gap-1.5">
                <IconButton light label={settings.muted ? "음소거 해제" : "음소거"} onClick={() => patchSettings({ muted: !settings.muted })}>
                  {settings.muted ? "🔇" : "🔊"}
                </IconButton>
                <IconButton light label="설정" onClick={() => setSettingsOn(true)}>
                  ⚙
                </IconButton>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {/* ============================= SETTINGS ============================= */}
      {settingsOn ? (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/55 p-4">
          <div className="w-full max-w-sm rounded-3xl border-4 border-[#14181d] bg-[#fff8ea] p-4 text-[#1a1c1f]">
            <p className="font-display text-3xl text-[#e10600]">설정</p>
            <ToggleRow label="🔇 전체 음소거" checked={settings.muted} onChange={(v) => patchSettings({ muted: v })} />
            <ToggleRow label="🎵 배경음악" checked={settings.bgm} onChange={(v) => patchSettings({ bgm: v })} />
            <VolumeRow
              label="음악 크기"
              value={settings.bgmVol}
              disabled={!settings.bgm || settings.muted}
              onChange={(v) => patchSettings({ bgmVol: v })}
            />
            <ToggleRow label="🔔 효과음" checked={settings.sfx} onChange={(v) => patchSettings({ sfx: v })} />
            <VolumeRow
              label="효과음 크기"
              value={settings.sfxVol}
              disabled={!settings.sfx || settings.muted}
              onChange={(v) => patchSettings({ sfxVol: v })}
            />
            <ToggleRow
              label="🗣️ 응원 보이스 (박서준!)"
              checked={settings.voice}
              onChange={(v) => {
                if (v) unlockAudio();
                patchSettings({ voice: v });
              }}
            />
            <VolumeRow
              label="보이스 크기"
              value={settings.voiceVol}
              disabled={!settings.voice || settings.muted}
              onChange={(v) => patchSettings({ voiceVol: v })}
            />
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

const strokeStyle = { WebkitTextStroke: "6px #14181d", paintOrder: "stroke fill" } as const;
const titleStroke = {
  WebkitTextStroke: "8px #14181d",
  paintOrder: "stroke fill",
  color: "#ffe14a",
  textShadow: "0 8px 0 rgba(0,0,0,0.35)",
} as const;

function calloutClass(kind: string, combo: number) {
  if (kind === "crash") return "callout-crash text-[clamp(64px,20vw,140px)] text-[#ff3b3b]";
  if (kind === "cp") return "callout-cp text-[clamp(34px,10vw,72px)] text-[#7fe9ff]";
  if (kind === "turbo") return "callout-turbo text-[clamp(40px,12vw,88px)] text-[#ffb347]";
  if (kind === "smash") return "callout-smash text-[clamp(38px,11vw,84px)] text-[#ff7ad9]";
  if (kind === "combo") {
    if (combo >= 5) return "callout-big text-[clamp(46px,14vw,104px)] text-[#ff3b3b]";
    if (combo >= 3) return "callout-big text-[clamp(42px,13vw,96px)] text-[#ff8a1e]";
    return "text-[clamp(38px,12vw,86px)] text-[#ffe14a]";
  }
  return "text-[clamp(28px,8vw,52px)] text-[#7fdcff]";
}

function IconButton({
  label,
  onClick,
  children,
  light,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  light?: boolean;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex size-9 items-center justify-center rounded-full border-2 text-base transition active:scale-95 sm:size-10 ${
        light
          ? "border-[#14181d] bg-white/80 text-[#1a1c1f]"
          : "border-white/70 bg-black/45 text-white hover:bg-black/65"
      }`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function ControlButton({
  label,
  children,
  onDown,
  onUp,
  variant,
}: {
  label: string;
  children: ReactNode;
  onDown: () => void;
  onUp: () => void;
  variant?: "jump";
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`flex h-[clamp(64px,18vw,92px)] w-[clamp(64px,18vw,92px)] items-center justify-center rounded-full border-4 active:translate-y-0.5 active:shadow-none ${
        variant === "jump"
          ? "border-[#14181d] bg-gradient-to-b from-[#3fa2ff] to-[#1c5fe0] text-white shadow-[0_4px_0_rgba(0,0,0,0.45)]"
          : "border-white/80 bg-white/25 text-white shadow-[inset_0_0_0_6px_rgba(0,0,0,0.18)]"
      }`}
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
      {children}
    </button>
  );
}

function ToggleRow({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="mt-2.5 flex items-center justify-between text-sm font-bold">
      <span>{label}</span>
      <input
        type="checkbox"
        className="size-5 accent-[#e10600]"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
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
    <div className="rounded-xl bg-[#f1e6d2] px-2.5 py-1.5">
      <p className="text-[9px] font-bold text-[#7b7066] sm:text-[10px]">{label}</p>
      <p className="text-[13px] font-bold text-[#1a1c1f] sm:text-sm">{value}</p>
    </div>
  );
}

function CoinIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 32 32" aria-hidden="true" className="inline-block">
      <circle cx="16" cy="16" r="13" fill="#ffd000" stroke="#7a4a00" strokeWidth="3" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#e0a000" strokeWidth="3" />
    </svg>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  const d = dir === "left" ? "M20 6 L8 16 L20 26" : "M12 6 L24 16 L12 26";
  return (
    <svg width="60%" height="60%" viewBox="0 0 32 32" aria-hidden="true">
      <path d={d} fill="none" stroke="#fff" strokeWidth="4.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function JumpIcon() {
  return (
    <svg viewBox="0 0 64 64" className="h-[62%] w-[62%]" aria-hidden="true">
      <path d="M32 10 L50 32 H39 V52 H25 V32 H14 Z" fill="#ffe14a" stroke="#14181d" strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M10 56 H54" stroke="#fff" strokeWidth="4" strokeLinecap="round" />
    </svg>
  );
}
