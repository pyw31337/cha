import { useEffect, useState } from "react";
import { getSettings, subscribeSettings, type GfxQuality } from "@/game/settings";

export type GfxLevel = "high" | "low";

/**
 * 8대 그래픽 효과 품질 해석.
 * - "high": PBR + PMREM 환경맵, 평면 반사(하프 해상도), Bloom, Radial 모션블러, 풀 파티클, 풀 시티.
 * - "low" : PBR 유지, 반사 타깃 저해상도(1/4), Bloom·모션블러 생략, 파티클/도시 밀도 50%, 낮은 DPR.
 * "auto" 는 터치 기기(갤럭시 Z폴드2·탭 S7 등)에서 low, 데스크톱에서 high.
 */
export function detectAutoLevel(): GfxLevel {
  if (typeof window === "undefined") return "high";
  try {
    const coarse = Boolean(window.matchMedia?.("(pointer: coarse)").matches);
    const ua = navigator.userAgent || "";
    const mobileUa = /Android|iPhone|iPad|Mobile/i.test(ua);
    const mem = (navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8;
    const cores = navigator.hardwareConcurrency ?? 8;
    if (coarse || mobileUa) return "low";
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
