import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  NICKNAME_PRESETS,
  entryKey,
  formatBoardDate,
  formatDistance,
  getNickname,
  loadLeaderboard,
  rankOf,
  setNickname,
  submitScore,
  updateScoreName,
  type LeaderboardEntry,
  type LeaderboardResult,
} from "@/lib/leaderboard";

export type RunSaveState = { status: "idle" | "saving" | "saved" | "local"; error?: string };
export type NicknameSaveResult = { ok: boolean; online: boolean; message: string };

export type LeaderboardState = {
  nick: string;
  changeNick: (name: string) => string;
  /** The 저장 button: persists the nickname and re-saves the finished run under it. */
  saveNick: (name: string) => Promise<NicknameSaveResult>;
  board: LeaderboardResult;
  loading: boolean;
  refresh: () => Promise<LeaderboardResult>;
  myRun: { entry: LeaderboardEntry; rank: number } | null;
  clearRun: () => void;
  recordRun: (run: { score: number; distance: number; maxCombo: number }) => Promise<void>;
  runSave: RunSaveState;
};

/** Shared leaderboard state: remote REST + localStorage fallback. */
export function useLeaderboardState(): LeaderboardState {
  const [nick, setNickState] = useState<string>(() => getNickname());
  const [board, setBoard] = useState<LeaderboardResult>({ entries: [], remoteOk: false, updatedAt: 0 });
  const [loading, setLoading] = useState(false);
  const [myRun, setMyRun] = useState<{ entry: LeaderboardEntry; rank: number } | null>(null);
  const [runSave, setRunSave] = useState<RunSaveState>({ status: "idle" });
  const mounted = useRef(true);
  const myRunRef = useRef<{ entry: LeaderboardEntry; rank: number } | null>(null);
  const pendingRun = useRef<Promise<void> | null>(null);

  const applyRun = useCallback((run: { entry: LeaderboardEntry; rank: number } | null) => {
    myRunRef.current = run;
    setMyRun(run);
  }, []);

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

  const clearRun = useCallback(() => {
    pendingRun.current = null;
    applyRun(null);
    setRunSave({ status: "idle" });
  }, [applyRun]);

  const recordRun = useCallback(
    async (run: { score: number; distance: number; maxCombo: number }) => {
      const job = (async () => {
        setRunSave({ status: "saving" });
        const res = await submitScore({ name: getNickname(), score: run.score, distance: run.distance, maxCombo: run.maxCombo });
        if (!mounted.current) return;
        applyRun({ entry: res.entry, rank: res.rank });
        setBoard({ entries: res.entries, remoteOk: res.remoteOk, updatedAt: Date.now() });
        setRunSave(res.remoteOk ? { status: "saved" } : { status: "local", error: res.remoteError });
      })();
      pendingRun.current = job.catch(() => undefined);
      await pendingRun.current;
    },
    [applyRun],
  );

  const saveNick = useCallback(
    async (name: string): Promise<NicknameSaveResult> => {
      const clean = setNickname(name);
      setNickState(clean);
      /* the game-over submit may still be in flight — wait for its entry first */
      if (pendingRun.current) {
        try {
          await pendingRun.current;
        } catch {
          /* recordRun already degraded to local */
        }
        pendingRun.current = null;
      }
      const run = myRunRef.current;
      if (!run) {
        return { ok: true, online: false, message: `닉네임 저장 완료! 다음 기록부터 '${clean}'(으)로 저장돼요.` };
      }
      const res = await updateScoreName(run.entry, clean);
      if (!mounted.current) return { ok: res.ok, online: res.online, message: "" };
      if (!res.ok) {
        return { ok: false, online: false, message: `저장 실패: ${res.error ?? "알 수 없는 오류"}. 다시 저장을 눌러 주세요.` };
      }
      /* refresh the merged board so the renamed row + "나" highlight are in sync */
      const nextBoard = await loadLeaderboard(20);
      if (!mounted.current) return { ok: true, online: res.online, message: "" };
      const entry = nextBoard.entries.find((e) => entryKey(e) === entryKey(res.entry)) ?? res.entry;
      const rank = rankOf(nextBoard.entries, entry) || run.rank;
      applyRun({ entry, rank });
      setBoard(nextBoard);
      setRunSave(res.online ? { status: "saved" } : { status: "local", error: res.error });
      return res.online
        ? { ok: true, online: true, message: `저장 완료! 이번 기록이 '${clean}'(으)로 저장됐어요.` }
        : {
            ok: true,
            online: false,
            message: `이 기기에는 저장됐지만 온라인 반영은 실패했어요 (${res.error ?? "네트워크 오류"}).`,
          };
    },
    [applyRun],
  );

  return useMemo(
    () => ({ nick, changeNick, saveNick, board, loading, refresh, myRun, clearRun, recordRun, runSave }),
    [nick, changeNick, saveNick, board, loading, refresh, myRun, clearRun, recordRun, runSave],
  );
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
  onSave,
  dark = false,
}: {
  nick: string;
  onChange: (name: string) => string | void;
  /** Called by 저장: persists the nickname AND re-saves the finished run under it. */
  onSave?: (name: string) => Promise<NicknameSaveResult> | NicknameSaveResult | void;
  dark?: boolean;
}) {
  const [draft, setDraft] = useState(nick);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => {
    setDraft(nick);
    setFeedback(null);
  }, [nick]);

  const commit = () => {
    const next = onChange(draft);
    setDraft(typeof next === "string" ? next : draft);
    return typeof next === "string" ? next : draft;
  };

  const save = async () => {
    if (saving) return;
    const clean = commit();
    if (!onSave) {
      setFeedback({ ok: true, text: `저장 완료! 닉네임이 '${clean}'(으)로 설정됐어요.` });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const result = await onSave(clean);
      if (result && typeof result === "object" && "message" in result) {
        setFeedback({ ok: Boolean(result.ok), text: result.message || (result.ok ? "저장 완료!" : "저장에 실패했어요.") });
      } else {
        setFeedback({ ok: true, text: `저장 완료! 닉네임이 '${clean}'(으)로 설정됐어요.` });
      }
    } catch (err) {
      setFeedback({ ok: false, text: `저장 실패: ${err instanceof Error ? err.message : "알 수 없는 오류"}` });
    } finally {
      setSaving(false);
    }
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
              void save();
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
          disabled={saving}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => void save()}
          className="ink-chip rounded-full bg-[#ffe14a] px-3 py-1 text-[12px] font-black text-[#14181d] disabled:opacity-60"
        >
          {saving ? "저장 중…" : "저장"}
        </button>
      </div>
      {feedback ? (
        <p
          data-testid="nickname-feedback"
          role="status"
          aria-live="polite"
          className={`rounded-lg px-2 py-1 text-[11px] leading-snug font-black ${feedback.ok ? "bg-[#d9f7d9] text-[#0b6b2a]" : "bg-[#ffe0e0] text-[#b31414]"}`}
        >
          {feedback.ok ? "✅ " : "⚠️ "}
          {feedback.text}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5">
        {NICKNAME_PRESETS.map((preset) => (
          <button
            key={preset}
            type="button"
            data-testid={`nickname-chip-${preset}`}
            onClick={() => {
              const next = onChange(preset);
              setDraft(typeof next === "string" ? next : preset);
              setFeedback(null);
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
            <NicknameEditor nick={state.nick} onChange={state.changeNick} onSave={state.saveNick} />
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
  const save = state.runSave;
  const saveLabel =
    save.status === "saving"
      ? "☁️ 온라인 저장 중…"
      : save.status === "saved"
        ? "☁️ 온라인 저장 완료"
        : save.status === "local"
          ? "📴 온라인 저장 실패 · 이 기기에만 저장"
          : state.board.remoteOk
            ? "온라인"
            : "오프라인 저장됨";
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
        <span data-testid="run-save-status" title={save.error ?? undefined}>
          {saveLabel}
        </span>
      </div>
      <div className="mt-1">
        <LeaderboardRows entries={entries} highlight={state.myRun?.entry ?? null} limit={10} dense />
      </div>
      <div className="mt-2.5 rounded-2xl border-2 border-[#111]/15 bg-[#f1e6d2] p-2">
        <NicknameEditor nick={state.nick} onChange={state.changeNick} onSave={state.saveNick} />
      </div>
    </div>
  );
}
