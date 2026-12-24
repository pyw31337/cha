import { useEffect, useRef, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RaceCanvas } from "@/game/RaceCanvas";
import { unlockAudio } from "@/game/audio";
import { getSettings, updateSettings, type Settings } from "@/game/settings";
import { pub } from "@/game/publicUrl";
import { sim, installControls } from "@/game/sim";
import { useHud } from "@/game/store";

export const Route = createFileRoute("/")({ component: Home });

function holdKey(code: string, down: boolean) {
  if (down) sim.keys.add(code);
  else sim.keys.delete(code);
}

function Home() {
  const hud = useHud();
  const [ready, setReady] = useState(false);
  const [pausedOn, setPausedOn] = useState(false);
  const [settingsOn, setSettingsOn] = useState(false);
  const [settings, setSettings] = useState<Settings>(() => getSettings());
  const paused = useRef(false);

  useEffect(() => {
    const detach = installControls();
    useHud.getState().set({ best: sim.best });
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
    return () => {
      cancelAnimationFrame(frame);
      detach();
    };
  }, []);

  function play() {
    unlockAudio();
    paused.current = false;
    setPausedOn(false);
    sim.start();
  }

  const stroke = { WebkitTextStroke: "7px #14181d", paintOrder: "stroke fill" } as const;
  const kmLabel = hud.km >= 10 ? `${Math.round(hud.km)} Km` : `${hud.km.toFixed(2)} Km`;
  const segments = 16;
  const filled = Math.round((Math.max(0, Math.min(100, hud.fuel)) / 100) * segments);

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#79c8f5] text-white touch-none select-none">
      <div className="absolute inset-0">{ready ? <RaceCanvas /> : null}</div>

      <div className="pointer-events-none absolute inset-x-0 top-0 h-2 bg-black/40">
        <div className="h-full bg-[#3ec6ff]" style={{ width: `${Math.max(6, hud.fuel)}%` }} />
      </div>

      {hud.phase === "play" ? (
        <button
          type="button"
          aria-label={pausedOn ? "계속" : "일시정지"}
          className="absolute top-3 left-2 z-20 flex h-9 w-10 items-center justify-center rounded-md bg-black/45 text-white"
          onClick={() => {
            paused.current = !paused.current;
            setPausedOn(paused.current);
          }}
        >
          {pausedOn ? "▶" : "Ⅱ"}
        </button>
      ) : null}

      <header className="pointer-events-none absolute top-5 left-3 z-10">
        <p className="font-display text-[64px] leading-none text-white" style={stroke}>
          {hud.score}
        </p>
        <p className="mt-1 flex items-center gap-1 font-display text-[28px] leading-none text-white" style={stroke}>
          <Coin /> {hud.gold}
        </p>
      </header>

      <div className="pointer-events-none absolute top-2 right-[22%] z-10 text-center">
        <p className="text-[11px] font-bold text-white" style={{ textShadow: "0 1px 0 #111" }}>
          다음 목표
        </p>
        <div className="mx-auto mt-0.5 flex size-11 items-center justify-center rounded-md border-2 border-[#111] bg-[#ffe14a]">
          <Face />
        </div>
        <p className="font-display text-xl leading-none text-white" style={{ textShadow: "0 2px 0 #111" }}>
          {hud.combo}
        </p>
      </div>

      <button
        type="button"
        aria-label="설정"
        className="absolute top-14 right-2 z-40 flex size-10 items-center justify-center rounded-full border-2 border-white/80 bg-black/45 text-lg text-white"
        onClick={() => {
          unlockAudio();
          setSettingsOn(true);
        }}
      >
        ⚙
      </button>

      <p
        className="pointer-events-none absolute top-3 right-3 z-10 font-display text-3xl text-white"
        style={stroke}
      >
        {Math.max(1, Math.round(hud.km * 100))}
      </p>

      {hud.callout ? (
        <p
          className={`pointer-events-none absolute top-[16%] left-1/2 z-10 -translate-x-1/2 font-display ${
            hud.callout === "기똥차" || hud.callout === "대단차" || hud.callout === "초월차" || hud.callout === "전설차" || hud.callout === "신차"
              ? "text-7xl text-[#ff3b3b]"
              : hud.callout === "기가차"
                ? "text-6xl text-[#ff8a1e]"
                : "text-5xl text-[#ffe14a]"
          }`}
          style={stroke}
        >
          {hud.callout === "충돌" ? "쾅" : hud.callout}
        </p>
      ) : null}

      {hud.boosting ? (
        <p
          className="pointer-events-none absolute top-[30%] left-3 z-10 font-display text-2xl text-[#ff9a1a]"
          style={{ WebkitTextStroke: "6px #5a2a00", paintOrder: "stroke fill" }}
        >
          TURBO
        </p>
      ) : null}

      <div className="pointer-events-none absolute inset-0 z-10">
        {hud.floaters.map((floater) => (
          <span
            key={floater.id}
            className="absolute top-[42%] font-display text-4xl text-white"
            style={{
              left: `${50 + floater.x * 22}%`,
              opacity: Math.max(0, floater.life),
              transform: `translate(-50%, ${-(1 - floater.life) * 48}px)`,
              WebkitTextStroke: "5px #1a2740",
              paintOrder: "stroke fill",
            }}
          >
            {floater.text}
          </span>
        ))}
      </div>

      {hud.phase === "play" && !pausedOn ? (
        <>
          <div
            className="absolute inset-y-0 left-0 z-10 w-1/2"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              holdKey("ArrowLeft", true);
              holdKey("ArrowRight", false);
            }}
            onPointerUp={() => holdKey("ArrowLeft", false)}
            onPointerCancel={() => holdKey("ArrowLeft", false)}
          />
          <div
            className="absolute inset-y-0 right-0 z-10 w-1/2"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              holdKey("ArrowRight", true);
              holdKey("ArrowLeft", false);
            }}
            onPointerUp={() => holdKey("ArrowRight", false)}
            onPointerCancel={() => holdKey("ArrowRight", false)}
          />
          <div className="absolute inset-x-0 bottom-1 z-30 flex items-end justify-between gap-1 px-1 pb-[max(4px,env(safe-area-inset-bottom))]">
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                aria-label="터보"
                className="size-16 overflow-hidden rounded-full border-4 border-[#111] bg-[#ff9a1a]"
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  sim.wantTurbo = true;
                }}
              >
                <img src={pub("/sprites/turbo.png")} alt="" className="size-full object-cover" />
              </button>
              <LaneButton label="왼쪽" code="ArrowLeft">
                <Chevron dir="left" />
              </LaneButton>
            </div>
            <div className="pointer-events-auto mb-7 flex min-w-0 flex-1 items-center gap-1">
              <p
                className="shrink-0 font-display text-[20px] leading-none text-white"
                style={{ WebkitTextStroke: "3px #14181d", paintOrder: "stroke fill" }}
              >
                {kmLabel}
              </p>
              <div className="flex h-3 min-w-0 flex-1 gap-px overflow-hidden border border-[#111] bg-[#111]">
                {Array.from({ length: segments }, (_, index) => {
                  const on = index < filled;
                  const t = index / (segments - 1);
                  const color = t < 0.35 ? "#ff5a1f" : t < 0.62 ? "#ffe14a" : "#7dff3a";
                  return <div key={index} className="h-full flex-1" style={{ background: on ? color : "#2a2a2a" }} />;
                })}
              </div>
            </div>
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                aria-label="점프"
                className="size-16"
                onPointerDown={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  event.currentTarget.setPointerCapture(event.pointerId);
                  holdKey("Space", true);
                }}
                onPointerUp={() => holdKey("Space", false)}
                onPointerCancel={() => holdKey("Space", false)}
              >
                <JumpBadge />
              </button>
              <LaneButton label="오른쪽" code="ArrowRight">
                <Chevron dir="right" />
              </LaneButton>
            </div>
          </div>
        </>
      ) : null}

      {settingsOn ? (
        <div className="absolute inset-0 z-50 flex items-center justify-center bg-black/45 p-5">
          <div className="w-full max-w-sm rounded-2xl border-4 border-[#111] bg-[#fff8ea] p-4 text-[#1a1c1f]">
            <p className="font-display text-3xl text-[#e10600]">설정</p>
            <label className="mt-3 flex items-center justify-between text-sm font-bold">
              배경음악
              <input
                type="checkbox"
                checked={settings.bgm}
                onChange={(event) => {
                  const next = { ...settings, bgm: event.target.checked };
                  setSettings(next);
                  updateSettings(next);
                  unlockAudio();
                }}
              />
            </label>
            <label className="mt-2 block text-sm font-bold">
              음악 크기 {Math.round(settings.bgmVol * 100)}
              <input
                className="mt-1 w-full"
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.bgmVol * 100)}
                onChange={(event) => {
                  const next = { ...settings, bgmVol: Number(event.target.value) / 100 };
                  setSettings(next);
                  updateSettings(next);
                }}
              />
            </label>
            <label className="mt-3 flex items-center justify-between text-sm font-bold">
              효과음
              <input
                type="checkbox"
                checked={settings.sfx}
                onChange={(event) => {
                  const next = { ...settings, sfx: event.target.checked };
                  setSettings(next);
                  updateSettings(next);
                  unlockAudio();
                }}
              />
            </label>
            <label className="mt-2 block text-sm font-bold">
              효과음 크기 {Math.round(settings.sfxVol * 100)}
              <input
                className="mt-1 w-full"
                type="range"
                min={0}
                max={100}
                value={Math.round(settings.sfxVol * 100)}
                onChange={(event) => {
                  const next = { ...settings, sfxVol: Number(event.target.value) / 100 };
                  setSettings(next);
                  updateSettings(next);
                }}
              />
            </label>
            <button
              type="button"
              className="mt-4 w-full rounded-full border-4 border-[#111] bg-[#ffd000] py-2 font-display text-2xl"
              onClick={() => setSettingsOn(false)}
            >
              닫기
            </button>
          </div>
        </div>
      ) : null}
      {pausedOn && hud.phase === "play" ? (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/35">
          <button
            type="button"
            className="rounded-full border-4 border-[#111] bg-[#ffd000] px-8 py-3 font-display text-3xl text-[#111]"
            onClick={() => {
              paused.current = false;
              setPausedOn(false);
            }}
          >
            계속
          </button>
        </div>
      ) : null}
      {hud.phase !== "play" ? (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#16324f]/55 p-5">
          <div className="w-full max-w-sm rounded-2xl border-4 border-[#111] bg-[#fff8ea] p-5 text-center text-[#1a1c1f]">
            <img src={pub("/sprites/title.png")} alt="박서준 차차차" className="mx-auto h-40 w-auto" />
            <p className="mt-2 text-sm leading-relaxed">
              {hud.phase === "over"
                ? "연료가 바닥났다."
                : "5차선 해안도로. 좌우로 피하고, 점프로 넘어 부수고, 앞차에 붙으면 파란 슬립."}
            </p>
            {hud.phase === "menu" ? (
              <ul className="mt-3 space-y-1 text-left text-sm text-[#3a4150]">
                <li>노란 세 줄은 가속. 터보는 즉시 최고속.</li>
                <li>노란 상자는 차를 밀어버리는 부스터.</li>
                <li>체크포인트마다 연료가 찬다. 충돌은 연료를 깎는다.</li>
              </ul>
            ) : (
              <p className="mt-3 font-display text-4xl text-[#e10600]">{hud.score}</p>
            )}
            <button
              type="button"
              onClick={play}
              className="mt-4 w-full rounded-full border-4 border-[#111] bg-[#ffd000] px-6 py-3 font-display text-2xl text-[#111]"
            >
              시작 Start
            </button>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function LaneButton({ label, code, children }: { label: string; code: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex size-28 items-center justify-center rounded-full border-4 border-white/80 bg-white/25 font-display text-5xl text-white shadow-[inset_0_0_0_8px_rgba(0,0,0,0.18)]"
      onPointerDown={(event) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        holdKey(code, true);
      }}
      onPointerUp={() => holdKey(code, false)}
      onPointerCancel={() => holdKey(code, false)}
      onLostPointerCapture={() => holdKey(code, false)}
    >
      {children}
    </button>
  );
}

function Coin() {
  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="13" fill="#ffd000" stroke="#111" strokeWidth="2" />
      <circle cx="16" cy="16" r="8" fill="none" stroke="#e0a000" strokeWidth="2" />
    </svg>
  );
}

function Face() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="12" fill="#fff" stroke="#111" strokeWidth="2" />
      <circle cx="11" cy="15" r="2" fill="#111" />
      <circle cx="21" cy="15" r="2" fill="#111" />
      <path d="M11 21c1.5 2 8.5 2 10 0" fill="none" stroke="#111" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

function Chevron({ dir }: { dir: "left" | "right" }) {
  const d = dir === "left" ? "M20 6 L8 16 L20 26" : "M12 6 L24 16 L12 26";
  return (
    <svg width="64" height="64" viewBox="0 0 32 32" aria-hidden="true">
      <path d={d} fill="none" stroke="#fff" strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function JumpBadge() {
  return (
    <svg viewBox="0 0 120 120" className="size-full drop-shadow-[0_3px_0_#16324f]">
      <circle cx="60" cy="60" r="54" fill="#2f6dff" stroke="#16324f" strokeWidth="6" />
      <path d="M34 74c18-6 28-28 52-34" fill="none" stroke="#ff9a1a" strokeWidth="14" strokeLinecap="round" />
      <path d="M74 28l16 8-14 12" fill="#ff9a1a" stroke="#16324f" strokeWidth="3" strokeLinejoin="round" />
      <text x="60" y="96" textAnchor="middle" fontSize="22" fontWeight="700" fill="#ffe14a" stroke="#16324f" strokeWidth="4" paintOrder="stroke">
        JUMP
      </text>
    </svg>
  );
}
