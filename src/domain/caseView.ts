// 경고 화면 · 리포트에 보여 줄 문구 (4.4 화면 7 · 8). 순수 함수만 — React · Firebase import 금지.
// 판정은 domain/case.ts가 하고, 여기서는 이미 정해진 상태를 사실 중심 문장으로 바꾸기만 한다(감정 낱말 없음).
import { caseStatusLabel, currentDeadline, evidenceTaskIds } from "./case";
import { formatMonthDay, formatShortDate, formatShortDateTime, formatTime, overdueDays } from "./date";
import type { Case, CaseEvidence, Ms, Task, Uid, Vote } from "./types";
import { participantCount } from "./vote";
import { withJosa } from "./josa";

type NameOf = (uid: Uid | null) => string;

/** "12/8 (화) 09:00" */
export function shortDateTime(ms: Ms): string {
  return `${formatShortDate(ms)} ${formatTime(ms)}`;
}

/* ── 가로 6단계 (① 경고 올림 ② 다른 팀원 동의 ③ 해명 기간 ④ 검토 ⑤ 내보내기 투표 ⑥ 결과) ── */

export type StepState = "done" | "current" | "upcoming" | "skipped";

export interface CaseStepItem {
  n: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  state: StepState;
  /** "11/25 (수) 10:12 민지" / "11/28 (토) 23:59까지" / "" */
  detail: string;
}

/** 사건이 실제로 거친 마지막 단계 (끝난 사건은 그 뒤 단계를 "건너뜀"으로) */
function reachedStep(c: Case): number {
  if (c.voteId) return 5;
  if (c.defenseDueAt !== null && c.closedAt !== null && c.closedAt > c.defenseDueAt) return 4;
  if (c.status === "review") return 4;
  if (c.seconderUid) return 3;
  return 2;
}

export function caseSteps(c: Case, nameOf: NameOf): CaseStepItem[] {
  const ended = c.closedAt !== null && !["proposed", "defense", "review", "voting"].includes(c.status);
  const reached = reachedStep(c);
  const current = ended ? 6 : ({ proposed: 2, defense: 3, review: 4, voting: 5 } as const)[c.status as "proposed" | "defense" | "review" | "voting"];
  const state = (n: number): StepState => {
    if (n === 1) return "done";
    if (ended) {
      if (n === 6) return "done";
      return n <= reached && !(n === 2 && !c.seconderUid) ? "done" : "skipped";
    }
    if (n < current) return "done";
    return n === current ? "current" : "upcoming";
  };
  const dueText = (ms: Ms | null) => (ms === null ? "" : `${formatShortDate(ms)} ${formatTime(ms)}까지`);
  const second =
    c.seconderUid && c.defenseStartedAt !== null
      ? `${formatShortDateTime(c.defenseStartedAt)} ${nameOf(c.seconderUid)}`
      : c.status === "proposed"
        ? dueText(c.secondDueAt)
        : "동의 없음";
  return [
    { n: 1, label: "경고 올림", state: state(1), detail: `${formatShortDateTime(c.proposedAt)} ${nameOf(c.proposerUid)}` },
    { n: 2, label: "다른 팀원 동의", state: state(2), detail: second },
    { n: 3, label: "해명 기간", state: state(3), detail: c.defenseDueAt !== null ? dueText(c.defenseDueAt) : "3일 이상" },
    { n: 4, label: "검토", state: state(4), detail: c.reviewDueAt !== null ? dueText(c.reviewDueAt) : "7일" },
    { n: 5, label: "내보내기 투표", state: state(5), detail: "48시간" },
    { n: 6, label: "결과", state: state(6), detail: ended ? caseStatusLabel(c.status) : "" },
  ];
}

/** 머리말 상태 배지: "해명 기간 · 2일 9시간 남음" / "통과 안 됨" */
export function caseBadgeText(c: Case, now: Ms, formatRemaining: (until: Ms, now: Ms) => string): string {
  const due = currentDeadline(c);
  const label = caseStatusLabel(c.status);
  if (due === null || due < now) return label;
  return `${label} · ${formatRemaining(due, now)}`;
}

/* ── 근거 "당시 / 현재" ───────────────────────────────────── */

/** "4차 회의 · 중간 점검" → "4차" (근거 표의 짧은 회의 이름) */
export function meetingShortLabel(label: string): string {
  return label.split(" · ")[0].replace(/\s*회의$/, "").trim() || label;
}

/** 회의 불참 근거 한 줄: "2차 11/13 · 3차 11/17 · 4차 11/20 불참 (참석 기록 고정됨)" */
export function absenceSummary(items: readonly CaseEvidence[]): string {
  const parts = items.map((e) => `${meetingShortLabel(e.label)} ${formatMonthDay(e.at)}`);
  return `${parts.join(" · ")} 불참 (참석 기록 고정됨)`;
}

export interface EvidenceNow {
  text: string;
  /** 근거가 풀린 상태(완료)인가 — 회색 완료 톤 */
  resolved: boolean;
}

/** 근거 할 일의 현재 상태: "미완료 · 3일 지남" / "완료 · 11/27 (금)" / "보관됨" / "찾을 수 없음" */
export function taskEvidenceNow(e: CaseEvidence, task: Pick<Task, "status" | "dueAt" | "completedAt" | "archived"> | undefined, now: Ms): EvidenceNow {
  if (!task) return { text: "찾을 수 없음", resolved: false };
  if (task.status === "done") {
    return { text: task.completedAt ? `완료 · ${shortDateTime(task.completedAt)}` : "완료", resolved: true };
  }
  if (task.archived) return { text: "보관됨 · 미완료", resolved: false };
  const late = overdueDays(task.dueAt ?? e.at, now);
  return { text: late > 0 ? `미완료 · ${late}일 지남` : `미완료 · 마감 ${formatShortDate(task.dueAt ?? e.at)}`, resolved: false };
}

/** 근거 과제를 모두 완료해 풀렸는가 (풀림 문구용) */
export function resolvedByTasks(c: Case, tasks: readonly Pick<Task, "id" | "status" | "completedAt">[]): Ms | null {
  const ids = evidenceTaskIds(c);
  if (ids.length === 0 || c.closedAt === null) return null;
  let last = 0;
  for (const id of ids) {
    const t = tasks.find((x) => x.id === id);
    if (!t || t.status !== "done" || t.completedAt === null) return null;
    last = Math.max(last, t.completedAt);
  }
  return last <= c.closedAt + 1000 ? last : null;
}

/* ── 끝난 경고의 결과 문구 ─────────────────────────────── */

/**
 * 끝난 경고의 결과 문장. isTarget이면 대상자 본인이 보는 화면이라 1인칭("나에게")으로 쓴다.
 */
export function caseOutcomeText(
  c: Case,
  nameOf: NameOf,
  tasks: readonly Pick<Task, "id" | "status" | "completedAt">[],
  isTarget = false,
): string | null {
  const target = nameOf(c.targetUid);
  const toWhom = isTarget ? "나에게" : `${target}님에게`;
  const until = c.cooldownUntil !== null ? ` ${shortDateTime(c.cooldownUntil)}까지 ${toWhom} 새 경고를 올릴 수 없어요.` : "";
  const at = c.closedAt ?? c.proposedAt;
  switch (c.status) {
    case "resolved": {
      const done = resolvedByTasks(c, tasks);
      return done !== null
        ? `${shortDateTime(done)}에 근거가 된 할 일을 완료해 경고가 풀렸어요.${until}`
        : `${shortDateTime(at)}에 검토 기간에서 경고를 끝냈어요.${until}`;
    }
    case "rejected":
      return `내보내기 투표가 통과되지 않았어요.${until}`;
    case "passed":
      return `내보내기 투표가 통과돼 ${isTarget ? "나는" : `${target}님은`} ${shortDateTime(at)}부터 이 팀 공간에서 빠졌어요. 기록은 리포트에 그대로 남아요.`;
    case "withdrawn":
      return `${shortDateTime(at)}에 ${nameOf(c.proposerUid)}님이 경고를 거뒀어요.${until}`;
    case "lapsed":
      if (!c.seconderUid) return `48시간 안에 동의한 팀원이 없어 ${shortDateTime(at)}에 경고가 사라졌어요.${until}`;
      if (c.voteId) return `투표할 수 있는 사람이 3명 미만이 돼 투표가 무효가 됐고, ${shortDateTime(at)}에 경고가 사라졌어요.${until}`;
      return `검토 기간 7일 안에 다음 단계로 가지 않아 ${shortDateTime(at)}에 경고가 사라졌어요.${until}`;
    case "target_left":
      return `${isTarget ? "내가" : `${target}님이`} 팀을 나가 ${shortDateTime(at)}에 경고가 끝났어요.`;
    default:
      return null;
  }
}

/* ── 리포트: 투표 결과 한 줄 ───────────────────────────── */

function optionLabels(vote: Pick<Vote, "options">, ids: readonly string[]): string {
  return ids.map((id) => vote.options.find((o) => o.id === id)?.label ?? "알 수 없는 선택지").join(" · ");
}

function withCount(vote: Pick<Vote, "options" | "tally">, ids: readonly string[]): string {
  const label = optionLabels(vote, ids);
  if (ids.length !== 1) return label;
  const n = vote.tally[ids[0]];
  return typeof n === "number" && n > 0 ? `${label} ${n}표` : label;
}

/**
 * 투표 결과 한 줄: "팀플 관리 서비스 4표" / "동점이라 결선에서 하은으로 결정" / "추첨으로 결정 · 하은" / "무효 (2/5명 참여)" / "통과" / "통과 안 됨".
 * runoff = 이 투표가 동점으로 만든 결선 투표 (있으면)
 */
export function voteResultText(vote: Vote, runoff?: Vote | null): string {
  if (vote.status === "cancelled") return "취소됨";
  if (vote.status === "open") return "진행 중";
  const r = vote.result;
  if (!r) return "집계 중";
  const participation = `${participantCount(vote)}/${vote.eligibleUids.length}명 참여`;
  switch (r.outcome) {
    case "passed":
      return "통과";
    case "rejected":
      return "통과 안 됨";
    case "void_quorum":
    case "void_empty":
      return `무효 (${participation})`;
    case "draw":
      return `추첨으로 결정 · ${optionLabels(vote, r.winnerOptionIds)}`;
    case "tie_runoff": {
      if (!runoff || runoff.status === "open") return "동점이라 결선 진행 중";
      if (!runoff.result || runoff.status !== "closed") return "동점이라 결선을 했지만 무효";
      const winner = optionLabels(runoff, runoff.result.winnerOptionIds);
      return runoff.result.outcome === "draw" ? `동점이라 결선 뒤 추첨으로 결정 · ${winner}` : `동점이라 결선에서 ${withJosa(winner, "으로/로")} 결정`;
    }
    case "decided":
      return withCount(vote, r.winnerOptionIds);
  }
}
