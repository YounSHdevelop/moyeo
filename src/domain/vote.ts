// src/domain/vote.ts
// 투표 엔진 (기획서 3.3절). 집계 · 정족수 · 결과 판정 · 공개 시점 · 추방 투표 판정.
// 순수 함수만 둔다. 서버(Route Handler)와 화면이 같은 규칙을 쓴다.
import { DAY, HOUR } from "./date";
import type { Ms, Uid, Vote, VoteOption, VoteOutcome, VoteType } from "./types";

/* ── 상수 ───────────────────────────────────────────────── */

export const VOTE_MIN_OPTIONS = 2;
export const VOTE_MAX_OPTIONS = 10;
export const VOTE_DEFAULT_DURATION: Ms = 24 * HOUR;
export const VOTE_MIN_DURATION: Ms = 1 * HOUR;
export const VOTE_MAX_DURATION: Ms = 14 * DAY;
export const RUNOFF_DURATION: Ms = 24 * HOUR;
export const KICK_DURATION: Ms = 48 * HOUR;
/** 추방 투표의 고정 선택지 ID */
export const KICK_YES = "yes";
export const KICK_NO = "no";
/** 추방 투표를 열 수 있는 최소 팀원 수(대상자 포함) — 투표권자 3명 이상 */
export const KICK_MIN_TEAM_SIZE = 4;
export const KICK_MIN_ELIGIBLE = KICK_MIN_TEAM_SIZE - 1;

/* ── 정족수 · 참여 ──────────────────────────────────────── */

/** 과반: n명 중 floor(n/2)+1명. 5명 → 3, 4명 → 3, 1명 → 1, 0명 → 0 */
export function majorityOf(n: number): number {
  return n <= 0 ? 0 : Math.floor(n / 2) + 1;
}

/** 투표 종류별 정족수. 추방은 전원 참여, 그 밖에는 과반 참여 */
export function quorumFor(type: VoteType, eligibleCount: number): number {
  return type === "kick" ? eligibleCount : majorityOf(eligibleCount);
}

/** 지금 투표권이 있고 실제로 참여한 사람 (중간에 나간 사람은 분모와 분자 모두에서 빠진다) */
export function participantUids(vote: Pick<Vote, "eligibleUids" | "votedUids">): Uid[] {
  const eligible = new Set(vote.eligibleUids);
  return [...new Set(vote.votedUids)].filter((u) => eligible.has(u));
}

export function participantCount(vote: Pick<Vote, "eligibleUids" | "votedUids">): number {
  return participantUids(vote).length;
}

export function isEligible(vote: Pick<Vote, "eligibleUids">, uid: Uid): boolean {
  return vote.eligibleUids.includes(uid);
}

export function hasVoted(vote: Pick<Vote, "votedUids">, uid: Uid): boolean {
  return vote.votedUids.includes(uid);
}

/** 투표권자 전원이 참여했는가 (투표권자 0명이면 false) */
export function allVoted(vote: Pick<Vote, "eligibleUids" | "votedUids">): boolean {
  return vote.eligibleUids.length > 0 && participantCount(vote) === vote.eligibleUids.length;
}

/* ── 마감 ──────────────────────────────────────────────── */

/** 표를 더 받을 수 없는가 (서버 시각 기준). closesAt 시각부터 마감이다 */
export function isVoteEnded(vote: Pick<Vote, "status" | "closesAt">, now: Ms): boolean {
  return vote.status !== "open" || now >= vote.closesAt;
}

/** 전원 투표로 자동 조기 마감되는가. 추방 투표는 조기 마감이 없다(48시간 유지) */
export function shouldAutoClose(vote: Pick<Vote, "type" | "status" | "eligibleUids" | "votedUids">): boolean {
  return vote.status === "open" && vote.type !== "kick" && allVoted(vote);
}

/** 지금 결과 확정(#17)을 실행해도 되는가 */
export function canFinalize(vote: Vote, now: Ms): boolean {
  if (vote.status !== "open") return false;
  return now >= vote.closesAt || shouldAutoClose(vote);
}

/** 마감 시각 검사: 만든 시각에서 1시간~14일 사이 */
export function isValidClosesAt(createdAt: Ms, closesAt: Ms): boolean {
  const d = closesAt - createdAt;
  return d >= VOTE_MIN_DURATION && d <= VOTE_MAX_DURATION;
}

/* ── 용지 검증 · 집계 ──────────────────────────────────── */

export type BallotError = "INVALID_OPTION";

/**
 * 투표하기 요청의 선택 검증. 문제가 없으면 null.
 * 없는 선택지, 중복, 0개, 단일 선택인데 2개 이상 → INVALID_OPTION
 */
export function validateBallot(
  vote: Pick<Vote, "options" | "multiple" | "type">,
  optionIds: readonly string[],
): BallotError | null {
  if (optionIds.length === 0) return "INVALID_OPTION";
  if (new Set(optionIds).size !== optionIds.length) return "INVALID_OPTION";
  const single = vote.type === "kick" || !vote.multiple;
  if (single && optionIds.length > 1) return "INVALID_OPTION";
  const valid = new Set(vote.options.map((o) => o.id));
  return optionIds.every((id) => valid.has(id)) ? null : "INVALID_OPTION";
}

/** 모든 선택지를 0으로 채운 빈 집계 */
export function emptyTally(options: readonly Pick<VoteOption, "id">[]): Record<string, number> {
  const t: Record<string, number> = {};
  for (const o of options) t[o.id] = 0;
  return t;
}

/** 용지 목록에서 집계를 처음부터 계산 (검증 · 복구용). 없는 선택지는 무시 */
export function tallyBallots(
  options: readonly Pick<VoteOption, "id">[],
  ballots: readonly { optionIds: readonly string[] }[],
): Record<string, number> {
  const t = emptyTally(options);
  for (const b of ballots) {
    for (const id of new Set(b.optionIds)) {
      if (id in t) t[id] += 1;
    }
  }
  return t;
}

/** 표 바꾸기: 이전 선택을 빼고 새 선택을 더한 새 집계 (#15 ④). 원본은 바꾸지 않는다 */
export function applyBallotChange(
  tally: Readonly<Record<string, number>>,
  prev: readonly string[] | null,
  next: readonly string[],
): Record<string, number> {
  const t: Record<string, number> = { ...tally };
  for (const id of prev ?? []) t[id] = Math.max(0, (t[id] ?? 0) - 1);
  for (const id of next) t[id] = (t[id] ?? 0) + 1;
  return t;
}

/** 득표 비율(0~100 정수). 분모 0이면 0 */
export function percentOf(count: number, total: number): number {
  return total <= 0 ? 0 : Math.round((count / total) * 100);
}

/* ── 결과 판정 ─────────────────────────────────────────── */

export interface Decision {
  outcome: VoteOutcome;
  /** decided · draw: 이긴 선택지(draw는 추첨된 1개) / tie_runoff: 결선 후보 / kick · 무효: [] */
  winnerOptionIds: string[];
  /** 동점이었던 선택지 (tie_runoff · draw에서만, 기록용) */
  tiedOptionIds: string[];
  /** 판정에 쓴 참여자 수 · 정족수 ("무효(참여 2/5)" 표시용) */
  participants: number;
  eligible: number;
  quorum: number;
}

/**
 * 마감된 투표의 결과를 판정한다 (3.3절 · #17 ③).
 * - 0표 → void_empty
 * - 정족수 미달 → void_quorum
 * - 최다 득표 1개 → decided
 * - 동점: 1차(round 1) → tie_runoff(결선 후보 = 동점 선택지), 결선(round 2) → draw(추첨 1개)
 * - 추방: 투표권자 3명 미만 → void_quorum, 전원 참여 + 반대 0 → passed, 그 외 → rejected
 *
 * `pick(n)`은 0 ≤ i < n 인 정수를 돌려주는 추첨 함수 (서버 난수. 테스트에서 고정 가능).
 */
export function decide(
  vote: Pick<Vote, "type" | "options" | "eligibleUids" | "votedUids" | "quorum" | "round">,
  tally: Readonly<Record<string, number>>,
  pick: (n: number) => number = (n) => Math.floor(Math.random() * n),
): Decision {
  const participants = participantCount(vote);
  const eligible = vote.eligibleUids.length;
  const base = { participants, eligible, quorum: vote.quorum };

  if (vote.type === "kick") {
    return { ...base, ...decideKick(vote, tally) };
  }

  if (participants === 0) {
    return { ...base, outcome: "void_empty", winnerOptionIds: [], tiedOptionIds: [] };
  }
  if (participants < vote.quorum) {
    return { ...base, outcome: "void_quorum", winnerOptionIds: [], tiedOptionIds: [] };
  }

  const counts = vote.options.map((o) => ({ id: o.id, n: tally[o.id] ?? 0 }));
  const max = Math.max(...counts.map((c) => c.n));
  if (max <= 0) {
    // 참여는 했지만 남은 선택지에 표가 없음(이론상) → 0표와 같게 무효
    return { ...base, outcome: "void_empty", winnerOptionIds: [], tiedOptionIds: [] };
  }
  const top = counts.filter((c) => c.n === max).map((c) => c.id);
  if (top.length === 1) {
    return { ...base, outcome: "decided", winnerOptionIds: top, tiedOptionIds: [] };
  }
  if (vote.round === 1) {
    return { ...base, outcome: "tie_runoff", winnerOptionIds: top, tiedOptionIds: top };
  }
  const i = pick(top.length);
  const chosen = top[Math.min(Math.max(0, Math.floor(i)), top.length - 1)];
  return { ...base, outcome: "draw", winnerOptionIds: [chosen], tiedOptionIds: top };
}

/**
 * 추방 투표 판정 (3.4절 규칙 9 · 10).
 * 대상자를 뺀 투표권자 "전원이 참여해 전원 찬성"일 때만 가결. 반대 · 미투표가 하나라도 있으면 부결.
 * 진행 중 투표권자가 줄어 3명 미만이 되면 무효(9.1절 #7, 사건은 소멸).
 */
export function decideKick(
  vote: Pick<Vote, "eligibleUids" | "votedUids">,
  tally: Readonly<Record<string, number>>,
): Pick<Decision, "outcome" | "winnerOptionIds" | "tiedOptionIds"> {
  const none = { winnerOptionIds: [], tiedOptionIds: [] };
  if (vote.eligibleUids.length < KICK_MIN_ELIGIBLE) return { outcome: "void_quorum", ...none };
  const everyoneVoted = allVoted(vote);
  const noVotes = tally[KICK_NO] ?? 0;
  const yesVotes = tally[KICK_YES] ?? 0;
  const passed = everyoneVoted && noVotes === 0 && yesVotes >= vote.eligibleUids.length;
  return { outcome: passed ? "passed" : "rejected", ...none };
}

/** 결과가 무효(정족수 미달 · 0표)인가 → Vote.status = "void" */
export function isVoidOutcome(outcome: VoteOutcome): boolean {
  return outcome === "void_quorum" || outcome === "void_empty";
}

/** 판정 결과 → 투표 문서의 다음 status */
export function statusAfter(outcome: VoteOutcome): "closed" | "void" {
  return isVoidOutcome(outcome) ? "void" : "closed";
}

/**
 * 결선 투표 문서 만들기 (tie_runoff일 때 #17 ④). 결선은 1회뿐이라 round 2에서는 만들지 않는다.
 * 동점 선택지만, 같은 투표권자 · 설정으로 24시간.
 */
export function makeRunoff(
  parent: Vote,
  tiedOptionIds: readonly string[],
  now: Ms,
): Omit<Vote, "id"> | null {
  if (parent.round !== 1 || tiedOptionIds.length < 2) return null;
  const tied = new Set(tiedOptionIds);
  const options = parent.options.filter((o) => tied.has(o.id));
  return {
    type: parent.type,
    title: parent.title,
    description: parent.description,
    options,
    multiple: false,
    anonymous: parent.anonymous,
    allowAddOption: false,
    resultVisibility: parent.resultVisibility,
    quorum: parent.quorum,
    eligibleUids: [...parent.eligibleUids],
    votedUids: [],
    tally: usesPrivateTally(parent) ? {} : emptyTally(options),
    closesAt: now + RUNOFF_DURATION,
    status: "open",
    result: null,
    round: 2,
    parentVoteId: parent.id,
    runoffVoteId: null,
    caseId: null,
    createdBy: parent.createdBy,
    createdAt: now,
  };
}

/* ── 결과 공개 ─────────────────────────────────────────── */

/**
 * 득표수를 마감 전까지 비공개 집계(`votes/{id}/private/tally`)에 둬야 하는가.
 * 추방 · "마감 뒤 공개" · "투표한 뒤 공개" · 익명 투표는 공개 `tally`를 마감 전까지 {}로 둔다
 * (보안 리뷰 M1: "투표한 뒤 공개"인데 투표 문서에 득표수가 있으면 투표 안 한 사람도 읽을 수 있었다.
 *  M2: 익명 투표의 실시간 득표수 + 투표한 사람 목록으로 누가 무엇을 골랐는지 추정할 수 있었다).
 */
export function usesPrivateTally(vote: Pick<Vote, "type" | "resultVisibility"> & Partial<Pick<Vote, "anonymous">>): boolean {
  return vote.type === "kick" || vote.resultVisibility !== "always" || vote.anonymous === true;
}

/**
 * "투표한 뒤 공개"(기명) 투표의 득표수 사본(`votes/{id}/shared/tally`)을 둘까.
 * 규칙이 "내 용지가 있거나 마감 시각이 지난 팀원"에게만 이 문서를 읽게 한다 (M1).
 */
export function sharesTallyAfterVote(vote: Pick<Vote, "type" | "resultVisibility" | "anonymous">): boolean {
  return vote.type !== "kick" && vote.resultVisibility === "afterVote" && !vote.anonymous;
}

/** 익명 투표는 결과를 마감 뒤에만 공개한다 (M2: 실시간 득표 변화로 누가 골랐는지 추정 방지) */
export function effectiveResultVisibility(anonymous: boolean, requested: Vote["resultVisibility"]): Vote["resultVisibility"] {
  return anonymous ? "afterClose" : requested;
}

export interface ResultAccess {
  /** 득표수 · 막대를 보여도 되는가 */
  counts: boolean;
  /** 결과(결정 · 무효 · 가결/부결)를 보여도 되는가 */
  outcome: boolean;
}

/**
 * 이 사람에게 지금 결과를 보여 줘도 되는가 (3.3절 "결과 공개").
 * - 추방: 득표수는 끝까지 비공개, 결과(가결/부결)는 확정 뒤에만
 * - always: 항상 / afterVote: 내가 투표했거나 마감 뒤 / afterClose: 확정 뒤
 */
export function resultAccess(
  vote: Pick<Vote, "type" | "status" | "resultVisibility" | "votedUids" | "closesAt">,
  viewerUid: Uid,
  now: Ms,
): ResultAccess {
  const finalized = vote.status === "closed" || vote.status === "void";
  if (vote.type === "kick") return { counts: false, outcome: finalized };
  switch (vote.resultVisibility) {
    case "always":
      return { counts: true, outcome: finalized };
    case "afterVote":
      return { counts: hasVoted(vote, viewerUid) || isVoteEnded(vote, now), outcome: finalized };
    case "afterClose":
      return { counts: finalized, outcome: finalized };
  }
}

/* ── 투표 카드 7상태 (3.3절) ───────────────────────────── */

export type VoteCardState =
  | "before" //        내가 투표 전
  | "voted" //         내가 투표함
  | "not_eligible" //  투표권 없음
  | "tallying" //      집계 중 (마감 시각이 지났는데 아직 확정 전)
  | "closed" //        마감 · 결과 확정
  | "void" //          무효 (정족수 미달 · 0표 · 취소)
  | "runoff"; //       결선 진행 중 (1차 투표가 동점으로 결선을 만든 상태)

/**
 * 카드 상태. 1차 투표가 tie_runoff로 닫혔으면 `runoff`(결선 투표 문서)를 함께 넘긴다:
 * 결선이 아직 열려 있으면 "runoff", 결선이 끝났으면 결선의 상태를 따른다.
 */
export function voteCardState(vote: Vote, viewerUid: Uid, now: Ms, runoff?: Vote | null): VoteCardState {
  if (vote.status === "cancelled" || vote.status === "void") return "void";
  if (vote.status === "closed") {
    if (vote.result?.outcome !== "tie_runoff") return "closed";
    if (!runoff || runoff.status === "open") return "runoff";
    return runoff.status === "closed" ? "closed" : "void";
  }
  if (now >= vote.closesAt) return "tallying";
  if (!isEligible(vote, viewerUid)) return "not_eligible";
  return hasVoted(vote, viewerUid) ? "voted" : "before";
}

/** 1위 선택지 (공개된 집계 기준, 동점이면 선택지 순서상 앞의 것). 득표 0이면 null */
export function leadingOption(
  vote: Pick<Vote, "options">,
  tally: Readonly<Record<string, number>>,
): { option: VoteOption; count: number } | null {
  let best: { option: VoteOption; count: number } | null = null;
  for (const option of vote.options) {
    const count = tally[option.id] ?? 0;
    if (count > 0 && (best === null || count > best.count)) best = { option, count };
  }
  return best;
}
