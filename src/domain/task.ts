// src/domain/task.ts
// 역할분담(칸반) 순수 로직 (3.2 C · 4.4 화면 3). React · Firebase import 금지.
import { z } from "zod";
import { quoted, withJosa } from "./josa";
import { DAY, HOUR, isOverdue, overdueDays, dDayLabel, daysUntil, formatMonthDay, formatShortDateTime } from "./date";
import { httpsUrl, trimmed } from "./schemas";
import type {
  Acceptance,
  LinkAttachment,
  LinkKind,
  Log,
  Ms,
  ReleasedAssignment,
  Task,
  TaskExternalReopen,
  TaskOversightEntry,
  TaskStatus,
  Uid,
} from "./types";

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
export const taskDescriptionField = z.string().trim().max(DESCRIPTION_MAX, `설명은 ${DESCRIPTION_MAX}자까지 쓸 수 있어요.`);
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
  moveCommitted: "담당자가 정해진 할 일은 담당자만 옮길 수 있어요. 담당자와 연락이 안 되면 팀장이 사유를 적고 대신 처리할 수 있어요.",
  reopenOwner: "완료를 취소하는 것은 완료한 사람만 할 수 있어요. 완료가 사실과 다르면 '이의 제기'를 해 주세요.",
  reopenReason: "완료에서 되돌리는 이유를 적어 주세요.",
  completeNeedsLink: "경고 근거 카드는 결과물 링크를 하나 이상 올려야 완료할 수 있어요.",
  completeNeedsProof: "기한이 지난 일은 결과물 링크를 올리거나 결과 설명을 20자 이상 적어야 완료할 수 있어요.",
  archived: "보관된 할 일은 먼저 보드로 꺼내 주세요.",
  assignDone: "완료된 할 일은 담당을 바꿀 수 없어요.",
  assignLocked: "경고 근거로 잡힌 카드는 사건이 끝날 때까지 담당을 바꿀 수 없어요.",
  assignCommitted: "담당자가 정해진 할 일은 담당자만 바꿀 수 있어요. 담당자와 연락이 안 되면 팀장이 사유를 적고 넘겨받을 수 있어요.",
  assignPastDue: "기한이 지난 내 일은 담당을 내려놓을 수 없어요. 팀장에게 마감 연장을 요청하거나, 결과를 붙여 완료해 주세요.",
  dueLocked: "경고 근거로 잡힌 카드의 마감은 사건이 끝날 때까지 바꿀 수 없어요.",
  duePastOwn: "이미 지난 내 마감은 직접 미룰 수 없어요. 팀장에게 마감 연장을 요청하거나, 결과물 링크 · 결과 설명을 붙여 완료해 주세요.",
  duePastLeader: "이미 지난 마감은 팀장만 바꿀 수 있어요.",
  dueReason: "지난 마감을 바꾸는 이유를 적어 주세요. 담당자에게 알림이 가요.",
  dueOthers: "남의 카드 마감은 담당자나 팀장만 바꿀 수 있어요.",
  dueShorten: "남의 카드 마감은 늦추기만 할 수 있어요. 앞당기려면 담당자에게 부탁해 주세요.",
  dueSetOthers: "담당자가 있는 카드의 마감은 담당자만 새로 정할 수 있어요.",
  archivePastDue: "기한이 지난 담당 할 일은 보관할 수 없어요. 담당자가 결과를 붙여 완료하거나, 팀장이 대신 처리할 수 있어요.",
  linkOwner: "내가 올린 링크만 지울 수 있어요.",
  linkLastLocked: "경고 근거 카드의 마지막 결과물 링크는 지울 수 없어요.",
} as const;

/* ── 늦은 완료 (2차 검수 N3) ──────────────────────────── */

export const COMPLETION_NOTE_MIN = 20;

/**
 * 완료로 옮기려면 무엇이 더 필요한가 (없으면 null).
 *  - 경고 근거 카드(재청 전 포함): 결과물 링크 1개 이상 (설명만으로는 안 됨)
 *  - 기한이 지난 "맡은 일"(본인이 맡음 · 수락함): 결과물 링크 또는 결과 설명 20자 이상
 */
export function completionProofError(
  task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt" | "status" | "caseLock" | "links"> & Partial<Pick<Task, "externalReopen" | "acceptedAt">>,
  now: Ms,
  note: string | undefined,
  evidenceLocked = false,
): string | null {
  if (task.status === "done") return null;
  if ((task.caseLock !== null || evidenceLocked) && task.links.length === 0) return PERMISSION_TEXT.completeNeedsLink;
  if (isLateCompletion(task, now) && task.links.length === 0 && [...(note ?? "").trim()].length < COMPLETION_NOTE_MIN) {
    return PERMISSION_TEXT.completeNeedsProof;
  }
  return null;
}

/**
 * 지금 완료하면 "늦은 완료"인가: 담당자가 맡은 일이 마감을 지났고, 남이 제때 끝낸 완료를 취소한 뒤 48시간 유예 중이 아니다
 * (3차 확인 H1 · H2: 원래 제때 끝냈던 일이므로 유예 안의 다시 완료는 결과물 · 설명 조건을 면제).
 */
export function isLateCompletion(
  task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt" | "status"> & Partial<Pick<Task, "externalReopen" | "acceptedAt">>,
  now: Ms,
): boolean {
  if (!isCommittedPastDue(task, now)) return false;
  const ext = task.externalReopen;
  return !(ext && ext.onTime && now < reopenGraceUntil(ext, task.dueAt, task.acceptedAt ?? null));
}

/* ── 남이 완료를 취소했을 때 (3차 확인 H1 · H2 · 정책: 남이 내 기록을 바꾸면 나에게 시간과 알림이 주어진다) ── */

/** 남(이의 합의 · 팀장)이 완료를 취소한 뒤 담당자에게 주는 유예 */
export const REOPEN_GRACE: Ms = 48 * HOUR;
/** 같은 카드의 이의 합의 · 팀장 완료 취소는 각각 7일에 1회 */
export const OVERSIGHT_REPEAT: Ms = 7 * DAY;
/** 이의를 올리거나 동의하거나 팀장으로서 완료를 취소한 사람은 14일 동안 그 카드가 근거인 경고의 발의 · 재청 불가 */
export const CONFLICT_PERIOD: Ms = 14 * DAY;

/** 유예가 끝나는 시각: max(마감, 취소 시각) + 48시간 — 근거 판정(case.ts)과 같은 기준 */
export function reopenGraceUntil(ext: Pick<TaskExternalReopen, "at">, dueAt: Ms | null, acceptedAt: Ms | null = null): Ms {
  return Math.max(ext.at, dueAt ?? ext.at, acceptedAt ?? ext.at) + REOPEN_GRACE;
}

/** 남이 완료를 취소한 기록 (완료 시각이 마감 안이었는지 함께) */
export function externalReopenRecord(
  task: Pick<Task, "dueAt" | "completedAt">,
  kind: TaskExternalReopen["kind"],
  uids: readonly Uid[],
  now: Ms,
): TaskExternalReopen {
  const onTime = task.dueAt === null || (task.completedAt !== null && task.completedAt <= task.dueAt);
  return { kind, at: now, uids: [...new Set(uids)], onTime };
}

/** 참여 기록 추가: 14일 지난 것은 버리고, 같은 사람 · 같은 종류는 마지막 1건만 (팀원 수 × 3을 넘지 않는다) */
export function appendOversight(
  log: readonly TaskOversightEntry[] | undefined,
  kind: TaskOversightEntry["kind"],
  uid: Uid,
  now: Ms,
): TaskOversightEntry[] {
  const kept = (log ?? []).filter((e) => now - e.at < CONFLICT_PERIOD && !(e.kind === kind && e.uid === uid));
  return [...kept, { kind, uid, at: now }];
}

/** 이 종류의 마지막 참여가 7일 안이면 다시 할 수 있는 시각, 아니면 null */
export function oversightRepeatUntil(
  log: readonly TaskOversightEntry[] | undefined,
  kind: TaskOversightEntry["kind"],
  now: Ms,
): Ms | null {
  const last = Math.max(-Infinity, ...(log ?? []).filter((e) => e.kind === kind).map((e) => e.at));
  return Number.isFinite(last) && now - last < OVERSIGHT_REPEAT ? last + OVERSIGHT_REPEAT : null;
}

/** 이 사람이 이 카드의 완료 취소에 참여해 이해충돌이 풀리는 시각 (참여한 적 없거나 14일이 지났으면 null) */
export function conflictUntil(log: readonly TaskOversightEntry[] | undefined, uid: Uid, now: Ms): Ms | null {
  const mine = (log ?? []).filter((e) => e.uid === uid && now - e.at < CONFLICT_PERIOD).map((e) => e.at + CONFLICT_PERIOD);
  return mine.length ? Math.max(...mine) : null;
}

/** 완료 처리할 때 담당 · 완료한 사람 (2차 검수 N7): 담당이 없거나 수락 대기면 완료한 사람이 맡은 것으로 */
export function completionAssignment(
  task: Pick<Task, "assigneeUid" | "acceptance" | "assignedBy" | "assignedAt" | "acceptedAt">,
  uid: Uid,
  now: Ms,
): { completedBy: Uid; patch: Partial<Pick<Task, "assigneeUid" | "acceptance" | "assignedBy" | "assignedAt" | "acceptedAt">> | null } {
  if (hasCommittedAssignee(task)) return { completedBy: task.assigneeUid as Uid, patch: null };
  if (task.acceptance === "pending" && task.assigneeUid === uid) {
    return { completedBy: uid, patch: { acceptance: "accepted", acceptedAt: now } };
  }
  return { completedBy: uid, patch: { assigneeUid: uid, acceptance: "self", assignedBy: uid, assignedAt: now, acceptedAt: now } };
}

/* ── 나갔다 돌아온 사람의 담당 복원 (2차 검수 N1) ──────── */

/** 나갈 때 풀린 담당을 되돌릴 수 있으면 그 값, 아니면 null (그 사이 다른 사람이 맡았거나 끝났거나 보관됨) */
export function restorableAssignment(
  task: Pick<Task, "assigneeUid" | "status" | "archived"> & Partial<Pick<Task, "releasedFrom">>,
  uid: Uid,
): ReleasedAssignment | null {
  const r = task.releasedFrom;
  if (!r || r.uid !== uid) return null;
  if (task.assigneeUid !== null || task.status === "done" || task.archived) return null;
  return r;
}

/* ── 팀장 대행 · 이의 제기 (2차 검수 U1 · N3) ─────────── */

export type LeaderAction = "reassign" | "reopen" | "complete";

export const OVERSIGHT_TEXT = {
  leaderOnly: "팀장만 대신 처리할 수 있어요.",
  leaderParty: "팀장이 진행 중인 경고의 당사자라 대신 처리할 수 없어요.",
  caseEvidence: "진행 중인 경고의 근거 카드는 사건이 끝날 때까지 대신 처리할 수 없어요.",
  caseTarget: "경고 대상자의 카드는 사건이 끝날 때까지 대신 처리할 수 없어요.",
  ownCard: "내 카드는 대행이 아니라 직접 처리해 주세요.",
  reopenNotDone: "완료된 카드만 완료를 취소할 수 있어요.",
  alreadyDone: "이미 완료된 카드예요.",
  sameAssignee: "지금 담당과 같은 사람이에요.",
  disputeNotDone: "완료된 카드에만 이의를 제기할 수 있어요.",
  disputeOwn: "내가 완료한 일에는 이의를 제기할 수 없어요. 직접 완료를 취소해 주세요.",
  disputeExists: "이미 이의가 올라와 있어요. 동의하거나 기다려 주세요.",
  disputeNone: "올라온 이의가 없어요.",
  agreeSelf: "이의를 올린 사람 말고 다른 팀원이 동의해야 해요.",
  agreeOwner: "완료한 본인은 동의할 수 없어요.",
  withdrawOthers: "이의를 올린 사람만 거둘 수 있어요.",
} as const;

/** 같은 카드 반복 제한 문구 (3차 확인 H1 · H2) */
export const REPEAT_TEXT = {
  dispute: (until: Ms) =>
    `이 카드는 최근 7일 안에 이의 합의로 완료가 취소됐어요. 같은 카드의 이의 합의는 7일에 한 번이라 ${formatShortDateTime(until)}부터 다시 올릴 수 있어요.`,
  leader: (until: Ms) =>
    `이 카드는 최근 7일 안에 팀장이 완료를 취소했어요. 같은 카드의 완료 취소는 7일에 한 번이라 ${formatShortDateTime(until)}부터 다시 할 수 있어요.`,
};

export interface OversightContext {
  leaderUid: Uid;
  /** 진행 중 사건의 근거 카드인가 (재청 전 포함) */
  evidenceLocked: boolean;
  /** 진행 중 사건의 대상자 · 발의자 · 재청자 */
  caseTargets: readonly Uid[];
  caseParties: readonly Uid[];
  /** 지금 시각 — 주면 같은 카드 완료 취소 7일 1회 제한도 본다 (3차 확인 H2) */
  now?: Ms;
}

/** 팀장 대행을 할 수 없는 이유 (없으면 null). 사건 당사자 보호: 진행 중 사건의 근거 카드 · 대상자 카드는 불가, 팀장이 당사자여도 불가 */
export function leaderActionError(
  task: Pick<Task, "status" | "assigneeUid" | "acceptance" | "caseLock" | "archived"> & Partial<Pick<Task, "completedBy" | "oversightLog">>,
  uid: Uid,
  action: LeaderAction,
  ctx: OversightContext,
  nextAssignee?: Uid,
): string | null {
  if (uid !== ctx.leaderUid) return OVERSIGHT_TEXT.leaderOnly;
  if (task.archived) return PERMISSION_TEXT.archived;
  if (ctx.caseParties.includes(uid)) return OVERSIGHT_TEXT.leaderParty;
  if (task.caseLock !== null || ctx.evidenceLocked) return OVERSIGHT_TEXT.caseEvidence;
  const owner = task.status === "done" ? (task.completedBy ?? task.assigneeUid) : task.assigneeUid;
  if (owner !== null && owner !== undefined && ctx.caseTargets.includes(owner)) return OVERSIGHT_TEXT.caseTarget;
  if (task.assigneeUid !== null && ctx.caseTargets.includes(task.assigneeUid)) return OVERSIGHT_TEXT.caseTarget;
  switch (action) {
    case "reopen":
      if (task.status !== "done") return OVERSIGHT_TEXT.reopenNotDone;
      if (owner === uid) return OVERSIGHT_TEXT.ownCard;
      if (ctx.now !== undefined) {
        const until = oversightRepeatUntil(task.oversightLog, "leader_reopen", ctx.now);
        if (until !== null) return REPEAT_TEXT.leader(until);
      }
      return null;
    case "complete":
      if (task.status === "done") return OVERSIGHT_TEXT.alreadyDone;
      if (task.assigneeUid === uid) return OVERSIGHT_TEXT.ownCard;
      return null;
    case "reassign":
      if (task.status === "done") return PERMISSION_TEXT.assignDone;
      if (nextAssignee !== undefined && nextAssignee === task.assigneeUid) return OVERSIGHT_TEXT.sameAssignee;
      return null;
  }
}

type DisputeTask = Pick<Task, "status" | "assigneeUid" | "archived"> & Partial<Pick<Task, "completedBy" | "dispute" | "oversightLog">>;

/** 완료에 이의를 제기할 수 없는 이유. now를 주면 같은 카드 이의 합의 7일 1회 제한도 본다 (3차 확인 H1) */
export function disputeError(task: DisputeTask, uid: Uid, now?: Ms): string | null {
  if (task.archived) return PERMISSION_TEXT.archived;
  if (task.status !== "done") return OVERSIGHT_TEXT.disputeNotDone;
  const owner = task.completedBy ?? task.assigneeUid;
  if (owner === uid) return OVERSIGHT_TEXT.disputeOwn;
  if (task.dispute) return OVERSIGHT_TEXT.disputeExists;
  if (now !== undefined) {
    const until = oversightRepeatUntil(task.oversightLog, "agree", now);
    if (until !== null) return REPEAT_TEXT.dispute(until);
  }
  return null;
}

/** 이의에 동의할 수 없는 이유 (동의하면 완료 취소) */
export function agreeError(task: DisputeTask, uid: Uid, now?: Ms): string | null {
  if (task.archived) return PERMISSION_TEXT.archived;
  if (task.status !== "done" || !task.dispute) return OVERSIGHT_TEXT.disputeNone;
  if (task.dispute.byUid === uid) return OVERSIGHT_TEXT.agreeSelf;
  if ((task.completedBy ?? task.assigneeUid) === uid) return OVERSIGHT_TEXT.agreeOwner;
  if (now !== undefined) {
    const until = oversightRepeatUntil(task.oversightLog, "agree", now);
    if (until !== null) return REPEAT_TEXT.dispute(until);
  }
  return null;
}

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
 * 마감을 이 값으로 바꿀 수 없는 이유 (C4 + 보안 리뷰 H2 + 2차 검수 N4).
 *  - 사건 근거 카드(재청 전 포함)는 누구도 못 바꾼다
 *  - 담당이 있는 카드: 담당자 본인 또는 팀장만 (늦추기 · 없애기 포함)
 *  - 이미 지난 마감(미완료): 담당자 본인은 못 바꾸고, 팀장만 사유를 적고 바꾼다(담당자에게 알림)
 *  - 담당이 없는 카드는 누구나
 * reason = undefined면 사유 검사를 건너뛴다(화면에서 사유 칸을 보여 줄지 판단할 때).
 */
export function dueError(
  task: Pick<Task, "assigneeUid" | "acceptance" | "dueAt" | "status" | "caseLock">,
  uid: Uid,
  nextDue: Ms | null,
  now: Ms,
  evidenceLocked = false,
  leaderUid: Uid | null = null,
  reason?: string | null,
): string | null {
  if (nextDue === task.dueAt) return null;
  if (task.caseLock !== null || evidenceLocked) return PERMISSION_TEXT.dueLocked;
  if (task.assigneeUid === null) return null;
  const isLeader = leaderUid !== null && uid === leaderUid;
  if (isDuePast(task, now)) {
    if (task.assigneeUid === uid) return PERMISSION_TEXT.duePastOwn;
    if (!isLeader) return PERMISSION_TEXT.duePastLeader;
    if (nextDue !== null && task.dueAt !== null && nextDue < task.dueAt) return PERMISSION_TEXT.dueShorten;
    if (reason !== undefined && !(reason ?? "").trim()) return PERMISSION_TEXT.dueReason;
    return null;
  }
  if (task.assigneeUid === uid) return null;
  if (!isLeader) return PERMISSION_TEXT.dueOthers;
  // 팀장도 남이 맡은(확정) 카드의 마감은 늦추기 · 없애기만 (C4: 앞당기기는 담당자에게)
  if (hasCommittedAssignee(task) && nextDue !== null) {
    if (task.dueAt === null) return PERMISSION_TEXT.dueSetOthers;
    if (nextDue < task.dueAt) return PERMISSION_TEXT.dueShorten;
  }
  return null;
}

/** 담당이 있는 미완료 카드의 마감이 이미 지났는가 (지난 마감 변경은 팀장만 + 사유) */
export function isDuePast(task: Pick<Task, "dueAt" | "status">, now: Ms): boolean {
  return task.status !== "done" && task.dueAt !== null && now > task.dueAt;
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
  const t = withTarget ? `“${log.targetLabel}”` : "";
  const on = withTarget ? `${t}에 ` : "";
  const obj = withTarget ? `${quoted(log.targetLabel, "을/를")} ` : "";
  switch (log.type) {
    case "task.create": {
      const a = typeof d.assigneeUid === "string" ? d.assigneeUid : null;
      if (a && a !== log.actorUid) return `${who} ${obj}만들고 ${nameOf(a)}님에게 배정했어요`;
      if (a) return `${who} ${obj}만들고 직접 맡았어요`;
      return `${who} ${obj}만들었어요`;
    }
    case "task.status":
      if (d.to === "done" && d.late === true) return `${who} ${obj}기한이 지난 뒤 완료했어요`;
      if (d.to === "done") return `${who} ${obj}완료했어요`;
      if (d.from === "done") {
        const why = typeof d.reason === "string" && d.reason ? ` (${d.reason})` : "";
        return `${who} ${obj}완료에서 ${withJosa(statusName(d.to), "으로/로")} 되돌렸어요${why}`;
      }
      return `${who} ${obj}${withJosa(statusName(d.to), "으로/로")} 옮겼어요`;
    case "task.assign": {
      const to = typeof d.to === "string" ? d.to : null;
      if (d.restored === true && to) return `${nameOf(to)}님이 팀에 돌아와 ${obj}다시 맡았어요 (나갈 때의 담당 · 수락 그대로)`;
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
      const why = typeof d.reason === "string" && d.reason ? ` (${d.reason})` : "";
      return `${who} ${on}마감을 ${from}에서 ${withJosa(to, "으로/로")} 바꿨어요${why}`;
    }
    case "task.leader_act": {
      const why = typeof d.reason === "string" && d.reason ? ` (${d.reason})` : "";
      if (d.action === "reopen") return `${who} 팀장으로서 ${obj}완료 취소했어요${why}`;
      if (d.action === "complete") return `${who} 팀장으로서 ${obj}대신 완료했어요${why}`;
      const to = typeof d.to === "string" ? d.to : null;
      if (to === log.actorUid) return `${who} 팀장으로서 ${obj}넘겨받았어요${why}`;
      return `${who} 팀장으로서 ${obj}${nameOf(to)}님에게 넘겼어요${why}`;
    }
    case "task.dispute":
      return `${who} ${on}완료에 이의를 제기했어요${typeof d.reason === "string" && d.reason ? ` (${d.reason})` : ""}`;
    case "task.dispute_agree":
      return `${who} ${on}올라온 이의에 동의해 완료가 취소됐어요`;
    case "task.dispute_withdraw":
      return `${who} ${on}올린 이의를 거뒀어요`;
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
