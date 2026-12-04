// 사건 화면 · 리포트에 보여 줄 문구 (4.4 화면 7 · 8). 순수 함수만 — React · Firebase import 금지.
// 판정은 domain/case.ts가 하고, 여기서는 이미 정해진 상태를 사실 중심 문장으로 바꾸기만 한다(감정 낱말 없음).
import { caseStatusLabel, currentDeadline, evidenceTaskIds } from "./case";
import { formatMonthDay, formatShortDate, formatShortDateTime, formatTime, overdueDays } from "./date";
import type { Case, CaseEvidence, Ms, Task, Uid, Vote } from "./types";
import { participantCount } from "./vote";

type NameOf = (uid: Uid | null) => string;

/** "12/8 (화) 09:00" */
export function shortDateTime(ms: Ms): string {
  return `${formatShortDate(ms)} ${formatTime(ms)}`;
}

/* ── 가로 6단계 (① 발의 ② 재청 ③ 소명 ④ 검토 ⑤ 추방 투표 ⑥ 결과) ── */

export type StepState = "done" | "current" | "upcoming" | "skipped";

export interface CaseStepItem {
  n: 1 | 2 | 3 | 4 | 5 | 6;
  label: string;
  state: StepState;
  /** "11/25 10:12 민지" / "~11/28 (토) 23:59" / "" */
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
  const dueText = (ms: Ms | null) => (ms === null ? "" : `~${formatShortDate(ms)} ${formatTime(ms)}`);
  const second =
    c.seconderUid && c.defenseStartedAt !== null
      ? `${formatShortDateTime(c.defenseStartedAt)} ${nameOf(c.seconderUid)}`
      : c.status === "proposed"
        ? `${dueText(c.secondDueAt)}까지`
        : "재청 없음";
  return [
    { n: 1, label: "발의", state: state(1), detail: `${formatShortDateTime(c.proposedAt)} ${nameOf(c.proposerUid)}` },
    { n: 2, label: "재청", state: state(2), detail: second },
    { n: 3, label: "소명 기간", state: state(3), detail: c.defenseDueAt !== null ? dueText(c.defenseDueAt) : "72시간 이상" },
    { n: 4, label: "검토", state: state(4), detail: c.reviewDueAt !== null ? dueText(c.reviewDueAt) : "7일" },
    { n: 5, label: "추방 투표", state: state(5), detail: "48시간" },
    { n: 6, label: "결과", state: state(6), detail: ended ? caseStatusLabel(c.status) : "" },
  ];
}

/** 머리말 상태 배지: "소명 기간 · 2일 9시간 남음" / "부결" */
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

/** 회의 불참 근거 한 줄: "2차 11/13 · 3차 11/17 · 4차 11/20 불참 (잠긴 기록)" */
export function absenceSummary(items: readonly CaseEvidence[]): string {
  const parts = items.map((e) => `${meetingShortLabel(e.label)} ${formatMonthDay(e.at)}`);
  return `${parts.join(" · ")} 불참 (잠긴 기록)`;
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
  return { text: late > 0 ? `미완료 · ${late}일 지남` : `미완료 · 기한 ${formatShortDate(task.dueAt ?? e.at)}`, resolved: false };
}

/** 근거 과제를 모두 완료해 풀렸는가 (해소됨 문구용) */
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

/* ── 끝난 사건의 결과 문구 ─────────────────────────────── */

export function caseOutcomeText(c: Case, nameOf: NameOf, tasks: readonly Pick<Task, "id" | "status" | "completedAt">[]): string | null {
  const target = nameOf(c.targetUid);
  const until = c.cooldownUntil !== null ? ` · ${shortDateTime(c.cooldownUntil)}까지 ${target}님에게 새 경고를 올릴 수 없어요` : "";
  const at = c.closedAt ?? c.proposedAt;
  switch (c.status) {
    case "resolved": {
      const done = resolvedByTasks(c, tasks);
      return done !== null
        ? `경고가 풀렸어요 · ${shortDateTime(done)} 근거 과제 완료${until}`
        : `검토 기간에 종결돼 경고가 풀렸어요 · ${shortDateTime(at)}${until}`;
    }
    case "rejected":
      return `부결됐어요${until}`;
    case "passed":
      return `가결됐어요 · ${target}님은 ${shortDateTime(at)}부터 이 팀 공간에서 제외됐어요. 기록은 리포트에 그대로 남아요.`;
    case "withdrawn":
      return `${nameOf(c.proposerUid)}님이 경고를 철회했어요 · ${shortDateTime(at)}${until}`;
    case "lapsed":
      if (!c.seconderUid) return `48시간 안에 재청이 없어 경고가 사라졌어요 · ${shortDateTime(at)}${until}`;
      if (c.voteId) return `투표권자가 3명 미만이 되어 투표가 무효가 됐고, 경고가 사라졌어요 · ${shortDateTime(at)}${until}`;
      return `검토 기간 7일 안에 다음 단계로 가지 않아 경고가 사라졌어요 · ${shortDateTime(at)}${until}`;
    case "target_left":
      return `${target}님이 팀을 나가 경고가 종료됐어요 · ${shortDateTime(at)}`;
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
 * 투표 결과 한 줄: "팀플 관리 서비스 4표" / "동점 → 결선 → 하은" / "추첨으로 결정 · 하은" / "무효(참여 2/5)" / "가결" / "부결".
 * runoff = 이 투표가 동점으로 만든 결선 투표 (있으면)
 */
export function voteResultText(vote: Vote, runoff?: Vote | null): string {
  if (vote.status === "cancelled") return "취소됨";
  if (vote.status === "open") return "진행 중";
  const r = vote.result;
  if (!r) return "집계 중";
  const participation = `참여 ${participantCount(vote)}/${vote.eligibleUids.length}`;
  switch (r.outcome) {
    case "passed":
      return "가결";
    case "rejected":
      return "부결";
    case "void_quorum":
    case "void_empty":
      return `무효(${participation})`;
    case "draw":
      return `추첨으로 결정 · ${optionLabels(vote, r.winnerOptionIds)}`;
    case "tie_runoff": {
      if (!runoff || runoff.status === "open") return "동점 → 결선 진행 중";
      if (!runoff.result || runoff.status !== "closed") return "동점 → 결선 무효";
      const prefix = runoff.result.outcome === "draw" ? "동점 → 결선 → 추첨 → " : "동점 → 결선 → ";
      return `${prefix}${optionLabels(runoff, runoff.result.winnerOptionIds)}`;
    }
    case "decided":
      return withCount(vote, r.winnerOptionIds);
  }
}
