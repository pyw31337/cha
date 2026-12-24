import { useEffect, useState, type ReactNode } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { RaceCanvas } from "@/game/RaceCanvas";
import { unlockAudio } from "@/game/audio";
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

  useEffect(() => {
    const detach = installControls();
    useHud.getState().set({ best: sim.best });
    let frame = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      sim.step(dt);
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
    sim.start();
  }

  const stroke = { WebkitTextStroke: "6px #111", paintOrder: "stroke fill" } as const;

  return (
    <main className="relative h-dvh w-full overflow-hidden bg-[#79c8f5] text-white touch-none select-none">
      <div className="absolute inset-0">{ready ? <RaceCanvas /> : null}</div>

      <header className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between p-3">
        <div>
          <p className="font-display text-5xl leading-none text-white" style={stroke}>
            {hud.score}
          </p>
          <p className="mt-1 font-display text-xl leading-none text-[#ffd000]" style={{ textShadow: "0 2px 0 #111" }}>
            ● {hud.gold}
          </p>
        </div>
        <div className="rounded-xl border-2 border-white/80 bg-[#ff4d6a] px-3 py-1 text-right shadow-[3px_3px_0_#111]">
          <p className="text-[10px] font-bold tracking-wide">다음 목표</p>
          <p className="font-display text-lg leading-none">{hud.goal}</p>
        </div>
      </header>

      {hud.callout ? (
        <p
          className="pointer-events-none absolute top-[18%] left-1/2 -translate-x-1/2 font-display text-4xl text-[#ffe14a]"
          style={stroke}
        >
          {hud.callout}
        </p>
      ) : null}

      <div className="pointer-events-none absolute inset-0">
        {hud.floaters.map((floater) => (
          <span
            key={floater.id}
            className="absolute top-[46%] font-display text-3xl text-white"
            style={{
              left: `${50 + floater.x * 28}%`,
              opacity: Math.max(0, floater.life),
              transform: `translate(-50%, ${-(1 - floater.life) * 36}px)`,
              WebkitTextStroke: "4px #16324f",
              paintOrder: "stroke fill",
            }}
          >
            {floater.text}
          </span>
        ))}
      </div>

      {hud.phase === "play" ? (
        <>
          <button
            type="button"
            aria-label="터보"
            className="absolute bottom-28 left-3 flex h-16 w-20 items-center justify-center rounded-xl border-4 border-[#111] bg-[#ff9f1a] font-display text-xl text-[#111]"
            onPointerDown={(event) => {
              event.preventDefault();
              sim.wantTurbo = true;
            }}
          >
            터보 {hud.turbo}
          </button>
          <button
            type="button"
            aria-label="점프"
            className="absolute top-[30%] right-3 flex size-20 items-center justify-center rounded-full border-4 border-[#16324f] bg-[#ffd000] font-display text-lg text-[#16324f]"
            onPointerDown={(event) => {
              event.preventDefault();
              event.currentTarget.setPointerCapture(event.pointerId);
              holdKey("Space", true);
            }}
            onPointerUp={() => holdKey("Space", false)}
            onPointerCancel={() => holdKey("Space", false)}
          >
            JUMP
          </button>
        </>
      ) : null}

      <div className="pointer-events-none absolute inset-x-0 bottom-32 flex flex-col items-center">
        <p className="font-display text-6xl leading-none text-white" style={stroke}>
          {hud.km.toFixed(1)} Km
        </p>
        <div className="mt-1 flex w-[min(92vw,420px)] items-center gap-2">
          <span className="font-display text-sm text-[#ff3b30]" style={{ textShadow: "0 1px 0 #111" }}>
            연료
          </span>
          <div className="relative h-5 flex-1 overflow-hidden border-2 border-[#111] bg-[#111]">
            <div
              className="h-full"
              style={{
                width: `${Math.max(0, Math.min(100, hud.fuel))}%`,
                background: "linear-gradient(90deg,#ff2a2a 0%,#ff8a00 35%,#ffe14a 62%,#7dff3a 100%)",
              }}
            />
            <div
              className="absolute inset-0"
              style={{
                backgroundImage: "repeating-linear-gradient(90deg, transparent 0 14px, rgba(0,0,0,.55) 14px 16px)",
              }}
            />
          </div>
          <span className="w-8 text-xs font-bold text-white">{hud.slip || hud.boosting ? "Pow" : "Eco"}</span>
        </div>
      </div>

      {hud.phase !== "play" ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[#16324f]/55 p-5">
          <div className="w-full max-w-sm rounded-2xl border-4 border-[#111] bg-[#fff8ea] p-5 text-center text-[#1a1c1f]">
            <p className="font-display text-5xl leading-none text-[#e10600]">잉크 질주</p>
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

      <div className="absolute inset-x-0 bottom-2 flex items-end justify-between px-2 pb-[max(8px,env(safe-area-inset-bottom))]">
        <LaneButton label="왼쪽" code="ArrowLeft">
          ◀
        </LaneButton>
        <LaneButton label="오른쪽" code="ArrowRight">
          ▶
        </LaneButton>
      </div>
    </main>
  );
}

function LaneButton({ label, code, children }: { label: string; code: string; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      className="flex h-24 w-28 items-center justify-center rounded-2xl border-2 border-white/70 bg-black/35 font-display text-5xl text-white"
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
