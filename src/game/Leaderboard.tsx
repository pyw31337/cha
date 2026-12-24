import { useCallback, useEffect, useRef, useState } from "react";
import {
  NICKNAME_PRESETS,
  formatBoardDate,
  formatDistance,
  getNickname,
  loadLeaderboard,
  rankOf,
  setNickname,
  submitScore,
  type LeaderboardEntry,
  type LeaderboardResult,
} from "@/lib/leaderboard";

export type LeaderboardState = {
  nick: string;
  changeNick: (name: string) => string;
  board: LeaderboardResult;
  loading: boolean;
  refresh: () => Promise<LeaderboardResult>;
  myRun: { entry: LeaderboardEntry; rank: number } | null;
  clearRun: () => void;
  recordRun: (run: { score: number; distance: number; maxCombo: number }) => Promise<void>;
};

/** Shared leaderboard state: remote REST + localStorage fallback. */
export function useLeaderboardState(): LeaderboardState {
  const [nick, setNickState] = useState<string>(() => getNickname());
  const [board, setBoard] = useState<LeaderboardResult>({ entries: [], remoteOk: false, updatedAt: 0 });
  const [loading, setLoading] = useState(false);
  const [myRun, setMyRun] = useState<{ entry: LeaderboardEntry; rank: number } | null>(null);
  const mounted = useRef(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const res = await loadLeaderboard(20);
      if (mounted.current) setBoard(res);
      return res;
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    void refresh();
    return () => {
      mounted.current = false;
    };
  }, [refresh]);

  const changeNick = useCallback((name: string) => {
    const clean = setNickname(name);
    setNickState(clean);
    return clean;
  }, []);

  const clearRun = useCallback(() => setMyRun(null), []);

  const recordRun = useCallback(async (run: { score: number; distance: number; maxCombo: number }) => {
    const res = await submitScore({ name: getNickname(), score: run.score, distance: run.distance, maxCombo: run.maxCombo });
    if (!mounted.current) return;
    setMyRun({ entry: res.entry, rank: res.rank });
    setBoard({ entries: res.entries, remoteOk: res.remoteOk, updatedAt: Date.now() });
  }, []);

  return { nick, changeNick, board, loading, refresh, myRun, clearRun, recordRun };
}

function medalFor(rank: number): string {
  if (rank === 1) return "🥇";
  if (rank === 2) return "🥈";
  if (rank === 3) return "🥉";
  return `${rank}`;
}

export function NicknameEditor({
  nick,
  onChange,
  dark = false,
}: {
  nick: string;
  onChange: (name: string) => string | void;
  dark?: boolean;
}) {
  const [draft, setDraft] = useState(nick);
  useEffect(() => setDraft(nick), [nick]);
  const commit = () => {
    const next = onChange(draft);
    setDraft(typeof next === "string" ? next : draft);
  };
  return (
    <div className="flex flex-col gap-1.5" data-testid="nickname-editor">
      <div className="flex items-center gap-1.5">
        <span className={`text-[11px] font-black ${dark ? "text-white/85" : "text-[#5a5148]"}`}>닉네임</span>
        <input
          data-testid="nickname-input"
          value={draft}
          maxLength={12}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
              (e.target as HTMLInputElement).blur();
            }
          }}
          className={`min-w-0 flex-1 rounded-full border-[2.5px] border-[#111] px-3 py-1 text-[13px] font-black shadow-[2px_2px_0_#111] outline-none ${
            dark ? "bg-white text-[#14181d]" : "bg-white text-[#14181d]"
          }`}
          aria-label="닉네임 입력"
        />
        <button
          type="button"
          data-testid="nickname-save"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={commit}
          className="ink-chip rounded-full bg-[#ffe14a] px-3 py-1 text-[12px] font-black text-[#14181d]"
        >
          저장
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {NICKNAME_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            data-testid={`nickname-chip-${preset}`}
            onClick={() => {
              const next = onChange(preset);
              setDraft(typeof next === "string" ? next : preset);
            }}
            className={`rounded-full border-[2px] border-[#111] px-2.5 py-0.5 text-[12px] font-black ${
              nick === preset ? "bg-[#ff9a1a] text-[#14181d]" : "bg-[#fff8ea] text-[#3b332c]"
            }`}
          >
            {preset}
          </button>
        ))}
      </div>
    </div>
  );
}

export function LeaderboardRows({
  entries,
  highlight,
  limit = 10,
  dense = false,
}: {
  entries: LeaderboardEntry[];
  highlight?: LeaderboardEntry | null;
  limit?: number;
  dense?: boolean;
}) {
  const rows = entries.slice(0, limit);
  const highlightKey = highlight
    ? `${highlight.name}|${highlight.score}|${highlight.date.slice(0, 19)}|${highlight.distance}|${highlight.maxCombo}`
    : null;
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-[#111]/30 px-3 py-5 text-center text-[12px] font-bold text-[#7b7066]">
        아직 기록이 없어요. 첫 주행을 남겨 보세요!
      </div>
    );
  }
  return (
    <ol className="flex flex-col gap-1" data-testid="leaderboard-rows">
      {rows.map((e, i) => {
        const rank = i + 1;
        const key = `${e.name}|${e.score}|${e.date.slice(0, 19)}|${e.distance}|${e.maxCombo}`;
        const isMe = highlightKey === key;
        return (
          <li
            key={`${key}-${i}`}
            data-rank={rank}
            className={`flex items-center gap-2 rounded-xl border-[2.5px] border-[#111] px-2 py-1 shadow-[2px_2px_0_#111] ${
              isMe ? "bg-[#ffe14a]" : rank === 1 ? "bg-[#fff3c4]" : "bg-[#fff8ea]"
            } ${dense ? "py-[3px]" : ""}`}
          >
            <span className="flex w-7 shrink-0 items-center justify-center font-display text-[15px] leading-none text-[#1a120c]">
              {medalFor(rank)}
            </span>
            <span className="min-w-0 flex-1 truncate text-[13px] font-black text-[#1a120c]">
              {e.name}
              {isMe ? <span className="ml-1 rounded-full bg-[#e10600] px-1.5 py-[1px] text-[9px] text-white">나</span> : null}
            </span>
            <span className="shrink-0 text-right font-display text-[15px] leading-none text-[#1a120c]">{e.score.toLocaleString()}</span>
            <span className="hidden w-20 shrink-0 text-right text-[10px] leading-tight font-bold text-[#6b6259] sm:block">
              {formatDistance(e.distance)} · ×{e.maxCombo}
              <br />
              {formatBoardDate(e.date)}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/** Title-screen leaderboard modal (opened via the 🏆 button). */
export function LeaderboardModal({ state, onClose }: { state: LeaderboardState; onClose: () => void }) {
  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/65 p-3"
      data-testid="leaderboard-modal"
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="ink-modal flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-3xl bg-[#fff8ea] text-[#1a1c1f]">
        <div className="flex items-center justify-between border-b-[3px] border-[#111] bg-gradient-to-r from-[#ffe14a] to-[#ff9a1a] px-4 py-2">
          <p className="font-display text-[clamp(24px,7vw,34px)] leading-none text-[#e10600]" style={{ textShadow: "2px 2px 0 #fff6a8" }}>
            🏆 리더보드
          </p>
          <button
            type="button"
            aria-label="닫기"
            data-testid="leaderboard-close"
            onClick={onClose}
            className="ink-chip flex size-8 items-center justify-center rounded-full bg-white text-lg font-black text-[#14181d]"
          >
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">
          <div className="mb-2 flex items-center justify-between text-[10px] font-black text-[#6b6259]">
            <span>{state.board.remoteOk ? "🌐 전 기기 공유 랭킹" : "📱 이 기기 기록 (오프라인)"}</span>
            <button
              type="button"
              data-testid="leaderboard-refresh"
              onClick={() => void state.refresh()}
              className="rounded-full border-2 border-[#111] bg-white px-2 py-0.5 text-[10px] font-black text-[#14181d]"
            >
              {state.loading ? "불러오는 중…" : "🔄 새로고침"}
            </button>
          </div>
          <LeaderboardRows entries={state.board.entries} highlight={state.myRun?.entry ?? null} limit={10} />
          <div className="mt-3 border-t-2 border-dashed border-[#111]/25 pt-2">
            <NicknameEditor nick={state.nick} onChange={state.changeNick} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Big game-over leaderboard panel: my score + rank + Top 10. */
export function ResultLeaderboard({
  state,
  score,
  bestNew,
}: {
  state: LeaderboardState;
  score: number;
  bestNew: boolean;
}) {
  const entries = state.board.entries;
  const rank = state.myRun?.rank || (state.myRun ? rankOf(entries, state.myRun.entry) : 0);
  return (
    <div className="mt-2" data-testid="result-leaderboard">
      <div className="flex items-end justify-between gap-2 rounded-2xl border-[3px] border-[#111] bg-gradient-to-r from-[#fff3c4] to-[#ffe14a] px-3 py-2 shadow-[3px_3px_0_#111]">
        <div className="min-w-0">
          <p className="text-[10px] leading-none font-black text-[#6b6259]">내 점수</p>
          <p
            data-testid="result-score"
            className="font-display text-[clamp(38px,11vw,58px)] leading-none text-[#1a120c]"
            style={{ textShadow: "2px 2px 0 #fff6a8" }}
          >
            {score.toLocaleString()}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="text-[10px] leading-none font-black text-[#6b6259]">순위</p>
          <p data-testid="result-rank" className="font-display text-[clamp(30px,9vw,46px)] leading-none text-[#e10600]">
            {rank > 0 ? `${rank}위` : "…"}
          </p>
          {bestNew ? (
            <span className="bounce-badge ink-chip mt-1 inline-block rounded-full bg-[#ff3b3b] px-2 py-0.5 font-display text-[11px] text-white">
              🏆 신기록!
            </span>
          ) : null}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between text-[10px] font-black text-[#6b6259]">
        <span>{state.board.remoteOk ? "🌐 전 기기 공유 TOP 10" : "📱 이 기기 기록 TOP 10"}</span>
        <span>{state.board.remoteOk ? "온라인" : "오프라인 저장됨"}</span>
      </div>
      <div className="mt-1">
        <LeaderboardRows entries={entries} highlight={state.myRun?.entry ?? null} limit={10} dense />
      </div>
      <div className="mt-2.5 rounded-2xl border-2 border-[#111]/15 bg-[#f1e6d2] p-2">
        <NicknameEditor nick={state.nick} onChange={state.changeNick} />
      </div>
    </div>
  );
}
