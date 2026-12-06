"use client";

// 투표 구독 · 파생 값 (6.7절 useVotes / useVote / useBallots, 6.10 낙관적 투표).
// 대시보드는 useOpenVotes(teamId, now)만 쓰면 된다 (now = useNow()).
import { collection, doc, onSnapshot } from "firebase/firestore";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ballotSchema, voteSchema } from "@/domain/schemas";
import type { Ballot, Vote } from "@/domain/types";
import { hasVoted, resultAccess, sharesTallyAfterVote, voteCardState, type VoteCardState } from "@/domain/vote";
import { getClientDb } from "@/lib/firebase/client";
import { ApiError } from "@/services/apiClient";
import { castBallot, closeVote } from "@/services/voteApi";
import { useAuth } from "./useAuth";
import { useCollection, type SubscriptionStatus } from "./useCollection";
import { useDoc } from "./useDoc";
import { isServerClockSynced, nowMs, startServerClockSync, subscribeServerClock } from "@/services/serverClock";

export interface VotesState {
  /** 팀의 모든 투표 (결선 · 추방 포함) */
  votes: Vote[];
  byId: ReadonlyMap<string, Vote>;
  status: SubscriptionStatus;
  retry: () => void;
}

/** 팀의 투표 전체 (팀당 수십 건이라 통째로 구독하고 화면에서 거른다 — 6.9) */
export function useVotes(teamId: string): VotesState {
  const ref = useMemo(() => collection(getClientDb(), "teams", teamId, "votes"), [teamId]);
  const { data: raw, status, retry } = useCollection(ref, voteSchema);
  const data = useSharedTallies(teamId, raw);
  const byId = useMemo(() => new Map(data.map((v) => [v.id, v])), [data]);
  useAutoFinalize(teamId, data);
  return { votes: data, byId, status, retry };
}

/**
 * "투표한 뒤 공개"(기명) 투표는 진행 중 득표수가 투표 문서에 없다 (보안 리뷰 M1 — 안 한 사람이 못 보게).
 * 내가 투표한 뒤에는 서버가 따로 두는 사본(votes/{id}/shared/tally)을 구독해 tally에 채운다.
 */
function useSharedTallies(teamId: string, votes: Vote[]): Vote[] {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const ids = useMemo(
    () => (uid ? votes.filter((v) => v.status === "open" && sharesTallyAfterVote(v) && hasVoted(v, uid)).map((v) => v.id) : []),
    [votes, uid],
  );
  const key = ids.join(",");
  const [tallies, setTallies] = useState<Record<string, Record<string, number>>>({});
  useEffect(() => {
    if (!key) return;
    const unsubs = key.split(",").map((voteId) =>
      onSnapshot(
        doc(getClientDb(), "teams", teamId, "votes", voteId, "shared", "tally"),
        (snap) => {
          const d = snap.data();
          if (!d) return;
          const tally: Record<string, number> = {};
          for (const [k, v] of Object.entries(d)) if (typeof v === "number") tally[k] = v;
          setTallies((prev) => ({ ...prev, [voteId]: tally }));
        },
        // 용지가 막 저장되는 사이에는 규칙이 아직 거부할 수 있다 → 다음 변경 때 다시 구독
        () => undefined,
      ),
    );
    return () => unsubs.forEach((u) => u());
  }, [teamId, key]);
  return useMemo(() => {
    if (!key) return votes;
    const wanted = new Set(key.split(","));
    return votes.map((v) => (wanted.has(v.id) && tallies[v.id] ? { ...v, tally: tallies[v.id] } : v));
  }, [votes, tallies, key]);
}

/** 투표 하나 */
export function useVote(teamId: string, voteId: string | null) {
  const ref = useMemo(() => (voteId ? doc(getClientDb(), "teams", teamId, "votes", voteId) : null), [teamId, voteId]);
  return useDoc(ref, voteSchema);
}

/** 내 용지 (익명이어도 내 것은 읽을 수 있다) */
export function useMyBallot(teamId: string, voteId: string | null) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const ref = useMemo(
    () => (voteId && uid ? doc(getClientDb(), "teams", teamId, "votes", voteId, "ballots", uid) : null),
    [teamId, voteId, uid],
  );
  return useDoc(ref, ballotSchema);
}

/**
 * 기명 투표의 용지 목록 (누가 무엇을 골랐는지). 보안 규칙이 허락할 때만 구독한다:
 * 익명이 아니고, 지금 결과를 볼 수 있을 때 (always / 확정 뒤 / afterVote면 내가 투표한 뒤).
 */
export function useBallots(teamId: string, vote: Vote | null, viewerUid: string | null) {
  const canRead =
    vote !== null &&
    viewerUid !== null &&
    !vote.anonymous &&
    vote.type !== "kick" &&
    (vote.resultVisibility === "always" || vote.status !== "open" || (vote.resultVisibility === "afterVote" && hasVoted(vote, viewerUid)));
  const ref = useMemo(
    () => (canRead && vote ? collection(getClientDb(), "teams", teamId, "votes", vote.id, "ballots") : null),
    [canRead, teamId, vote],
  );
  const state = useCollection<Ballot>(ref, ballotSchema);
  return { ...state, canRead };
}

/* ── 마감 뒤 결과 확정 ───────────────────────────────── */

/**
 * 마감 시각이 지난 open 투표를 서버에 확정해 달라고 한 번 요청한다 (3.3 "마감 뒤 처음 본 사람의 화면").
 * 서버가 멱등이라 여러 화면에서 동시에 불러도 결과는 하나다. 다음 마감 시각에 맞춰 타이머를 건다.
 */
export function useAutoFinalize(teamId: string, votes: readonly Vote[]): void {
  const asked = useRef(new Set<string>());
  const [tick, setTick] = useState(0);
  // 서버 시각을 받기 전에는 기기 시계로 마감을 판단하지 않는다 (시연용 서버 시계와 다르면 409가 난다)
  useEffect(() => {
    startServerClockSync();
    return subscribeServerClock(() => setTick((n) => n + 1));
  }, []);
  useEffect(() => {
    if (!isServerClockSynced()) return;
    const now = nowMs();
    const open = votes.filter((v) => v.status === "open");
    for (const v of open) {
      if (v.closesAt <= now && !asked.current.has(v.id)) {
        asked.current.add(v.id);
        closeVote(teamId, v.id).catch(() => {
          // 실패하면 다음 기회(새로 열거나 대시보드)에 다시 확정된다 — 결과는 달라지지 않는다 (9.1 #4)
        });
      }
    }
    const next = open.map((v) => v.closesAt).filter((t) => t > now);
    if (next.length === 0) return;
    const wait = Math.min(Math.min(...next) - now + 500, 2_147_000_000);
    const timer = window.setTimeout(() => setTick((n) => n + 1), wait);
    return () => window.clearTimeout(timer);
  }, [teamId, votes, tick]);
}

/* ── 낙관적 투표 (6.10) ─────────────────────────────── */

/** 투표 오류 → 화면 문구 (4.4 화면 5 "오류") */
export function ballotErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "VOTE_CLOSED") return "방금 마감된 투표예요.";
    if (e.code === "NOT_ELIGIBLE") return "투표가 열린 뒤에 들어와서 이번 투표권은 없어요.";
    if (e.code === "NETWORK") return "연결되면 다시 시도해 주세요.";
    if (e.code === "RATE_LIMITED") return e.message;
  }
  return "투표하지 못했어요. 다시 눌러 주세요.";
}

export interface CastBallotState {
  /** 서버 응답 전까지 화면에 겹쳐 보일 내 선택 (null이면 구독 값 그대로) */
  pendingOptionIds: string[] | null;
  pending: boolean;
  /** 성공하면 true. 실패하면 pending을 비우고(→ 원래 상태) 오류를 던진다 */
  cast: (optionIds: string[]) => Promise<{ autoClosed: boolean }>;
}

export function useCastBallot(teamId: string, voteId: string): CastBallotState {
  const [pendingOptionIds, setPendingOptionIds] = useState<string[] | null>(null);
  const inFlight = useRef(false);
  const cast = useCallback(
    async (optionIds: string[]) => {
      if (inFlight.current) return { autoClosed: false };
      inFlight.current = true;
      setPendingOptionIds(optionIds); // await 앞에서 화면부터 바꾼다 (6.10)
      try {
        const r = await castBallot(teamId, voteId, optionIds);
        return { autoClosed: r.autoClosed };
      } finally {
        inFlight.current = false;
        setPendingOptionIds(null);
      }
    },
    [teamId, voteId],
  );
  return { pendingOptionIds, pending: pendingOptionIds !== null, cast };
}

/* ── 목록 · 대시보드용 파생 값 ─────────────────────────── */

/** 화면에 보이는 "투표 한 건": 1차 투표 + (있으면) 결선. 결선은 따로 목록에 나오지 않는다 */
export interface VoteThread {
  /** 1차 투표 (목록의 기준) */
  root: Vote;
  /** 결선 투표 (동점으로 만들어졌으면) */
  runoff: Vote | null;
  /** 지금 표를 받는 쪽 (결선이 열려 있으면 결선) */
  active: Vote;
}

export function voteThreads(votes: readonly Vote[]): VoteThread[] {
  const byId = new Map(votes.map((v) => [v.id, v]));
  return votes
    .filter((v) => v.round === 1)
    .map((root) => {
      const runoff = root.runoffVoteId ? (byId.get(root.runoffVoteId) ?? null) : null;
      return { root, runoff, active: runoff ?? root };
    });
}

/** 목록 탭: 진행 중(아직 확정 전 — 집계 중 · 결선 진행 중 포함) / 마감 */
export function isThreadOpen(t: VoteThread): boolean {
  return t.active.status === "open";
}

/** 마감 · 확정 시각 (마감 탭 정렬 · 표시) */
export function threadEndedAt(t: VoteThread): number {
  return t.active.result?.finalizedAt ?? t.active.closesAt;
}

export function threadState(t: VoteThread, uid: string, now: number): VoteCardState {
  if (t.runoff && t.runoff.status === "open") {
    // 결선이 열려 있으면 결선 기준으로 (투표 전 · 투표함 · 집계 중)
    const s = voteCardState(t.runoff, uid, now);
    return s === "before" ? "runoff" : s;
  }
  return voteCardState(t.root, uid, now, t.runoff);
}

export interface OpenVoteItem extends VoteThread {
  state: VoteCardState;
  /** 내가 지금 표를 낼 수 있는가 (투표 전 · 결선 투표 전) */
  needsMyVote: boolean;
  /** 1위 선택지 (공개된 득표 기준, 볼 수 없거나 0표면 null) */
  leading: { label: string; count: number } | null;
  /** 내 투표 (기명 · 익명 모두 참여 여부만 — 무엇을 골랐는지는 useMyBallot) */
  voted: boolean;
}

/**
 * 진행 중인 투표 (3.2 B4): 내가 아직 안 한 투표 먼저, 그다음 마감 가까운 순.
 * 마감 시각이 지났는데 확정 전이면 state "tallying"(집계 중)으로 — 투표 버튼을 숨긴다.
 * `now`는 부르는 쪽에서 useNow()로 넘긴다 (렌더 중에 Date.now()를 부르지 않게).
 */
export function useOpenVotes(teamId: string, now: number): { votes: OpenVoteItem[]; status: SubscriptionStatus; retry: () => void } {
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const { votes, status, retry } = useVotes(teamId);
  const items = useMemo(() => {
    return voteThreads(votes)
      .filter(isThreadOpen)
      .map((t): OpenVoteItem => {
        const state = threadState(t, uid, now);
        const access = resultAccess(t.active, uid, now);
        let leading: OpenVoteItem["leading"] = null;
        if (access.counts) {
          for (const o of t.active.options) {
            const c = t.active.tally[o.id] ?? 0;
            if (c > 0 && (!leading || c > leading.count)) leading = { label: o.label, count: c };
          }
        }
        return { ...t, state, needsMyVote: state === "before" || state === "runoff", leading, voted: hasVoted(t.active, uid) };
      })
      .sort((a, b) => Number(b.needsMyVote) - Number(a.needsMyVote) || a.active.closesAt - b.active.closesAt);
  }, [votes, uid, now]);
  return { votes: items, status, retry };
}
