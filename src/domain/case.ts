// src/domain/case.ts
// 경고 · 추방 절차 (기획서 3.4절): 자동 근거 계산, 기한 계산, 발의 가능 여부, 상태 기계.
// 순수 함수만 둔다. 서버(Route Handler)는 이 함수의 결과를 트랜잭션 안에서 저장만 한다.
import {
  DAY,
  HOUR,
  daysUntil,
  endOfKstDay,
  formatShortDate,
  formatShortDateTime,
  formatMonthDay,
  kstDayIndex,
} from "./date";
import { absenceConfirmers, absenceEvidenceAt, absenceState, isBackdated, personalLockAt, selfPresentUids } from "./meeting";
import { conflictUntil, reopenGraceUntil } from "./task";
import { voteParticipation } from "./report";
import { KICK_DURATION, KICK_MIN_TEAM_SIZE, KICK_NO, KICK_YES } from "./vote";
import type {
  Case,
  CaseEvidence,
  CaseStatus,
  DueAtChange,
  EvidenceKind,
  LogType,
  Meeting,
  Ms,
  ReleasedAssignment,
  Task,
  TaskExternalReopen,
  Team,
  Uid,
  Vote,
  VoteOutcome,
} from "./types";

/* ── 상수 ───────────────────────────────────────────────── */

/** 재청 기한: 발의 + 48시간 */
export const SECOND_WINDOW: Ms = 48 * HOUR;
/** 소명 기간 최소 길이: 재청 + 72시간 (그날 23:59:59까지 늘어남) */
export const DEFENSE_MIN: Ms = 72 * HOUR;
/** 검토 기간: 소명 기한 + 7일 */
export const REVIEW_PERIOD: Ms = 7 * DAY;
/** 쿨다운: 종료 + 7일 */
export const COOLDOWN: Ms = 7 * DAY;
/** 근거 (가): 수락한 일이 마감 뒤 24시간 이상 미완료 */
export const OVERDUE_GRACE: Ms = 24 * HOUR;
/** 근거 (나): 잠긴 참석 기록 기준 최근 회의 연속 2회 이상 불참 */
export const ABSENCE_STREAK = 2;
/** 발표일 3일 전부터는 새 경고 불가 */
export const NO_NEW_CASE_DAYS_BEFORE_DUE = 3;
export const REASON_MIN = 20;
export const REASON_MAX = 300;
export const DEFENSE_MAX = 1000;

export const ACTIVE_CASE_STATUSES: readonly CaseStatus[] = ["proposed", "defense", "review", "voting"];

export function isCaseActive(status: CaseStatus): boolean {
  return ACTIVE_CASE_STATUSES.includes(status);
}

/* ── 기한 계산 ─────────────────────────────────────────── */

export function secondDueAt(proposedAt: Ms): Ms {
  return proposedAt + SECOND_WINDOW;
}

/** 재청 + 72시간이 속한 날의 23:59:59 KST. 예: 11/25 13:40 → 11/28 23:59:59 */
export function defenseDueAt(secondedAt: Ms): Ms {
  return endOfKstDay(secondedAt + DEFENSE_MIN);
}

export function reviewDueAt(defenseDue: Ms): Ms {
  return defenseDue + REVIEW_PERIOD;
}

export function cooldownUntil(closedAt: Ms): Ms {
  return closedAt + COOLDOWN;
}

/** 추방 투표를 열 수 있게 되는 시각 = 소명 기한 바로 다음 순간 (예: 11/29 00:00) */
export function voteAvailableAt(c: Pick<Case, "defenseDueAt">): Ms | null {
  return c.defenseDueAt === null ? null : c.defenseDueAt + 1;
}

/* ── 자동 근거 (규칙 2) ────────────────────────────────── */

export type EvidenceTask = Pick<
  Task,
  "id" | "title" | "status" | "assigneeUid" | "acceptance" | "acceptedAt" | "dueAt" | "archived" | "createdAt"
> &
  Partial<Pick<Task, "handover" | "externalReopen" | "archivedBy" | "archivedAt" | "restoredAt" | "oversightLog">>;

/** 이 일이 근거가 되는 기준 시각: max(마감, 수락 시각) */
export function overdueBase(dueAt: Ms, acceptedAt: Ms | null): Ms {
  return Math.max(dueAt, acceptedAt ?? dueAt);
}

/**
 * 이 일이 근거가 되기 시작하는 시각 (이 시각부터 근거).
 *  - 기본: max(마감, 수락 시각) + 24시간
 *  - 남(이의 합의 · 팀장)이 완료를 취소한 일: max(마감, 수락 시각, 취소 시각) + 48시간 (3차 확인 H1 · H2)
 *  - 나갔다 돌아와 담당이 복원된 일(나가기 전엔 근거가 아니던 일): max(마감, 복원 시각) + 24시간 (M3)
 */
export function evidenceReadyAt(
  t: Partial<Pick<Task, "externalReopen" | "restoredAt">>,
  dueAt: Ms,
  acceptedAt: Ms | null,
): Ms {
  let at = overdueBase(dueAt, acceptedAt) + OVERDUE_GRACE;
  if (t.externalReopen) at = Math.max(at, reopenGraceUntil(t.externalReopen, dueAt, acceptedAt));
  if (t.restoredAt !== undefined && t.restoredAt !== null) at = Math.max(at, Math.max(dueAt, t.restoredAt) + OVERDUE_GRACE);
  return at;
}

/**
 * 나갈 때 이미 근거였던 담당인가 (3차 확인 M3). 그렇다면 다시 들어와도 유예 없이 그대로 근거(2차 검수 N1),
 * 아니라면(그 사이 마감이 지났거나 누가 마감을 과거로 바꿈) 복원 시각부터 24시간 유예.
 * 나갈 때의 마감이 기록되지 않은 예전 문서는 지금 마감으로 본다.
 */
export function wasEvidenceWhenReleased(
  r: Pick<ReleasedAssignment, "acceptance" | "acceptedAt" | "at"> & Partial<Pick<ReleasedAssignment, "dueAt">>,
  currentDueAt: Ms | null,
): boolean {
  if (r.acceptance !== "accepted" && r.acceptance !== "self") return false;
  const due = r.dueAt === undefined ? currentDueAt : r.dueAt;
  if (due === null) return false;
  return r.at >= overdueBase(due, r.acceptedAt) + OVERDUE_GRACE;
}

/**
 * 보관돼서 근거에서 빠지는가. 기한이 지난 뒤 담당자 아닌 사람이 보관했으면 보관을 무시한다
 * (3차 확인 M2: 팀장이 넘겨받아 완료 → 보관으로 원래 담당자의 근거를 지우는 것 방지). 예전 문서(보관한 사람 기록 없음)는 그대로 뺀다.
 */
export function hiddenByArchive(t: Pick<Task, "archived"> & Partial<Pick<Task, "archivedBy" | "archivedAt">>, owner: Uid, dueAt: Ms): boolean {
  if (!t.archived) return false;
  const by = t.archivedBy ?? null;
  return !(by !== null && by !== owner && (t.archivedAt ?? 0) > dueAt);
}

/** 근거 문구 끝에 붙는 "남이 완료를 취소한" 기록: "이의 합의로 완료 취소(서준·하은, 12/3)" · "팀장이 완료 취소(민지, 12/3)" */
export function externalReopenText(ext: Pick<TaskExternalReopen, "kind" | "uids" | "at">, nameOf: (uid: Uid) => string): string {
  const names = ext.uids.map(nameOf).join("·");
  return ext.kind === "dispute" ? `이의 합의로 완료 취소(${names}, ${formatMonthDay(ext.at)})` : `팀장이 완료 취소(${names}, ${formatMonthDay(ext.at)})`;
}
export type EvidenceMeeting = Pick<Meeting, "id" | "title" | "heldAt" | "attendance" | "attendanceLockAt"> &
  Partial<Pick<Meeting, "createdAt" | "createdBy" | "backdated" | "attendanceMarks" | "absenceConfirms">>;

/**
 * 근거로 쓸 수 있는 회의인가.
 *  - 지난 시각으로 만든 "기록용" 회의는 뺀다 (보안 리뷰 C1)
 *  - 회의를 만든 사람 혼자(또는 아무도) "참석"을 표시한 회의는 뺀다 (2차 검수 N2: 혼자 회의를 만들어 남을 불참 처리)
 */
export function isEvidenceMeeting(m: EvidenceMeeting): boolean {
  if (m.backdated === true) return false;
  if (m.createdAt !== undefined && isBackdated(m.heldAt, m.createdAt)) return false;
  const present = selfPresentUids(m);
  if (present.length === 0) return false;
  if (m.createdBy !== undefined && present.every((u) => u === m.createdBy)) return false;
  return true;
}

export function taskEvidenceKey(taskId: string): string {
  return `task:${taskId}`;
}
export function meetingEvidenceKey(meetingId: string): string {
  return `meeting:${meetingId}`;
}

/**
 * 기록에서 근거를 계산한다. 사람이 고르거나 고칠 수 없다.
 *
 * (가) task_overdue: 대상자가 맡은 일(self · accepted)이 마감 뒤 24시간 이상 미완료.
 *      - 정확히 24시간이 된 순간부터 근거 (now - 기준 ≥ 24h)
 *      - 기준 시각 = max(마감, 수락 시각): 기한이 지난 뒤에 수락한 일은 수락 시점부터 잰다
 *      - 수락 대기(pending) · 담당 없음 · 완료 · 보관된 일은 근거가 아니다
 *      - 만들 때 이미 지난 마감(기록 보정용, C1)은 근거에서 뺀다
 * (나) meeting_absence: 참석 기록이 잠긴 회의 중 대상자 표시 · 확인이 있는 회의를 최근부터 보고,
 *      연속 불참이 2회 이상이면 그 회의 하나하나가 근거. 이미 쓴 회의를 빼고도 2회 이상이어야 한다.
 *      - 불참 = 대상자가 "참석"을 표시하지 않았고, 본인 외 "참석"을 직접 표시한 2명 이상이 불참을 확인 (2차 검수 N2)
 *      - 본인은 참석, 2명 이상은 불참 확인 → "다툼": 근거가 아니고 연속도 끊는다 (참고 기록에 표시, N5)
 *      - 지난 시각으로 만든 "기록용" 회의 · 만든 사람 혼자 참석한 회의는 보지 않는다 (보안 리뷰 C1, N2)
 *      - "잠김"은 대상자 기준 잠금 시각(personalLockAt): 남이 잠금 직전에 확인했으면 본인이 표시할 12시간이 지나야 잠긴다
 *
 * usedKeys: 이전 사건에서 이미 쓴 근거 키 (규칙 12, 같은 근거 재사용 금지).
 * 결과는 (가) 마감 순 → (나) 회의 순.
 */
export function computeEvidence(
  tasks: readonly EvidenceTask[],
  meetings: readonly EvidenceMeeting[],
  usedKeys: Iterable<string>,
  now: Ms,
  targetUid: Uid,
  nameOf: (uid: Uid) => string = () => "팀원",
): CaseEvidence[] {
  const used = new Set(usedKeys);
  const out: CaseEvidence[] = [];

  const taskItems = tasks
    .filter((t) => {
      if (t.assigneeUid !== targetUid || t.status === "done" || t.dueAt === null) return false;
      if (hiddenByArchive(t, targetUid, t.dueAt)) return false;
      if (t.acceptance !== "accepted" && t.acceptance !== "self") return false;
      if (t.dueAt < t.createdAt) return false; // 만들 때 이미 지난 마감
      return now >= evidenceReadyAt(t, t.dueAt, t.acceptedAt) && !used.has(taskEvidenceKey(t.id));
    })
    .map((t) => ({ t, due: t.dueAt as Ms, acceptedAt: t.acceptedAt, handed: false }));
  // 팀장이 넘겨받거나 대신 완료한 일: 그때 이미 근거였으면 원래 담당자의 근거로 남는다 (2차 검수 U1 — 대행으로 근거를 지우지 못하게)
  // 팀장이 완료한 뒤 보관해도 남는다 (3차 확인 M2)
  for (const t of tasks) {
    const h = t.handover;
    if (!h || h.uid !== targetUid || hiddenByArchive(t, h.uid, h.dueAt) || used.has(taskEvidenceKey(t.id))) continue;
    if (taskItems.some((x) => x.t.id === t.id)) continue;
    taskItems.push({ t, due: h.dueAt, acceptedAt: h.acceptedAt, handed: true });
  }
  taskItems.sort((a, b) => a.due - b.due);
  for (const { t, due, acceptedAt, handed } of taskItems) {
    const accepted = acceptedAt === null ? "본인이 맡음" : `${formatMonthDay(acceptedAt)} 수락`;
    const reopened = !handed && t.externalReopen ? ` · ${externalReopenText(t.externalReopen, nameOf)}` : "";
    out.push({
      kind: "task_overdue",
      key: taskEvidenceKey(t.id),
      refId: t.id,
      label: t.title,
      detail: handed ? `${accepted} · 기한 ${formatShortDate(due)} · 기한을 넘겨 팀장이 넘겨받음` : `${accepted} · 기한 ${formatShortDate(due)} · 미완료${reopened}`,
      at: due,
    });
  }

  // 불참은 내 잠금 시각 이후 + 마지막 불참 확인 알림 뒤 24시간부터 (3차 확인 M4)
  const readyAt = (m: EvidenceMeeting) =>
    absenceState(m, targetUid) === "absent" ? absenceEvidenceAt(m, targetUid) : personalLockAt(m, targetUid);
  const locked = meetings
    .filter((m) => isEvidenceMeeting(m) && absenceState(m, targetUid) !== "none" && now >= readyAt(m))
    .sort((a, b) => b.heldAt - a.heldAt); // 최근 회의부터
  const streak: EvidenceMeeting[] = [];
  for (const m of locked) {
    if (absenceState(m, targetUid) !== "absent") break;
    streak.push(m);
  }
  const fresh = streak.filter((m) => !used.has(meetingEvidenceKey(m.id)));
  if (streak.length >= ABSENCE_STREAK && fresh.length >= ABSENCE_STREAK) {
    for (const m of [...fresh].sort((a, b) => a.heldAt - b.heldAt)) {
      out.push({
        kind: "meeting_absence",
        key: meetingEvidenceKey(m.id),
        refId: m.id,
        label: m.title,
        detail: `${formatShortDate(m.heldAt)} 불참 · 참석자 ${absenceConfirmers(m, targetUid).length || 2}명 확인 · 잠긴 기록`,
        at: m.heldAt,
      });
    }
  }
  return out;
}

export interface EvidenceGroup {
  kind: EvidenceKind;
  /** 화면 표의 "근거" 칸: "수락한 할 일 기한 지남" | "회의 연속 불참" */
  title: string;
  items: CaseEvidence[];
}

/** 근거를 종류별로 묶는다 (화면 8의 근거 표는 종류당 한 줄) */
export function groupEvidence(evidence: readonly CaseEvidence[]): EvidenceGroup[] {
  const titles: Record<EvidenceKind, string> = {
    task_overdue: "수락한 할 일 기한 지남",
    meeting_absence: "회의 연속 불참",
  };
  const order: EvidenceKind[] = ["task_overdue", "meeting_absence"];
  return order
    .map((kind) => ({ kind, title: titles[kind], items: evidence.filter((e) => e.kind === kind) }))
    .filter((g) => g.items.length > 0);
}

/**
 * 이 대상자에 대한 이전 사건들이 이미 쓴 근거 키 (진행 중 사건 포함).
 * 재청까지 가지 않은 사건(재청 전 철회 · 소멸)의 미리보기 근거는 "쓴 근거"가 아니다 (보안 리뷰 H3:
 * 우호적인 발의 → 즉시 철회로 근거를 소각하는 것 방지).
 */
export function usedEvidenceKeys(cases: readonly Pick<Case, "targetUid" | "evidence" | "seconderUid">[], targetUid: Uid): Set<string> {
  const keys = new Set<string>();
  for (const c of cases) {
    if (c.targetUid !== targetUid || c.seconderUid === null) continue;
    for (const e of c.evidence) keys.add(e.key);
  }
  return keys;
}

/** 근거가 된 할 일의 ID 목록 */
export function evidenceTaskIds(c: Pick<Case, "evidence">): string[] {
  return c.evidence.filter((e) => e.kind === "task_overdue").map((e) => e.refId);
}

/**
 * 참고 기록 (근거 아님, 회색 상자). 수락 대기 중인 배정과 투표 참여.
 * 예: "발표 대본 초안 · 11/20 배정 · 수락 대기 6일째 — 본인이 수락하지 않은 일이라 근거에 포함되지 않아요."
 */
export function referenceNotes(
  targetUid: Uid,
  tasks: readonly (Pick<Task, "title" | "assigneeUid" | "acceptance" | "assignedAt" | "archived" | "status"> & Partial<Pick<Task, "pastDueChange">>)[],
  votes: readonly Pick<Vote, "id" | "status" | "round" | "eligibleUids" | "votedUids">[],
  now: Ms,
  meetings: readonly EvidenceMeeting[] = [],
): string[] {
  const notes: string[] = [];
  // 다툼이 있는 회의 (본인은 참석, 참석자 2명 이상은 불참 확인) — 근거가 아니지만 숨기지 않는다 (2차 검수 N5)
  for (const m of [...meetings].sort((a, b) => a.heldAt - b.heldAt)) {
    if (absenceState(m, targetUid) !== "disputed") continue;
    notes.push(
      `${m.title} · ${formatShortDate(m.heldAt)} · 본인은 참석으로 표시, 참석자 ${absenceConfirmers(m, targetUid).length}명은 불참 확인 — 다툼이 있어 근거에 포함되지 않아요.`,
    );
  }
  // 팀장이 이미 지난 마감을 바꾼 일 — 근거에서 빠졌어도 숨기지 않는다 (3차 확인 M2)
  for (const t of tasks) {
    const c = t.pastDueChange;
    if (!c || t.archived || t.assigneeUid !== targetUid || c.by === targetUid) continue;
    const to = c.to === null ? "마감 없음" : formatShortDate(c.to);
    notes.push(`${t.title} · 팀장이 마감 연장(원래 기한 ${formatShortDate(c.from)} → ${to}, ${formatMonthDay(c.at)}) — 기한이 지난 뒤 바뀐 마감이에요.`);
  }
  for (const t of tasks) {
    if (t.archived || t.assigneeUid !== targetUid || t.acceptance !== "pending" || t.status === "done") continue;
    const since = t.assignedAt;
    const head = since === null ? `${t.title} · 수락 대기` : `${t.title} · ${formatMonthDay(since)} 배정 · 수락 대기 ${kstDayIndex(now) - kstDayIndex(since)}일째`;
    notes.push(`${head} — 본인이 수락하지 않은 일이라 근거에 포함되지 않아요.`);
  }
  const v = voteParticipation(targetUid, votes);
  if (v.total > 0) notes.push(`투표 참여 ${v.count}/${v.total}`);
  return notes;
}

/* ── 발의 (규칙 1 · 4 · 12 · 13 · 14) ──────────────────── */

export type ProposalBlock =
  | "NOT_FOUND" //           대상이 활동 중인 팀원이 아님
  | "FORBIDDEN" //           자기 자신 / 발의자가 팀원이 아님
  | "TEAM_PENDING_DELETE"
  | "CASE_ACTIVE_EXISTS"
  | "CASE_COOLDOWN"
  | "CASE_TOO_LATE"
  | "CASE_NO_EVIDENCE"
  | "CASE_CONFLICT"; //       근거 카드의 완료 취소(이의 · 동의 · 팀장 취소)에 참여한 지 14일 안 (3차 확인 H1 · H2)

export interface ProposalCheck {
  allowed: boolean;
  reasonCode: ProposalBlock | null;
  /** 쿨다운이면 다시 올릴 수 있는 시각 */
  availableAt: Ms | null;
}

export interface ProposalContext {
  now: Ms;
  proposerUid: Uid;
  targetUid: Uid;
  team: Pick<Team, "memberUids" | "status" | "dueAt"> & Partial<Pick<Team, "dueAtPrev" | "dueAtChangedAt" | "dueAtHistory">>;
  /** 이 팀의 모든 사건 */
  cases: readonly (Pick<Case, "targetUid" | "status" | "cooldownUntil"> & Partial<Pick<Case, "proposerUid" | "seconderUid" | "closedAt" | "lapseReason">>)[];
  /** computeEvidence 결과 */
  evidence: readonly CaseEvidence[];
  /** 근거 카드의 참여 기록을 볼 할 일들 (주면 이해충돌을 본다) */
  tasks?: readonly ConflictTask[];
}

type ConflictTask = Pick<Task, "id"> & Partial<Pick<Task, "oversightLog">>;

/**
 * 이 사람이 근거 카드 중 하나의 완료 취소(이의 올리기 · 동의 · 팀장 취소)에 참여한 지 14일이 안 됐으면
 * 그 제한이 풀리는 시각, 아니면 null (3차 확인 H1 · H2: 근거를 만든 사람이 그 근거로 발의 · 재청까지 하지 못하게).
 */
export function evidenceConflictUntil(uid: Uid, evidence: readonly Pick<CaseEvidence, "kind" | "refId">[], tasks: readonly ConflictTask[], now: Ms): Ms | null {
  let until: Ms | null = null;
  for (const e of evidence) {
    if (e.kind !== "task_overdue") continue;
    const u = conflictUntil(tasks.find((t) => t.id === e.refId)?.oversightLog, uid, now);
    if (u !== null) until = Math.max(until ?? 0, u);
  }
  return until;
}

/** 경고 올리기 가능 여부 (#19 eligibility, #20 발의 ①~⑤ 순서) */
export function checkProposal(ctx: ProposalContext): ProposalCheck {
  const block = (reasonCode: ProposalBlock, availableAt: Ms | null = null): ProposalCheck => ({
    allowed: false,
    reasonCode,
    availableAt,
  });
  const { team, now } = ctx;
  if (!team.memberUids.includes(ctx.targetUid)) return block("NOT_FOUND");
  if (ctx.proposerUid === ctx.targetUid || !team.memberUids.includes(ctx.proposerUid)) return block("FORBIDDEN");
  if (team.status !== "active") return block("TEAM_PENDING_DELETE");
  if (ctx.cases.some((c) => isCaseActive(c.status))) return block("CASE_ACTIVE_EXISTS");
  const cooldowns = ctx.cases
    .filter((c) => c.targetUid === ctx.targetUid && c.cooldownUntil !== null && c.cooldownUntil > now)
    .map((c) => c.cooldownUntil as Ms);
  // 재청 전에 끝난(철회 · 소멸) 사건은 대상자 쿨다운이 없는 대신, 그 발의자 본인만 7일 동안 같은 사람에게 다시 못 올린다 (H3)
  for (const c of ctx.cases) {
    if (c.targetUid !== ctx.targetUid || c.proposerUid !== ctx.proposerUid || c.seconderUid !== null || c.closedAt == null) continue;
    if (c.status !== "withdrawn" && c.status !== "lapsed") continue;
    // 대상자가 근거를 해소해(결과를 붙여 완료 등) 재청 전에 소멸했으면 정당한 해소라 발의자 쿨다운이 없다 (3차 확인 M1)
    if (c.status === "lapsed" && c.lapseReason === "evidence_gone") continue;
    const until = cooldownUntil(c.closedAt);
    if (until > now) cooldowns.push(until);
  }
  if (cooldowns.length > 0) return block("CASE_COOLDOWN", Math.max(...cooldowns));
  if (isTooCloseToDue(effectiveDueForProposal(team, now), now)) return block("CASE_TOO_LATE");
  if (ctx.evidence.length === 0) return block("CASE_NO_EVIDENCE");
  const conflict = ctx.tasks ? evidenceConflictUntil(ctx.proposerUid, ctx.evidence, ctx.tasks, now) : null;
  if (conflict !== null) return block("CASE_CONFLICT", conflict);
  return { allowed: true, reasonCode: null, availableAt: null };
}

/** 발표일을 바꾼 뒤 이 시간 동안은 이전 발표일로 "3일 전" 판정 (보안 리뷰 H6: 팀장이 발표일을 당겨 경고를 막는 것 방지) */
export const DUE_CHANGE_GRACE: Ms = 24 * HOUR;
/** 2차 검수 N6: 최근 7일 동안 있었던 발표일 중 가장 늦은 값으로 판정 (24시간 뒤에 그대로 당겨지는 것 방지) */
export const DUE_HISTORY_WINDOW: Ms = 7 * DAY;
/** 팀 문서에 남기는 발표일 변경 이력 수의 안전 상한 (3차 확인 M5: 최근 7일 것은 개수로 밀어내지 않는다) */
export const DUE_HISTORY_MAX = 200;

/**
 * 발표일을 바꿀 때 남길 이력: 최근 7일 안의 것은 전부 유지하고 그보다 오래된 것은 버린다 (3차 확인 M5 —
 * 20개 제한이면 7일 안에 20번 바꿔 원래 발표일을 밀어낼 수 있었다). 안전 상한 200을 넘으면
 * 가장 늦은 발표일 기록은 남기고 오래된 것부터 버린다(판정 결과가 바뀌지 않게).
 */
export function nextDueHistory(history: readonly DueAtChange[], prevDue: Ms | null, now: Ms): DueAtChange[] {
  const recent = [...history.filter((h) => now - h.replacedAt < DUE_HISTORY_WINDOW), { dueAt: prevDue, replacedAt: now }];
  if (recent.length <= DUE_HISTORY_MAX) return recent;
  let keep = -1;
  recent.forEach((h, i) => {
    if (h.dueAt !== null && (keep < 0 || h.dueAt > (recent[keep].dueAt as Ms))) keep = i;
  });
  const tail = recent.slice(-(DUE_HISTORY_MAX - 1));
  return keep >= 0 && keep < recent.length - (DUE_HISTORY_MAX - 1) ? [recent[keep], ...tail] : recent.slice(-DUE_HISTORY_MAX);
}

/**
 * 새 경고의 "발표 3일 전" 판정에 쓰는 발표일: 지금 값과 최근 7일 안에 바뀌기 전이던 값들 중 가장 늦은 것.
 * 지금 발표일이 없으면(null) 막지 않는다. 이력의 null(없던 때)은 건너뛴다 — 30일 → 없음 → 모레로 바꿔도 30일 기준.
 * 진행 중 사건은 발의 시점 값(teamDueAtAtProposal)을 쓰므로 이 판정과 관계없다.
 */
export function effectiveDueForProposal(
  team: Pick<Team, "dueAt"> & Partial<Pick<Team, "dueAtPrev" | "dueAtChangedAt" | "dueAtHistory">>,
  now: Ms,
): Ms | null {
  if (team.dueAt === null) return null;
  let latest = team.dueAt;
  for (const h of team.dueAtHistory ?? []) {
    if (h.dueAt !== null && now - h.replacedAt < DUE_HISTORY_WINDOW) latest = Math.max(latest, h.dueAt);
  }
  const changedAt = team.dueAtChangedAt ?? null;
  const prev = team.dueAtPrev ?? null;
  if (changedAt !== null && prev !== null && now - changedAt < DUE_HISTORY_WINDOW) latest = Math.max(latest, prev);
  return latest;
}

/** 발표일 3일 전(한국 날짜 기준)부터는 새 경고 불가. 예: 발표 12/10 → 12/7 00:00부터 막힘. 발표일이 지난 뒤도 막힘 */
export function isTooCloseToDue(dueAt: Ms | null, now: Ms): boolean {
  return dueAt !== null && daysUntil(dueAt, now) <= NO_NEW_CASE_DAYS_BEFORE_DUE;
}

/** 경고 올리기 버튼이 꺼졌을 때 옆에 보여 줄 이유 (4.4 화면 8 문구) */
export function proposalBlockMessage(code: ProposalBlock, availableAt: Ms | null): string {
  switch (code) {
    case "CASE_NO_EVIDENCE":
      return "경고를 올릴 수 있는 기록이 없어요. 수락한 일이 기한을 하루 넘기거나 회의에 연속 2회 불참한 경우에만 올릴 수 있어요.";
    case "CASE_ACTIVE_EXISTS":
      return "이미 진행 중인 경고가 있어요.";
    case "CASE_COOLDOWN":
      return availableAt === null
        ? "아직 새 경고를 올릴 수 없어요."
        : `아직 새 경고를 올릴 수 없어요. ${formatShortDateTime(availableAt)}부터 가능해요.`;
    case "CASE_TOO_LATE":
      return "발표 3일 전부터는 새 경고를 올릴 수 없어요.";
    case "CASE_CONFLICT":
      return conflictMessage(availableAt);
    case "TEAM_PENDING_DELETE":
      return "삭제 예정인 팀이에요. 삭제를 취소한 뒤 다시 시도해 주세요.";
    case "FORBIDDEN":
      return "이 작업을 할 권한이 없어요.";
    case "NOT_FOUND":
      return "찾을 수 없어요.";
  }
}

/** 이해충돌 문구 (발의 · 재청 공통) */
export function conflictMessage(until: Ms | null): string {
  const when = until === null ? "14일 동안" : `${formatShortDateTime(until)}까지`;
  return `근거가 된 일의 완료 취소(이의 올리기 · 동의 · 팀장 취소)에 참여해서 ${when} 이 경고를 올리거나 동의할 수 없어요. 다른 팀원은 할 수 있어요.`;
}

/** 사유 검사: 앞뒤 공백 제거 후 20~300자 */
export function isValidReason(reason: string): boolean {
  const n = [...reason.trim()].length;
  return n >= REASON_MIN && n <= REASON_MAX;
}

export interface NewCaseInput {
  id: string;
  /** 발의 시점의 팀원 (H5) */
  memberUids?: readonly Uid[];
  /** 발의 시점의 발표일 (H6, 기록용) */
  teamDueAt?: Ms | null;
  targetUid: Uid;
  targetNickname: string;
  proposerUid: Uid;
  reason: string;
  /** 미리보기 근거 (재청 때 다시 계산해 고정) */
  evidence: CaseEvidence[];
  now: Ms;
}

/** 발의된 사건 문서 (#20 ⑥) */
export function createCase(input: NewCaseInput): Case {
  return {
    id: input.id,
    targetUid: input.targetUid,
    targetNickname: input.targetNickname,
    proposerUid: input.proposerUid,
    seconderUid: null,
    reason: input.reason.trim(),
    evidence: input.evidence,
    status: "proposed",
    proposedAt: input.now,
    secondDueAt: secondDueAt(input.now),
    defenseStartedAt: null,
    defenseDueAt: null,
    reviewDueAt: null,
    defense: null,
    voteId: null,
    closedAt: null,
    cooldownUntil: null,
    memberSnapshot: input.memberUids ? [...input.memberUids] : undefined,
    teamDueAtAtProposal: input.teamDueAt === undefined ? undefined : input.teamDueAt,
  };
}

/**
 * 이 사건에서 재청 · 추방 투표권 · "4명 이상"을 따질 때의 팀원: 발의 시점 팀원 ∩ 지금 팀원 (보안 리뷰 H5).
 * 예전 사건(스냅샷 없음)은 지금 팀원.
 */
export function caseMembers(c: Pick<Case, "memberSnapshot">, memberUids: readonly Uid[]): Uid[] {
  if (!c.memberSnapshot) return [...memberUids];
  const snap = new Set(c.memberSnapshot);
  return memberUids.filter((u) => snap.has(u));
}

/** 추방 투표 문서 (#25). 대상자를 뺀 전원, 익명, 48시간, 조기 마감 없음, 결과는 마감 뒤 가결/부결만 */
export function makeKickVote(c: Case, memberUids: readonly Uid[], openedBy: Uid, now: Ms): Omit<Vote, "id"> {
  const eligibleUids = caseMembers(c, memberUids).filter((u) => u !== c.targetUid);
  return {
    type: "kick",
    title: `${c.targetNickname}님 추방 투표`,
    description: "",
    options: [
      { id: KICK_YES, label: "찬성", note: "", url: null, addedBy: openedBy },
      { id: KICK_NO, label: "반대", note: "", url: null, addedBy: openedBy },
    ],
    multiple: false,
    anonymous: true,
    allowAddOption: false,
    resultVisibility: "afterClose",
    quorum: eligibleUids.length,
    eligibleUids,
    votedUids: [],
    tally: {},
    closesAt: now + KICK_DURATION,
    status: "open",
    result: null,
    round: 1,
    parentVoteId: null,
    runoffVoteId: null,
    caseId: c.id,
    createdBy: openedBy,
    createdAt: now,
  };
}

/* ── 상태 기계 ─────────────────────────────────────────── */

export type CaseLogType = Extract<LogType, `case.${string}`>;

export type CaseAction =
  /** 재청. evidence = 재청 시점에 서버가 computeEvidence로 다시 계산한 근거 */
  | { type: "second"; by: Uid; evidence: CaseEvidence[] }
  | { type: "defense"; by: Uid; body: string }
  | { type: "withdraw"; by: Uid }
  /** 검토 기간에 종결 선택 → 해소됨 */
  | { type: "close"; by: Uid }
  /** 추방 투표 열기. voteId = 서버가 만들 투표 문서 ID */
  | { type: "openVote"; by: Uid; voteId: string }
  /** 시간 경과 · 근거 해소 · 투표 결과 · 대상자 탈퇴 반영 (#26 동기화) */
  | { type: "tick" };

export interface CaseContext {
  /** 서버 시각 */
  now: Ms;
  /** 지금 활동 중인 팀원 (대상자 탈퇴 판정 · 4명 이상 판정) */
  memberUids: readonly Uid[];
  /** 근거가 된 할 일들의 현재 상태 (해소 판정). 없는 카드는 미완료로 본다 */
  tasks: readonly (Pick<Task, "id" | "status" | "completedAt"> & Partial<Pick<Task, "handover" | "oversightLog">>)[];
  /** 추방 투표 결과 (voting일 때). 아직 확정 전이면 null */
  vote?: { outcome: VoteOutcome; closedAt: Ms } | null;
}

export type CaseErrorCode = "FORBIDDEN" | "CASE_WRONG_STATE" | "TEAM_TOO_SMALL" | "VALIDATION_FAILED";

export interface CaseTransitionOk {
  ok: true;
  /** 저장할 것이 있는가 */
  changed: boolean;
  case: Case;
  /** 이 전이로 남길 기록 종류 (순서대로) */
  logs: CaseLogType[];
  /** caseLock을 걸 할 일 (재청 시 근거 카드) */
  lockTaskIds: string[];
  /** caseLock을 풀 할 일 (사건 종료 시) */
  unlockTaskIds: string[];
}

export interface CaseTransitionError {
  ok: false;
  code: CaseErrorCode;
  /** 행동 전에 시간 경과로 바뀐 상태가 있으면 그 결과 (서버는 이것을 저장해도 된다) */
  synced: CaseTransitionOk | null;
}

export type CaseTransition = CaseTransitionOk | CaseTransitionError;

function closeCase(c: Case, status: CaseStatus, at: Ms, lapseReason?: Case["lapseReason"]): Case {
  // 재청 전에 끝난 사건(철회 · 소멸)은 대상자 쿨다운이 없다 — 발의자 본인 쿨다운은 checkProposal이 따로 본다 (H3)
  const coolsDown =
    (status === "rejected" || status === "resolved" || status === "withdrawn" || status === "lapsed") && c.seconderUid !== null;
  const next: Case = { ...c, status, closedAt: at, cooldownUntil: coolsDown ? cooldownUntil(at) : null };
  if (lapseReason !== undefined) next.lapseReason = lapseReason;
  return next;
}

/** 재청 기한이 지나 소멸할 때: 근거가 전부 할 일이고 그 사이 대상자가 모두 끝냈으면 "근거 해소"로 본다 (3차 확인 M1) */
function expiryLapseReason(c: Case, ctx: CaseContext): Case["lapseReason"] {
  const allTasks = c.evidence.length > 0 && c.evidence.every((e) => e.kind === "task_overdue");
  return allTasks && resolvedAt(c, ctx) !== null ? "evidence_gone" : "expired";
}

/** 근거 할 일이 있고 그것이 전부 완료됐으면 마지막 완료 시각, 아니면 null */
function resolvedAt(c: Case, ctx: CaseContext): Ms | null {
  const ids = evidenceTaskIds(c);
  if (ids.length === 0) return null;
  let last = 0;
  for (const id of ids) {
    const t = ctx.tasks.find((x) => x.id === id);
    if (!t || t.status !== "done") return null;
    if (t.handover && t.handover.uid === c.targetUid) return null; // 팀장이 대신 끝낸 일은 대상자가 해소한 것이 아니다
    last = Math.max(last, t.completedAt ?? ctx.now);
  }
  return Math.min(last, ctx.now);
}

/** 시간 · 기록에 따른 자동 전이 한 단계. 바뀔 것이 없으면 null */
function autoStep(c: Case, ctx: CaseContext): { next: Case; log: CaseLogType | null } | null {
  if (!isCaseActive(c.status)) return null;
  const { now } = ctx;
  if (!ctx.memberUids.includes(c.targetUid)) {
    return { next: closeCase(c, "target_left", now), log: "case.target_left" };
  }
  switch (c.status) {
    case "proposed":
      if (now >= c.secondDueAt) return { next: closeCase(c, "lapsed", c.secondDueAt, expiryLapseReason(c, ctx)), log: "case.lapsed" };
      return null;
    case "defense":
    case "review": {
      const done = resolvedAt(c, ctx);
      if (done !== null) return { next: closeCase(c, "resolved", done), log: "case.resolved" };
      if (c.status === "defense" && c.defenseDueAt !== null && now > c.defenseDueAt) {
        return { next: { ...c, status: "review" }, log: null };
      }
      if (c.status === "review" && c.reviewDueAt !== null && now > c.reviewDueAt) {
        return { next: closeCase(c, "lapsed", c.reviewDueAt), log: "case.lapsed" };
      }
      return null;
    }
    case "voting": {
      const v = ctx.vote;
      if (!v) return null;
      if (v.outcome === "passed") return { next: closeCase(c, "passed", v.closedAt), log: "case.passed" };
      if (v.outcome === "rejected") return { next: closeCase(c, "rejected", v.closedAt), log: "case.rejected" };
      // 투표권자가 3명 미만이 돼 무효 → 사건은 소멸 (9.1절 #7)
      return { next: closeCase(c, "lapsed", v.closedAt), log: "case.lapsed" };
    }
    default:
      return null;
  }
}

function okResult(before: Case, after: Case, logs: CaseLogType[], lockTaskIds: string[] = []): CaseTransitionOk {
  const ended = isCaseActive(before.status) && !isCaseActive(after.status);
  return {
    ok: true,
    changed: logs.length > 0 || before.status !== after.status || after !== before,
    case: after,
    logs,
    lockTaskIds,
    unlockTaskIds: ended ? evidenceTaskIds(after) : [],
  };
}

/** 시간 경과 전이를 더 바뀌지 않을 때까지 적용 */
function sync(c: Case, ctx: CaseContext): { case: Case; logs: CaseLogType[] } {
  let cur = c;
  const logs: CaseLogType[] = [];
  for (let i = 0; i < 6; i += 1) {
    const step = autoStep(cur, ctx);
    if (!step) break;
    cur = step.next;
    if (step.log) logs.push(step.log);
  }
  return { case: cur, logs };
}

/**
 * 사건 상태 기계 (3.4절 그림 · 규칙표, #21~#26).
 *
 * 모든 행동은 먼저 시간 경과(tick)를 반영한 뒤 처리한다. 그래서 기한이 지난 사건에
 * 늦게 온 행동은 CASE_WRONG_STATE가 되고, 그때까지의 자동 전이는 `synced`로 돌려준다.
 *
 * 기한 경계:
 *  - 재청: now < secondDueAt 이어야 함 (secondDueAt 시각부터 소멸)
 *  - 소명: now ≤ defenseDueAt 동안 소명 기간 (23:59:59.999 다음 순간부터 검토)
 *  - 검토: now ≤ reviewDueAt 동안 검토 기간, 그 뒤 소멸
 * 종료 시각(closedAt)은 실제로 일이 일어난 시각(기한 · 완료 · 투표 마감)으로 기록한다.
 */
export function caseTransition(c: Case, action: CaseAction, ctx: CaseContext): CaseTransition {
  const synced = sync(c, ctx);
  const base = synced.case;
  const syncedOk = synced.logs.length > 0 || base !== c ? okResult(c, base, synced.logs) : null;
  const fail = (code: CaseErrorCode): CaseTransitionError => ({ ok: false, code, synced: syncedOk });
  const done = (next: Case, logs: CaseLogType[], lock: string[] = []): CaseTransitionOk =>
    okResult(c, next, [...synced.logs, ...logs], lock);
  const { now } = ctx;
  // 재청 자격 · 4명 판정은 발의 시점 팀원 ∩ 지금 팀원 (H5)
  const eligibleMembers = caseMembers(base, ctx.memberUids);
  const isMember = (u: Uid) => eligibleMembers.includes(u);

  switch (action.type) {
    case "tick":
      return syncedOk ?? okResult(c, c, []);

    case "second": {
      if (action.by === base.proposerUid || action.by === base.targetUid || !isMember(action.by)) {
        return fail("FORBIDDEN");
      }
      if (base.status !== "proposed" || now >= base.secondDueAt) return fail("CASE_WRONG_STATE");
      if (action.evidence.length === 0) {
        // 그 사이 근거가 사라짐 → 소멸 (#21 ②)
        return done(closeCase(base, "lapsed", now, "evidence_gone"), ["case.lapsed"]);
      }
      const defenseDue = defenseDueAt(now);
      const next: Case = {
        ...base,
        status: "defense",
        seconderUid: action.by,
        evidence: action.evidence,
        defenseStartedAt: now,
        defenseDueAt: defenseDue,
        reviewDueAt: reviewDueAt(defenseDue),
      };
      return done(next, ["case.second"], evidenceTaskIds(next));
    }

    case "defense": {
      if (action.by !== base.targetUid) return fail("FORBIDDEN");
      if (base.status !== "defense") return fail("CASE_WRONG_STATE");
      const body = action.body.trim();
      const n = [...body].length;
      if (n < 1 || n > DEFENSE_MAX) return fail("VALIDATION_FAILED");
      return done({ ...base, defense: { body, updatedAt: now } }, ["case.defense"]);
    }

    case "withdraw": {
      if (action.by !== base.proposerUid) return fail("FORBIDDEN");
      if (base.status !== "proposed" && base.status !== "defense" && base.status !== "review") {
        return fail("CASE_WRONG_STATE");
      }
      return done(closeCase(base, "withdrawn", now), ["case.withdraw"]);
    }

    case "close": {
      if (action.by !== base.proposerUid && action.by !== base.seconderUid) return fail("FORBIDDEN");
      if (base.status !== "review") return fail("CASE_WRONG_STATE");
      return done(closeCase(base, "resolved", now), ["case.resolved"]);
    }

    case "openVote": {
      if (action.by !== base.proposerUid && action.by !== base.seconderUid) return fail("FORBIDDEN");
      if (base.status !== "review") return fail("CASE_WRONG_STATE");
      if (eligibleMembers.length < KICK_MIN_TEAM_SIZE) return fail("TEAM_TOO_SMALL");
      return done({ ...base, status: "voting", voteId: action.voteId }, ["case.vote_open"]);
    }
  }
}

/* ── 화면용 ────────────────────────────────────────────── */

const STATUS_LABEL: Record<CaseStatus, string> = {
  proposed: "재청 대기",
  defense: "소명 기간",
  review: "검토 기간",
  voting: "추방 투표 중",
  passed: "가결",
  rejected: "부결",
  resolved: "해소됨",
  withdrawn: "철회됨",
  lapsed: "소멸",
  target_left: "대상자 탈퇴로 종료",
};

export function caseStatusLabel(status: CaseStatus): string {
  return STATUS_LABEL[status];
}

/** 이 단계의 기한 (배지 "소명 기간 · 2일 9시간 남음"용). 기한이 없는 단계면 null */
export function currentDeadline(c: Pick<Case, "status" | "secondDueAt" | "defenseDueAt" | "reviewDueAt">): Ms | null {
  switch (c.status) {
    case "proposed":
      return c.secondDueAt;
    case "defense":
      return c.defenseDueAt;
    case "review":
      return c.reviewDueAt;
    default:
      return null;
  }
}

/** 가로 6단계 표시(① 발의 ② 재청 ③ 소명 ④ 검토 ⑤ 투표 ⑥ 결과)에서 지금 단계 번호 */
export function caseStep(status: CaseStatus): 1 | 2 | 3 | 4 | 5 | 6 {
  switch (status) {
    case "proposed":
      return 2;
    case "defense":
      return 3;
    case "review":
      return 4;
    case "voting":
      return 5;
    default:
      return 6;
  }
}

export interface CaseViewerActions {
  canSecond: boolean;
  canWithdraw: boolean;
  canWriteDefense: boolean;
  canClose: boolean;
  canOpenVote: boolean;
  /** 투표 열기 버튼이 꺼져 있을 때 "11/29 00:00부터 가능" */
  openVoteAvailableAt: Ms | null;
  /** 발의자 · 재청자인가 (아니면 "발의자와 재청자만 다음 단계를 진행할 수 있어요") */
  isDriver: boolean;
  /** 재청 버튼을 끈 이유 — 근거 카드의 완료 취소에 참여한 사람 (3차 확인 H1 · H2) */
  secondBlockedReason: string | null;
}

/** 보는 사람에 따라 켤 버튼 (화면 8 오른쪽 카드 ②). 서버 판정과 같은 규칙 */
export function caseViewerActions(c: Case, viewerUid: Uid, ctx: CaseContext): CaseViewerActions {
  const s = sync(c, ctx).case;
  const isDriver = viewerUid === s.proposerUid || (s.seconderUid !== null && viewerUid === s.seconderUid);
  const members = caseMembers(s, ctx.memberUids);
  const member = members.includes(viewerUid);
  const available = voteAvailableAt(s);
  const couldSecond = s.status === "proposed" && member && viewerUid !== s.proposerUid && viewerUid !== s.targetUid && ctx.now < s.secondDueAt;
  const conflict = couldSecond ? evidenceConflictUntil(viewerUid, s.evidence, ctx.tasks, ctx.now) : null;
  return {
    canSecond: couldSecond && conflict === null,
    secondBlockedReason: conflict === null ? null : conflictMessage(conflict),
    canWithdraw: viewerUid === s.proposerUid && (s.status === "proposed" || s.status === "defense" || s.status === "review"),
    canWriteDefense: viewerUid === s.targetUid && s.status === "defense",
    canClose: isDriver && s.status === "review",
    canOpenVote: isDriver && s.status === "review" && members.length >= KICK_MIN_TEAM_SIZE,
    openVoteAvailableAt: isDriver && s.status === "defense" ? available : null,
    isDriver,
  };
}
