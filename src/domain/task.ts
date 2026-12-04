// src/domain/task.ts
// 역할분담(칸반) 순수 로직 (3.2 C · 4.4 화면 3). React · Firebase import 금지.
import { z } from "zod";
import { isOverdue, overdueDays, dDayLabel, daysUntil, formatMonthDay } from "./date";
import { httpsUrl, trimmed } from "./schemas";
import type { Acceptance, LinkAttachment, LinkKind, Log, Ms, Task, TaskStatus, Uid } from "./types";

/* ── 상수 ─────────────────────────────────────────────── */

export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "doing", "done"];
export const STATUS_LABEL: Record<TaskStatus, string> = { todo: "할 일", doing: "진행 중", done: "완료" };
/** 메뉴 문구 "진행 중으로" */
export const STATUS_MOVE_LABEL: Record<TaskStatus, string> = { todo: "할 일로", doing: "진행 중으로", done: "완료로" };

export const TASK_LIMIT = 200; // 한 팀 할 일 최대 (C1)
export const LINK_LIMIT = 10; // 카드당 링크 (C6)
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 1000;
export const COMMENT_MAX = 1000;
export const LINK_TITLE_MAX = 60;
/** 완료 열에서 처음에 보여 줄 카드 수 ("외 3개 더 보기") */
export const DONE_PREVIEW = 3;
/** 배정 미응답으로 보는 시간 (C3) */
export const ASSIGN_RESPONSE_MS = 72 * 60 * 60 * 1000;

export const DECLINE_REASONS = [
  "일정이 맞지 않아요",
  "다른 일을 맡고 있어요",
  "내용을 잘 모르겠어요",
  "기타",
] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

/* ── 입력 검증 (zod) ──────────────────────────────────── */

export const taskTitleField = trimmed(1, TITLE_MAX, "제목");
export const taskDescriptionField = z.string().trim().max(DESCRIPTION_MAX, `설명은 ${DESCRIPTION_MAX}자까지예요.`);
export const commentBodyField = trimmed(1, COMMENT_MAX, "의견");

/** 링크 첨부 입력 (C6): https만, 2000자, 제목 1~60자 */
export const linkInputSchema = z.object({
  url: z.string().trim().min(1, "주소를 입력해 주세요.").pipe(httpsUrl),
  title: trimmed(1, LINK_TITLE_MAX, "제목"),
});
export type LinkInput = z.infer<typeof linkInputSchema>;

/** 링크 추가 검사: 형식 + 10개 제한 + 같은 주소 중복. 통과하면 정리된 값, 아니면 칸별 오류 */
export function validateLink(
  input: { url: string; title: string },
  existing: readonly Pick<LinkAttachment, "url">[],
): { ok: true; value: LinkInput } | { ok: false; errors: { url?: string; title?: string; form?: string } } {
  if (existing.length >= LINK_LIMIT) return { ok: false, errors: { form: `링크는 카드당 ${LINK_LIMIT}개까지예요.` } };
  const parsed = linkInputSchema.safeParse(input);
  if (!parsed.success) {
    const errors: { url?: string; title?: string } = {};
    for (const issue of parsed.error.issues) {
      const key = issue.path[0];
      if (key === "url" && !errors.url) errors.url = issue.message;
      if (key === "title" && !errors.title) errors.title = issue.message;
    }
    return { ok: false, errors };
  }
  const norm = normalizeUrl(parsed.data.url);
  if (existing.some((l) => normalizeUrl(l.url) === norm)) {
    return { ok: false, errors: { url: "이미 올린 주소예요." } };
  }
  return { ok: true, value: parsed.data };
}

function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    return `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/$/, "")}${u.search}${u.hash}`;
  } catch {
    return url;
  }
}

/** 주소의 도메인 (화면에 항상 함께 보여 준다). 예: "docs.google.com" */
export function linkHost(url: string): string {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** 도메인으로 종류 판단 (C6) */
export function linkKindFromUrl(url: string): LinkKind {
  let host = "";
  let path = "";
  try {
    const u = new URL(url);
    host = u.host.toLowerCase().replace(/^www\./, "");
    path = u.pathname;
  } catch {
    return "other";
  }
  if (host === "drive.google.com") return "gdrive";
  if (host === "docs.google.com") {
    if (path.startsWith("/presentation")) return "gslides";
    if (path.startsWith("/spreadsheets")) return "gsheets";
    return "gdocs";
  }
  if (host === "figma.com" || host.endsWith(".figma.com")) return "figma";
  if (host === "github.com" || host.endsWith(".github.com") || host.endsWith(".github.io")) return "github";
  if (host === "notion.so" || host.endsWith(".notion.so") || host.endsWith(".notion.site")) return "notion";
  if (host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtu.be") return "youtube";
  return "other";
}

export const LINK_KIND_LABEL: Record<LinkKind, string> = {
  gdrive: "구글 드라이브",
  gdocs: "구글 문서",
  gslides: "구글 슬라이드",
  gsheets: "구글 시트",
  figma: "피그마",
  github: "깃허브",
  notion: "노션",
  youtube: "유튜브",
  other: "링크",
};

/* ── 정렬 · 열 ────────────────────────────────────────── */

const ORDER_STEP = 1024;

export function sortByOrder<T extends Pick<Task, "order" | "createdAt">>(tasks: readonly T[]): T[] {
  return [...tasks].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

/** 보관 안 된 카드를 열별로 (각 열은 order 순) */
export function groupByStatus<T extends Pick<Task, "status" | "order" | "createdAt" | "archived">>(
  tasks: readonly T[],
): Record<TaskStatus, T[]> {
  const out: Record<TaskStatus, T[]> = { todo: [], doing: [], done: [] };
  for (const t of tasks) if (!t.archived) out[t.status].push(t);
  for (const s of TASK_STATUSES) out[s] = sortByOrder(out[s]);
  return out;
}

/**
 * 열 안 index 자리에 넣을 때의 order (앞뒤 카드 값의 중간값). column은 옮기는 카드를 뺀 목록.
 * index = 0이면 맨 앞, column.length면 맨 뒤.
 */
export function orderAt(column: readonly Pick<Task, "order">[], index: number): number {
  const i = Math.max(0, Math.min(index, column.length));
  const prev = i > 0 ? column[i - 1].order : null;
  const next = i < column.length ? column[i].order : null;
  if (prev === null && next === null) return ORDER_STEP;
  if (prev === null) return (next as number) - ORDER_STEP;
  if (next === null) return prev + ORDER_STEP;
  return (prev + next) / 2;
}

/** 맨 앞 자리 (메뉴로 옮길 때 · 새 카드) */
export function orderAtTop(column: readonly Pick<Task, "order">[]): number {
  return orderAt(sortByOrder(column.map((c, i) => ({ order: c.order, createdAt: i }))), 0);
}

/* ── 검색 · 필터 (C8) ─────────────────────────────────── */

/** assignee: "" = 전체, "me" = 나, "none" = 담당 없음, 그 밖 = uid */
export interface TaskFilter {
  q: string;
  assignee: string;
}

export function matchesFilter(task: Pick<Task, "title" | "assigneeUid">, filter: TaskFilter, myUid: Uid | null): boolean {
  const q = filter.q.trim().toLowerCase();
  if (q && !task.title.toLowerCase().includes(q)) return false;
  const a = filter.assignee;
  if (!a) return true;
  if (a === "none") return task.assigneeUid === null;
  if (a === "me") return myUid !== null && task.assigneeUid === myUid;
  return task.assigneeUid === a;
}

export function isFilterActive(filter: TaskFilter): boolean {
  return filter.q.trim() !== "" || filter.assignee !== "";
}

/** 주소 쿼리 문자열 (?q=대본&assignee=me) — 빈 값은 뺀다 */
export function filterToSearch(filter: TaskFilter): string {
  const p = new URLSearchParams();
  if (filter.q.trim()) p.set("q", filter.q.trim());
  if (filter.assignee) p.set("assignee", filter.assignee);
  const s = p.toString();
  return s ? `?${s}` : "";
}

/* ── 배지 · 표시 ──────────────────────────────────────── */

export type DueTone = "neutral" | "soon" | "overdue" | "done";

/** 카드 마감 배지: D-9(회색) / D-1 · D-DAY(주황 테두리) / 기한 지남(주황 채움) / 완료면 null */
export function dueBadge(task: Pick<Task, "dueAt" | "status">, now: Ms): { tone: DueTone; label: string } | null {
  if (task.status === "done" || task.dueAt === null) return null;
  if (isOverdue(task.dueAt, now)) return { tone: "overdue", label: `기한 ${overdueDays(task.dueAt, now)}일 지남` };
  const d = daysUntil(task.dueAt, now);
  return { tone: d <= 1 ? "soon" : "neutral", label: dDayLabel(task.dueAt, now) };
}

export function isTaskOverdue(task: Pick<Task, "dueAt" | "status">, now: Ms): boolean {
  return task.status !== "done" && isOverdue(task.dueAt, now);
}

/** 배정 미응답 (수락 대기 72시간 넘음, C3) */
export function isAssignmentStale(task: Pick<Task, "acceptance" | "assignedAt">, now: Ms): boolean {
  return task.acceptance === "pending" && task.assignedAt !== null && now - task.assignedAt > ASSIGN_RESPONSE_MS;
}

/** 담당 상태 문구: "수락함 · 11/20" / "수락 대기" / "직접 맡음" / "" */
export function acceptanceText(task: Pick<Task, "acceptance" | "acceptedAt" | "assignedAt">): string {
  switch (task.acceptance) {
    case "accepted":
      return task.acceptedAt ? `수락함 · ${formatMonthDay(task.acceptedAt)}` : "수락함";
    case "pending":
      return "수락 대기";
    case "self":
      return "직접 맡음";
    default:
      return "";
  }
}

/* ── 내 할 일 (대시보드 B3) ───────────────────────────── */

/**
 * 내가 맡은 일: 수락 대기 먼저, 그다음 미완료를 마감 가까운 순(마감 없음은 뒤), 완료는 맨 뒤(최근 완료 먼저).
 */
export function myTasks<T extends Pick<Task, "assigneeUid" | "acceptance" | "status" | "dueAt" | "archived" | "completedAt" | "order">>(
  tasks: readonly T[],
  uid: Uid,
): T[] {
  const mine = tasks.filter((t) => !t.archived && t.assigneeUid === uid);
  const rank = (t: T) => (t.acceptance === "pending" ? 0 : t.status !== "done" ? 1 : 2);
  return mine.sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r !== 0) return r;
    if (a.status === "done" && b.status === "done") return (b.completedAt ?? 0) - (a.completedAt ?? 0);
    const ad = a.dueAt ?? Number.POSITIVE_INFINITY;
    const bd = b.dueAt ?? Number.POSITIVE_INFINITY;
    return ad - bd || a.order - b.order;
  });
}

/* ── 권한 (화면 판단용 — 실제 강제는 보안 규칙) ────────── */

/** 마감을 이 값으로 바꿀 수 있는가 (C4: 남의 카드 마감은 늦추기만) */
export function dueChangeError(
  task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt">,
  nextDue: Ms | null,
  myUid: Uid,
): string | null {
  if (nextDue === task.dueAt) return null;
  const someoneElse = task.assigneeUid !== null && task.assigneeUid !== myUid;
  if (!someoneElse) return null;
  if (nextDue === null) return null; // 마감 없애기는 늦추기와 같다
  if (task.dueAt === null) return "담당자가 있는 카드의 마감은 담당자만 새로 정할 수 있어요.";
  if (nextDue < task.dueAt) return "남의 카드 마감은 늦추기만 할 수 있어요. 앞당기려면 담당자에게 부탁해 주세요.";
  return null;
}

export function canArchive(task: Pick<Task, "createdBy" | "assigneeUid" | "caseLock">, myUid: Uid): boolean {
  return task.caseLock === null && (task.createdBy === myUid || task.assigneeUid === myUid);
}

export function archiveBlockReason(task: Pick<Task, "createdBy" | "assigneeUid" | "caseLock">, myUid: Uid): string | null {
  if (task.caseLock !== null) return "경고 근거로 잡힌 카드는 사건이 끝날 때까지 보관할 수 없어요.";
  if (task.createdBy !== myUid && task.assigneeUid !== myUid) return "만든 사람이나 담당자만 보관할 수 있어요.";
  return null;
}

/** 완료로 옮길 수 없는 이유 (사건 근거 카드는 결과물 링크 1개 이상) */
export function completeBlockReason(task: Pick<Task, "caseLock" | "links">): string | null {
  if (task.caseLock !== null && task.links.length === 0) return "경고 근거 카드는 결과물 링크를 하나 이상 올려야 완료할 수 있어요.";
  return null;
}

/* ── 서버 권한 판정 (보안 리뷰 C2 · H2 — 서버가 강제, 화면은 같은 문구를 보여 준다) ── */

/** 담당이 확정된 카드인가 (본인이 맡음 · 수락함) */
export function hasCommittedAssignee(task: Pick<Task, "assigneeUid" | "acceptance">): boolean {
  return task.assigneeUid !== null && (task.acceptance === "self" || task.acceptance === "accepted");
}

/** 담당자가 맡은 일이 이미 마감을 지났고 아직 끝나지 않았는가 */
export function isCommittedPastDue(task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt" | "status">, now: Ms): boolean {
  return hasCommittedAssignee(task) && task.status !== "done" && task.dueAt !== null && now > task.dueAt;
}

/** 완료를 취소할 수 있는 사람: 완료 처리 시점의 담당(completedBy). 담당 없이 완료된 카드면 null(누구나) */
export function reopenOwner(task: Pick<Task, "status" | "assigneeUid" | "acceptance"> & Partial<Pick<Task, "completedBy">>): Uid | null {
  if (task.status !== "done") return null;
  if (task.completedBy !== undefined) return task.completedBy;
  return hasCommittedAssignee(task) ? task.assigneeUid : null;
}

export const PERMISSION_TEXT = {
  moveCommitted: "담당자가 정해진 할 일은 담당자만 옮길 수 있어요.",
  reopenOwner: "완료를 취소하는 것은 완료한 담당자만 할 수 있어요.",
  reopenReason: "완료에서 되돌리는 이유를 적어 주세요.",
  completeNeedsLink: "경고 근거 카드는 결과물 링크를 하나 이상 올려야 완료할 수 있어요.",
  archived: "보관된 할 일은 먼저 보드로 꺼내 주세요.",
  assignDone: "완료된 할 일은 담당을 바꿀 수 없어요.",
  assignLocked: "경고 근거로 잡힌 카드는 사건이 끝날 때까지 담당을 바꿀 수 없어요.",
  assignCommitted: "담당자가 정해진 할 일은 담당자만 바꿀 수 있어요.",
  assignPastDue: "기한이 지난 내 일은 담당을 내려놓을 수 없어요. 먼저 끝내거나 팀원과 이야기해 주세요.",
  dueLocked: "경고 근거로 잡힌 카드의 마감은 사건이 끝날 때까지 바꿀 수 없어요.",
  duePastOwn: "이미 지난 마감은 미룰 수 없어요. 팀원에게 사정을 알려 주세요.",
  archivePastDue: "기한이 지난 담당 할 일은 보관할 수 없어요. 먼저 끝내 주세요.",
  linkOwner: "내가 올린 링크만 지울 수 있어요.",
  linkLastLocked: "경고 근거 카드의 마지막 결과물 링크는 지울 수 없어요.",
} as const;

/**
 * 상태를 바꿀 수 없는 이유 (없으면 null). 서버(server/tasks.ts)와 화면이 같은 판정을 쓴다.
 *  - 담당이 확정된 카드(self · accepted)는 담당자 본인만 옮긴다
 *  - 완료 취소는 완료한 담당자(completedBy)만, 사유 필수. 사건 근거 카드도 같다(담당 = 대상자)
 *  - 사건 근거 카드를 완료하려면 결과물 링크 1개 이상
 */
export function moveError(
  task: Pick<Task, "status" | "assigneeUid" | "acceptance" | "caseLock" | "links" | "archived"> & Partial<Pick<Task, "completedBy">>,
  uid: Uid,
  to: TaskStatus,
  reason: string | undefined,
): string | null {
  if (task.archived) return PERMISSION_TEXT.archived;
  if (to === task.status) return null;
  if (task.status === "done") {
    const owner = reopenOwner(task);
    if (owner !== null && owner !== uid) return PERMISSION_TEXT.reopenOwner;
    if (!reason || !reason.trim()) return PERMISSION_TEXT.reopenReason;
    return null;
  }
  if (hasCommittedAssignee(task) && task.assigneeUid !== uid) return PERMISSION_TEXT.moveCommitted;
  if (to === "done" && task.caseLock !== null && task.links.length === 0) return PERMISSION_TEXT.completeNeedsLink;
  return null;
}

/** 담당을 바꿀 수 없는 이유 (없으면 null). evidenceLocked = 진행 중 사건의 근거 카드(재청 전 포함) */
export function assignError(
  task: Pick<Task, "status" | "assigneeUid" | "acceptance" | "caseLock" | "dueAt" | "archived">,
  uid: Uid,
  next: Uid | null,
  now: Ms,
  evidenceLocked = false,
): string | null {
  if (next === task.assigneeUid) return null;
  if (task.archived) return PERMISSION_TEXT.archived;
  if (task.status === "done") return PERMISSION_TEXT.assignDone;
  if (task.caseLock !== null || evidenceLocked) return PERMISSION_TEXT.assignLocked;
  if (hasCommittedAssignee(task) && task.assigneeUid !== uid) return PERMISSION_TEXT.assignCommitted;
  if (isCommittedPastDue(task, now)) return PERMISSION_TEXT.assignPastDue;
  return null;
}

/**
 * 마감을 이 값으로 바꿀 수 없는 이유 (C4 + 보안 리뷰 H2).
 *  - 사건 근거 카드(재청 전 포함)는 누구도 못 바꾼다
 *  - 담당자 본인: 이미 지난 자기 마감(미완료)은 미룰 수 없다
 *  - 남: 확정된 담당이 있는 카드는 늦추기(또는 없애기)만
 */
export function dueError(
  task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt" | "status" | "caseLock">,
  uid: Uid,
  nextDue: Ms | null,
  now: Ms,
  evidenceLocked = false,
): string | null {
  if (nextDue === task.dueAt) return null;
  if (task.caseLock !== null || evidenceLocked) return PERMISSION_TEXT.dueLocked;
  if (task.assigneeUid === uid && isCommittedPastDue(task, now)) return PERMISSION_TEXT.duePastOwn;
  if (!hasCommittedAssignee(task) || task.assigneeUid === uid) return null;
  return dueChangeError(task, nextDue, uid);
}

/** 보관할 수 없는 이유 (C9 + 보안 리뷰 H2: 기한 지난 담당 일은 보관으로 숨기지 못한다) */
export function archiveError(
  task: Pick<Task, "createdBy" | "assigneeUid" | "acceptance" | "caseLock" | "dueAt" | "status">,
  uid: Uid,
  now: Ms,
  evidenceLocked = false,
): string | null {
  if (evidenceLocked) return archiveBlockReason({ ...task, caseLock: task.caseLock ?? "case" }, uid);
  const base = archiveBlockReason(task, uid);
  if (base) return base;
  if (isCommittedPastDue(task, now)) return PERMISSION_TEXT.archivePastDue;
  return null;
}

/** 새로 배정할 때의 수락 상태: 없음 → none, 나 → self, 남 → pending */
export function acceptanceFor(assigneeUid: Uid | null, myUid: Uid): Acceptance {
  if (assigneeUid === null) return "none";
  return assigneeUid === myUid ? "self" : "pending";
}

/* ── 기록 문구 (상세 패널 "기록" · 대시보드 최근 활동에서 재사용) ── */

type NameOf = (uid: string | null | undefined) => string;

const statusName = (v: unknown) => (typeof v === "string" && v in STATUS_LABEL ? STATUS_LABEL[v as TaskStatus] : "");

/**
 * 할 일 기록 한 줄: "민지님이 만들고 하은님에게 배정했어요"
 * data 형식(taskService가 쓰는 값):
 *  task.create {status, assigneeUid} · task.status {from, to} · task.assign {from, to}
 *  task.accept {} · task.decline {reason} · task.due {from, to}(ms | null) · task.edit {fields}
 *  task.link_add {title, count} · task.link_remove {title} · task.archive · task.restore
 *  comment.add {commentId} · comment.delete {commentId}
 */
export function describeTaskLog(log: Pick<Log, "type" | "actorUid" | "data" | "targetLabel">, nameOf: NameOf, withTarget = false): string {
  const who = log.actorUid === "system" ? "자동 처리로" : `${nameOf(log.actorUid)}님이`;
  const d = log.data;
  const t = withTarget ? `"${log.targetLabel}"` : "";
  const on = withTarget ? `${t}에 ` : "";
  const obj = withTarget ? `${t}을(를) ` : "";
  switch (log.type) {
    case "task.create": {
      const a = typeof d.assigneeUid === "string" ? d.assigneeUid : null;
      if (a && a !== log.actorUid) return `${who} ${obj}만들고 ${nameOf(a)}님에게 배정했어요`;
      if (a) return `${who} ${obj}만들고 직접 맡았어요`;
      return `${who} ${obj}만들었어요`;
    }
    case "task.status":
      if (d.to === "done") return `${who} ${obj}완료했어요`;
      if (d.from === "done") {
        const why = typeof d.reason === "string" && d.reason ? ` (${d.reason})` : "";
        return `${who} ${obj}완료에서 ${statusName(d.to)}(으)로 되돌렸어요${why}`;
      }
      return `${who} ${obj}${statusName(d.to)}(으)로 옮겼어요`;
    case "task.assign": {
      const to = typeof d.to === "string" ? d.to : null;
      if (!to) return `${who} ${on}담당을 비웠어요`;
      if (to === log.actorUid) return `${who} ${obj}직접 맡았어요`;
      return `${who} ${obj}${nameOf(to)}님에게 배정했어요`;
    }
    case "task.accept":
      return `${who} ${obj}수락했어요`;
    case "task.decline":
      return `${who} ${obj}거절했어요${typeof d.reason === "string" && d.reason ? ` (${d.reason})` : ""}`;
    case "task.due": {
      const from = typeof d.from === "number" ? formatMonthDay(d.from) : "없음";
      const to = typeof d.to === "number" ? formatMonthDay(d.to) : "없음";
      return `${who} ${on}마감을 ${from}에서 ${to}(으)로 바꿨어요`;
    }
    case "task.edit":
      return `${who} ${obj}수정했어요`;
    case "task.link_add": {
      const count = typeof d.count === "number" ? d.count : 1;
      return count > 1 ? `${who} ${on}링크 ${count}개를 올렸어요` : `${who} ${on}링크를 올렸어요`;
    }
    case "task.link_remove":
      return `${who} ${on}링크를 지웠어요`;
    case "task.archive":
      return `${who} ${obj}보관했어요`;
    case "task.restore":
      return `${who} ${obj}보관함에서 꺼냈어요`;
    case "comment.add":
      return `${who} ${on}의견을 남겼어요`;
    case "comment.delete":
      return `${who} ${on}의견을 지웠어요`;
    default:
      return `${who} ${obj}바꿨어요`;
  }
}

/* ── 할 일 만들기 양식 (useReducer) ───────────────────── */

export interface TaskFormFields {
  title: string;
  description: string;
  /** "" = 담당 없음 */
  assigneeUid: string;
  /** "YYYY-MM-DD" 또는 "" */
  dueDate: string;
}

export interface TaskFormState extends TaskFormFields {
  errors: { title?: string; description?: string };
  /** "이미 지난 날짜예요. 그래도 저장할까요?" 확인 창을 띄운 상태 (C1) */
  askPastDue: boolean;
  /** 과거 마감을 확인했음 (마감을 바꾸면 다시 물어봄) */
  pastDueConfirmed: boolean;
  /** 제출을 한 번 시도했는가 (그 뒤부터 입력마다 다시 검사) */
  touched: boolean;
}

export type TaskFormAction =
  | { type: "SET_FIELD"; field: keyof TaskFormFields; value: string }
  | { type: "VALIDATE"; todayKey: string }
  | { type: "CONFIRM_PAST_DUE" }
  | { type: "CANCEL_PAST_DUE" }
  | { type: "RESET"; initial?: Partial<TaskFormFields> };

export function initialTaskForm(initial: Partial<TaskFormFields> = {}): TaskFormState {
  return {
    title: initial.title ?? "",
    description: initial.description ?? "",
    assigneeUid: initial.assigneeUid ?? "",
    dueDate: initial.dueDate ?? "",
    errors: {},
    askPastDue: false,
    pastDueConfirmed: false,
    touched: false,
  };
}

function fieldErrors(s: Pick<TaskFormFields, "title" | "description">): TaskFormState["errors"] {
  const errors: TaskFormState["errors"] = {};
  const t = taskTitleField.safeParse(s.title);
  if (!t.success) errors.title = t.error.issues[0]?.message;
  const d = taskDescriptionField.safeParse(s.description);
  if (!d.success) errors.description = d.error.issues[0]?.message;
  return errors;
}

/** 제출 판단: 입력 오류 / 과거 마감 확인 필요 / 저장해도 됨 */
export function taskFormVerdict(state: TaskFormState, todayKey: string): "invalid" | "confirm" | "ok" {
  if (Object.keys(fieldErrors(state)).length > 0) return "invalid";
  if (state.dueDate !== "" && state.dueDate < todayKey && !state.pastDueConfirmed) return "confirm";
  return "ok";
}

export function taskFormReducer(state: TaskFormState, action: TaskFormAction): TaskFormState {
  switch (action.type) {
    case "SET_FIELD": {
      const next: TaskFormState = { ...state, [action.field]: action.value };
      if (action.field === "dueDate") next.pastDueConfirmed = false;
      return state.touched ? { ...next, errors: fieldErrors(next) } : next;
    }
    case "VALIDATE": {
      const verdict = taskFormVerdict(state, action.todayKey);
      return { ...state, touched: true, errors: fieldErrors(state), askPastDue: verdict === "confirm" };
    }
    case "CONFIRM_PAST_DUE":
      return { ...state, askPastDue: false, pastDueConfirmed: true };
    case "CANCEL_PAST_DUE":
      return { ...state, askPastDue: false };
    case "RESET":
      return initialTaskForm(action.initial);
  }
}
