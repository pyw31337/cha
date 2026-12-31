import { useEffect, useState } from "react";
import { getSettings, subscribeSettings, type GfxQuality } from "@/game/settings";

export type GfxLevel = "high" | "balanced" | "low";

/**
 * 8대 그래픽 효과 품질 프로파일.
 * - "high"     : PBR + PMREM, 평면 반사(42%), Bloom(풀 해상도), 모션블러, 풀 파티클, DPR ≤ 2.5.
 * - "balanced" : 터치/모바일 기기의 기본값. **선명도(DPR ≤ 2.0)는 그대로 확보**하고
 *                무거운 부분만 줄인다 — Bloom 1/2 해상도, 반사 RT 30%, 파티클 65%.
 * - "low"      : Bloom·모션블러 생략, 반사 RT 28%, 파티클 33%, DPR ≤ 1.5 (1.0 강제 해제 — 뭉개짐 방지).
 * "auto" 는 터치/모바일 기기(갤럭시 Z폴드2·탭 S7 등)에서 balanced, 저사양 데스크톱에서 low, 그 외 high.
 */
export type GfxProfile = {
  /** 렌더러 DPR 상한 — 실제 적용값 = Math.min(devicePixelRatio, maxDpr) */
  maxDpr: number;
  bloom: boolean;
  /** UnrealBloomPass 내부 RT 해상도 배율(1 = 풀, 0.5 = 절반) */
  bloomScale: number;
  motionBlur: boolean;
  /** 평면 반사 RT 가로 배율(width * dpr * scale)과 클램프 범위 */
  reflectionScale: number;
  reflectionMin: number;
  reflectionMax: number;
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
    bloom: true,
    bloomScale: 1,
    motionBlur: true,
    reflectionScale: 0.42,
    reflectionMin: 256,
    reflectionMax: 960,
    rain: 1400,
    sprayPool: 460,
    sparksPool: 300,
    sprayRate: 1.6,
    sparkRate: 1,
    sparkBurst: 22,
  },
  balanced: {
    maxDpr: 2.0,
    bloom: true,
    bloomScale: 0.5,
    motionBlur: true,
    reflectionScale: 0.3,
    reflectionMin: 192,
    reflectionMax: 512,
    rain: 900,
    sprayPool: 300,
    sparksPool: 200,
    sprayRate: 1.2,
    sparkRate: 0.85,
    sparkBurst: 16,
  },
  low: {
    maxDpr: 1.5,
    bloom: false,
    bloomScale: 0,
    motionBlur: false,
    reflectionScale: 0.28,
    reflectionMin: 128,
    reflectionMax: 384,
    rain: 460,
    sprayPool: 160,
    sparksPool: 100,
    sprayRate: 0.9,
    sparkRate: 0.5,
    sparkBurst: 10,
  },
};

export function gfxProfile(level: GfxLevel): GfxProfile {
  return GFX_PROFILES[level] ?? GFX_PROFILES.high;
}

/** R3F <Canvas dpr> 에 넘기는 [min, max] — 실제 DPR = Math.min(devicePixelRatio, maxDpr). */
export function gfxDprRange(level: GfxLevel): [number, number] {
  return [1, gfxProfile(level).maxDpr];
}

export function detectAutoLevel(): GfxLevel {
  if (typeof window === "undefined") return "high";
  try {
    const coarse = Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    const ua = navigator.userAgent || "";
    const mobileUa = /Android|iPhone|iPad|Mobile/i.test(ua);
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
    const cores = navigator.hardwareConcurrency ?? 8;
    /* 터치·모바일 기기: 해상도는 선명하게(DPR ≤ 2.0) 유지하는 balanced */
    if (coarse || mobileUa) return "balanced";
    if (mem <= 4 || cores <= 4) return "low";
  } catch {
    /* ignore */
  }
  return "high";
}

export function resolveGfx(q: GfxQuality): GfxLevel {
  if (q === "high") return "high";
  if (q === "low") return "low";
  return detectAutoLevel();
}

/** 현재 프레임에 적용할 품질(설정값을 매번 읽어 렌더 코드에서도 즉시 사용 가능). */
export function currentGfxLevel(): GfxLevel {
  try {
    return resolveGfx(getSettings().gfx);
  } catch {
    return "high";
  }
}

/** React 컴포넌트에서 품질 변경을 구독한다. */
export function useGfxLevel(): GfxLevel {
  const [level, setLevel] = useState<GfxLevel>(() => currentGfxLevel());
  useEffect(() => {
    const update = () => setLevel(currentGfxLevel());
    update();
    return subscribeSettings(update);
  }, []);
  return level;
}
