import { useEffect, useState } from "react";
import { getSettings, subscribeSettings, type GfxQuality } from "@/game/settings";

export type GfxLevel = "high" | "balanced" | "low";

/**
 * 그래픽 품질 프로파일 (2027-01-01 탭 S7 FE 최적화 개편).
 *
 * GPU 비용 순으로 무거운 것부터 정리했다:
 *  1) 평면 반사 RT(장면 2차 렌더)       → balanced/low 에서 OFF
 *  2) EffectComposer 포스트 체인        → balanced/low 는 컴포저 없이 캔버스로 직접 렌더
 *     (HalfFloat RT 핑퐁 + Bloom 5단 밉 + 6탭 모션블러 + Output/Grade/FXAA = 풀스크린 패스 5~16개)
 *  3) 그림자 맵(디렉셔널 512² + 캐스터 전부) → balanced/low 에서 OFF (블롭 그림자 유지)
 *  4) DPR·픽셀 예산                     → 렌더 버퍼 픽셀 수 상한 pixelBudget 으로 제한
 *  5) 비/물보라/스파크 파티클            → 개수·방출량 축소
 *
 * - "high"     : PC 고사양용 전체 효과 (평면 반사·Bloom·모션블러·그레이딩·FXAA·그림자·풀 파티클, DPR ≤ 2.5).
 * - "balanced" : 폰·태블릿 기본값. 컴포저·반사·그림자 없이 **직접 렌더**(ACES 톤매핑은 Three 가 머티리얼 셰이더에서 처리),
 *                2.6M 픽셀 예산(탭 S7 FE 1280×800 → 약 1.59×, Z폴드2 내부 화면 → 약 1.63×), 파티클 축소.
 * - "low"      : 저사양 터치·구형 PC. 같은 경량 경로 + 1.4M 픽셀 예산(약 1.17×), 파티클 최소.
 *
 * "auto" 는 ①저사양(코어≤4 또는 메모리≤3GB) → low, ②터치·모바일(폰·태블릿) → balanced,
 * ③그 외 데스크톱 → high 로 고른다. 실행 중 평균 FPS 가 낮으면 auto 에서만 한 단계씩 자동 강등한다.
 */
export type GfxProfile = {
  /** 렌더러 DPR 상한 — 실제 적용값 = Math.min(devicePixelRatio, maxDpr, 픽셀예산 DPR) */
  maxDpr: number;
  /** 드로잉 버퍼 최대 픽셀 수(가로×세로×dpr²). 0 이면 무제한. */
  pixelBudget: number;
  /** EffectComposer 포스트 체인 사용 여부. false 면 경량 직접 렌더. */
  composer: boolean;
  bloom: boolean;
  /** UnrealBloomPass 내부 RT 해상도 배율(1 = 풀, 0.5 = 절반) */
  bloomScale: number;
  motionBlur: boolean;
  /** Color Grading 패스(대비·채도·비네트) */
  grade: boolean;
  fxaa: boolean;
  /** 평면 반사 RT(장면 2차 렌더) */
  reflection: boolean;
  /** 평면 반사 RT 가로 배율(width * dpr * scale)과 클램프 범위 */
  reflectionScale: number;
  reflectionMin: number;
  reflectionMax: number;
  /** 디렉셔널 그림자 맵 */
  shadows: boolean;
  /** 비 LineSegments 개수 */
  rain: number;
  sprayPool: number;
  sparksPool: number;
  /** 물보라 방출량 배율 */
  sprayRate: number;
  /** 부스트 엠버 방출량·추월 버스트 배율 */
  sparkRate: number;
  sparkBurst: number;
};

export const GFX_PROFILES: Record<GfxLevel, GfxProfile> = {
  high: {
    maxDpr: 2.5,
    pixelBudget: 9_000_000,
    composer: true,
    bloom: true,
    bloomScale: 1,
    motionBlur: true,
    grade: true,
    fxaa: true,
    reflection: true,
    reflectionScale: 0.42,
    reflectionMin: 256,
    reflectionMax: 960,
    shadows: true,
    rain: 1400,
    sprayPool: 460,
    sparksPool: 300,
    sprayRate: 1.6,
    sparkRate: 1,
    sparkBurst: 22,
  },
  balanced: {
    maxDpr: 2.0,
    pixelBudget: 2_600_000,
    composer: false,
    bloom: false,
    bloomScale: 0,
    motionBlur: false,
    grade: false,
    fxaa: false,
    reflection: false,
    reflectionScale: 0,
    reflectionMin: 0,
    reflectionMax: 0,
    shadows: false,
    rain: 360,
    sprayPool: 120,
    sparksPool: 90,
    sprayRate: 0.75,
    sparkRate: 0.6,
    sparkBurst: 8,
  },
  low: {
    maxDpr: 1.5,
    pixelBudget: 1_400_000,
    composer: false,
    bloom: false,
    bloomScale: 0,
    motionBlur: false,
    grade: false,
    fxaa: false,
    reflection: false,
    reflectionScale: 0,
    reflectionMin: 0,
    reflectionMax: 0,
    shadows: false,
    rain: 200,
    sprayPool: 70,
    sparksPool: 50,
    sprayRate: 0.55,
    sparkRate: 0.4,
    sparkBurst: 6,
  },
};

export function gfxProfile(level: GfxLevel): GfxProfile {
  return GFX_PROFILES[level] ?? GFX_PROFILES.high;
}

/**
 * R3F <Canvas dpr> 에 넘기는 [min, max].
 * CSS 크기를 주면 픽셀 예산(pixelBudget) 안에 들어오도록 DPR 상한을 더 낮춘다.
 * (탭 S7 FE 1280×800@2 = 4.1M px → 2.6M px 예산으로 약 1.59 DPR, 2048×1280 버퍼)
 */
export function gfxDprRange(level: GfxLevel, cssW?: number, cssH?: number): [number, number] {
  const prof = gfxProfile(level);
  let max = prof.maxDpr;
  if (cssW && cssH && prof.pixelBudget > 0) {
    const area = Math.max(1, cssW * cssH);
    const budgetDpr = Math.sqrt(prof.pixelBudget / area);
    max = Math.min(max, budgetDpr);
  }
  return [1, Math.max(1, Math.round(max * 100) / 100)];
}

export function gfxEffectiveDpr(level: GfxLevel, cssW: number, cssH: number): number {
  const dpr = typeof window !== "undefined" && window.devicePixelRatio ? window.devicePixelRatio : 1;
  return Math.min(dpr, gfxDprRange(level, cssW, cssH)[1]);
}

export function detectAutoLevel(): GfxLevel {
  if (typeof window === "undefined") return "high";
  try {
    const coarse = Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    const ua = navigator.userAgent || "";
    const mobileUa = /Android|iPhone|iPad|Mobile/i.test(ua);
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
    const cores = navigator.hardwareConcurrency ?? 8;
    /* 터치·모바일 기기(폰·태블릿): 경량 직접 렌더 balanced. 아주 약한 기기는 low */
    if (coarse || mobileUa) return cores <= 4 || mem <= 3 ? "low" : "balanced";
    if (mem <= 4 || cores <= 4) return "low";
  } catch {
    /* ignore */
  }
  return "high";
}

/* ------------------------------------------------------------------ */
/* 자동 강등 (auto 모드 전용) + FPS 계측                                 */
/* ------------------------------------------------------------------ */

const perf = {
  fps: 0,
  frames: 0,
  time: 0,
  badWindows: 0,
  downgrades: 0,
  sampledAt: 0,
};

let autoDowngrade = 0;
const gfxListeners = new Set<() => void>();

export function subscribeGfx(listener: () => void) {
  gfxListeners.add(listener);
  return () => {
    gfxListeners.delete(listener);
  };
}

function notifyGfx() {
  gfxListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      /* ignore */
    }
  });
}

export function resetAutoDowngrade() {
  autoDowngrade = 0;
  perf.badWindows = 0;
  notifyGfx();
}

/** auto 모드에서만 사용자 설정을 건드리지 않고 이번 세션의 유효 품질을 한 단계 낮춘다. */
function downgradeAuto() {
  if (getSettings().gfx !== "auto") return;
  if (resolveGfx("auto") === "low") return;
  autoDowngrade += 1;
  perf.downgrades += 1;
  perf.badWindows = 0;
  notifyGfx();
}

/**
 * PostFx 가 매 프레임 호출. 주행 중 1.5초 창의 평균 FPS 가 27 미만이면 2창 연속 시 auto 강등.
 * (dt 는 실제 프레임 간격(초). 탭 전환 등 0.5초 초과의 공백은 무시.)
 */
export function gfxFrameSample(dt: number, playing: boolean) {
  if (!playing) {
    perf.time = 0;
    perf.frames = 0;
    perf.badWindows = 0;
    return;
  }
  if (!(dt > 0) || dt > 0.5) return;
  perf.time += dt;
  perf.frames += 1;
  if (perf.time < 1.5) return;
  const fps = perf.frames / perf.time;
  perf.fps = Math.round(fps * 10) / 10;
  perf.sampledAt = typeof performance !== "undefined" ? performance.now() : Date.now();
  perf.time = 0;
  perf.frames = 0;
  if (getSettings().gfx !== "auto") {
    perf.badWindows = 0;
    return;
  }
  if (fps < 27) {
    perf.badWindows += 1;
    if (perf.badWindows >= 2) downgradeAuto();
  } else {
    perf.badWindows = 0;
  }
}

export function gfxPerfState() {
  return {
    fps: perf.fps,
    downgrades: perf.downgrades,
    autoDowngrade,
    badWindows: perf.badWindows,
    autoBase: typeof window !== "undefined" ? detectAutoLevel() : "high",
  };
}

/* ------------------------------------------------------------------ */
/* 해석 / 구독                                                          */
/* ------------------------------------------------------------------ */

export function resolveGfx(q: GfxQuality): GfxLevel {
  if (q === "high") return "high";
  if (q === "low") return "low";
  const base = detectAutoLevel();
  if (base === "high") return autoDowngrade >= 1 ? "balanced" : "high";
  if (base === "balanced") return autoDowngrade >= 1 ? "low" : "balanced";
  return "low";
}

/** 현재 프레임에 적용할 품질(설정값을 매번 읽어 렌더 코드에서도 즉시 사용 가능). */
export function currentGfxLevel(): GfxLevel {
  try {
    return resolveGfx(getSettings().gfx);
  } catch {
    return "high";
  }
}

/** React 컴포넌트에서 품질 변경(설정 토글·자동 강등)을 구독한다. */
export function useGfxLevel(): GfxLevel {
  const [level, setLevel] = useState<GfxLevel>(() => currentGfxLevel());
  useEffect(() => {
    const update = () => setLevel(currentGfxLevel());
    update();
    const un1 = subscribeSettings(update);
    const un2 = subscribeGfx(update);
    return () => {
      un1();
      un2();
    };
  }, []);
  return level;
}

/* 품질 토글이 바뀌면 자동 강등 카운터를 초기화한다. */
subscribeSettings(() => {
  autoDowngrade = 0;
  perf.badWindows = 0;
  notifyGfx();
});
