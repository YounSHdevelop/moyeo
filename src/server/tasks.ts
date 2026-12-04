import "server-only";
// 할 일 서버 로직 (보안 리뷰 C2 · C3 · H1 · H2 · M3 반영 — 예전에는 브라우저가 Firestore에 직접 썼다).
// 모든 변경: 팀원 확인 → 삭제 유예 확인 → 트랜잭션에서 읽기 → 권한 판정(domain/task.ts) → 카드 + 기록을 한 번에.
// 기록(logs)의 종류 · from/to · 대상 이름은 서버가 실제 변경에서 만든다 (브라우저가 정하지 않는다).
import { randomBytes } from "node:crypto";
import { FieldValue, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import { ACTIVE_CASE_STATUSES, evidenceTaskIds } from "@/domain/case";
import {
  LINK_LIMIT,
  PERMISSION_TEXT,
  TASK_LIMIT,
  archiveError,
  assignError,
  dueError,
  hasCommittedAssignee,
  linkKindFromUrl,
  moveError,
} from "@/domain/task";
import {
  caseSchema,
  taskCommentSchema,
  taskSchema,
  type AddLinkBody,
  type CreateTaskBody,
  type EditTaskBody,
  type MoveTaskBody,
} from "@/domain/schemas";
import type { LinkAttachment, LogType, Ms, Task, Team, Uid } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";
import { adminDb } from "./admin";
import { assertTeamActive, requireMember } from "./auth";
import { readDoc, ts } from "./docs";
import { apiError, validationError } from "./http";
import { appendLog } from "./logs";

type LogValue = string | number | boolean | null;

const teamRefOf = (teamId: string) => adminDb().collection("teams").doc(teamId);
const tasksOf = (teamRef: DocumentReference) => teamRef.collection("tasks");

/* ── 공통 ─────────────────────────────────────────────── */

interface TaskCtx {
  team: Team;
  teamRef: DocumentReference;
  ref: DocumentReference;
  task: Task;
}

/** 팀원 · 삭제 유예 · 카드 확인 (트랜잭션 읽기) */
async function loadTask(tx: Transaction, uid: Uid, teamId: string, taskId: string): Promise<TaskCtx> {
  const { team, teamRef } = await requireMember(teamId, uid, tx);
  assertTeamActive(team);
  const ref = tasksOf(teamRef).doc(taskId);
  const task = await readDoc(ref, taskSchema, tx);
  if (!task) throw apiError("NOT_FOUND");
  return { team, teamRef, ref, task };
}

/**
 * 진행 중 사건(재청 전 포함)의 근거 카드 ID. 재청 전에는 caseLock이 아직 없으므로,
 * 발의를 본 대상자 · 친구가 마감 미루기 · 담당 내려놓기 · 보관으로 근거를 없애지 못하게 여기서도 막는다 (H2).
 */
async function evidenceLockedIds(tx: Transaction, teamRef: DocumentReference): Promise<Set<string>> {
  const snap = await tx.get(teamRef.collection("cases").where("status", "in", [...ACTIVE_CASE_STATUSES]));
  const ids = new Set<string>();
  for (const d of snap.docs) {
    const r = caseSchema.safeParse(normalizeTimestamps({ id: d.id, ...d.data() }));
    if (r.success) for (const id of evidenceTaskIds(r.data)) ids.add(id);
  }
  return ids;
}

/** 카드 변경 + 기록을 같은 트랜잭션에 */
function writeWithLog(
  tx: Transaction,
  teamId: string,
  ctx: Pick<TaskCtx, "ref">,
  uid: Uid,
  label: string,
  type: LogType,
  data: Record<string, LogValue>,
  patch: Record<string, unknown>,
  now: Ms,
): void {
  const logId = appendLog(tx, teamId, { type, actorUid: uid, targetType: "task", targetId: ctx.ref.id, targetLabel: label.slice(0, 100), data });
  tx.update(ctx.ref, { ...patch, updatedAt: ts(now), lastLogId: logId });
}

function assignmentFields(assigneeUid: Uid | null, uid: Uid, now: Ms) {
  if (assigneeUid === null) return { assigneeUid: null, acceptance: "none", assignedBy: null, assignedAt: null, acceptedAt: null };
  if (assigneeUid === uid) return { assigneeUid, acceptance: "self", assignedBy: uid, assignedAt: ts(now), acceptedAt: ts(now) };
  return { assigneeUid, acceptance: "pending", assignedBy: uid, assignedAt: ts(now), acceptedAt: null };
}

export interface TaskWriteResult {
  taskId: string;
  updatedAt: Ms;
}

/* ── 만들기 ───────────────────────────────────────────── */

export interface NewTaskFields {
  id?: string;
  title: string;
  description: string;
  assigneeUid: Uid | null;
  dueAt: Ms | null;
  status: Task["status"];
  order: number;
  sourceMeetingId?: string | null;
}

/**
 * 트랜잭션 안에서 카드 + task.create 기록을 쓴다 (회의 결정 사항 → 할 일에서도 쓴다).
 * 호출자는 읽기(팀 · 카드 수)를 끝낸 뒤 부른다.
 */
export function writeNewTask(tx: Transaction, teamId: string, ref: DocumentReference, uid: Uid, input: NewTaskFields, now: Ms): void {
  const logId = appendLog(tx, teamId, {
    type: "task.create",
    actorUid: uid,
    targetType: "task",
    targetId: ref.id,
    targetLabel: input.title.slice(0, 100),
    data: { status: input.status, assigneeUid: input.assigneeUid, dueAt: input.dueAt },
  });
  const assign = assignmentFields(input.assigneeUid, uid, now);
  const done = input.status === "done";
  tx.create(ref, {
    title: input.title,
    description: input.description,
    status: input.status,
    order: input.order,
    ...assign,
    dueAt: ts(input.dueAt),
    links: [],
    commentCount: 0,
    archived: false,
    caseLock: null,
    sourceMeetingId: input.sourceMeetingId ?? null,
    createdBy: uid,
    createdAt: ts(now),
    updatedAt: ts(now),
    completedAt: done ? ts(now) : null,
    completedBy: done && input.assigneeUid === uid ? uid : null,
    reopenedAt: null,
    reopenedBy: null,
    lastLogId: logId,
  });
}

/** 카드 수 상한 (C1 "한 팀 200개", 보안 리뷰 M9) */
export async function assertTaskCapacity(tx: Transaction, teamRef: DocumentReference): Promise<void> {
  const snap = await tx.get(tasksOf(teamRef).select());
  if (snap.size >= TASK_LIMIT) throw apiError("VALIDATION_FAILED", `한 팀에 할 일은 ${TASK_LIMIT}개까지예요. 다 끝난 일을 보관해 주세요.`);
}

export async function createTask(uid: Uid, teamId: string, body: CreateTaskBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    assertTeamActive(team);
    const ref = body.id ? tasksOf(teamRef).doc(body.id) : tasksOf(teamRef).doc();
    const existing = body.id ? await tx.get(ref) : null;
    if (existing?.exists) {
      // 같은 요청을 다시 보냄(재시도) → 그대로. 남의 카드 ID면 거부
      if (existing.get("createdBy") === uid) return { taskId: ref.id, updatedAt: now };
      throw validationError({ id: "이미 있는 ID예요." });
    }
    await assertTaskCapacity(tx, teamRef);
    if (body.assigneeUid !== null && !team.memberUids.includes(body.assigneeUid)) {
      throw validationError({ assigneeUid: "팀원만 담당으로 정할 수 있어요." });
    }
    writeNewTask(tx, teamId, ref, uid, { ...body, sourceMeetingId: null }, now);
    return { taskId: ref.id, updatedAt: now };
  });
}

/* ── 제목 · 설명 ──────────────────────────────────────── */

export async function editTask(uid: Uid, teamId: string, taskId: string, body: EditTaskBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    const patch: Record<string, unknown> = {};
    const fields: string[] = [];
    const data: Record<string, LogValue> = {};
    if (body.title !== undefined && body.title !== task.title) {
      patch.title = body.title;
      fields.push("title");
      data.fromTitle = task.title.slice(0, 60);
      data.toTitle = body.title.slice(0, 60);
    }
    if (body.description !== undefined && body.description !== task.description) {
      patch.description = body.description;
      fields.push("description");
    }
    if (fields.length === 0) return { taskId, updatedAt: task.updatedAt };
    writeWithLog(tx, teamId, ctx, uid, body.title ?? task.title, "task.edit", { fields: fields.join(","), ...data }, patch, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 상태 · 순서 (C2) ─────────────────────────────────── */

export async function moveTask(uid: Uid, teamId: string, taskId: string, body: MoveTaskBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    if (task.archived) throw apiError("CASE_WRONG_STATE", PERMISSION_TEXT.archived);
    if (body.status === task.status) {
      // 열 안 순서만 바꾸기: 화면 배치일 뿐이라 기록 없이 (값은 서버가 검증한 유한한 수만)
      if (body.order !== task.order) tx.update(ctx.ref, { order: body.order, updatedAt: ts(now) });
      return { taskId, updatedAt: body.order !== task.order ? now : task.updatedAt };
    }
    const why = moveError(task, uid, body.status, body.reason);
    if (why === PERMISSION_TEXT.reopenReason) throw validationError({ reason: why });
    if (why === PERMISSION_TEXT.completeNeedsLink) throw apiError("CASE_WRONG_STATE", why);
    if (why) throw apiError("FORBIDDEN", why);

    const patch: Record<string, unknown> = { status: body.status, order: body.order };
    const data: Record<string, LogValue> = { from: task.status, to: body.status };
    if (body.status === "done") {
      patch.completedAt = ts(now);
      // 완료 시점의 담당을 고정 — 리포트 완료 수의 기준 (C2)
      patch.completedBy = hasCommittedAssignee(task) ? task.assigneeUid : null;
    } else if (task.status === "done") {
      patch.completedAt = null;
      patch.completedBy = null;
      patch.reopenedAt = ts(now);
      patch.reopenedBy = uid;
      data.reason = (body.reason ?? "").slice(0, 100);
    }
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.status", data, patch, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 담당 · 수락 · 거절 (C3) ─────────────────────────── */

export async function assignTask(uid: Uid, teamId: string, taskId: string, assigneeUid: Uid | null, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const locked = await evidenceLockedIds(tx, ctx.teamRef);
    const { task, team } = ctx;
    if (assigneeUid === task.assigneeUid) return { taskId, updatedAt: task.updatedAt };
    const why = assignError(task, uid, assigneeUid, now, locked.has(taskId));
    if (why) throw apiError(why === PERMISSION_TEXT.assignCommitted ? "FORBIDDEN" : "CASE_WRONG_STATE", why);
    if (assigneeUid !== null && !team.memberUids.includes(assigneeUid)) throw validationError({ assigneeUid: "팀원만 담당으로 정할 수 있어요." });
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.assign", { from: task.assigneeUid, to: assigneeUid }, assignmentFields(assigneeUid, uid, now), now);
    return { taskId, updatedAt: now };
  });
}

export async function acceptTask(uid: Uid, teamId: string, taskId: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    if (task.assigneeUid !== uid) throw apiError("FORBIDDEN", "배정받은 사람만 수락할 수 있어요.");
    if (task.acceptance === "accepted") return { taskId, updatedAt: task.updatedAt };
    if (task.acceptance !== "pending") throw apiError("CASE_WRONG_STATE", "수락 대기 중인 배정이 아니에요.");
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.accept", {}, { acceptance: "accepted", acceptedAt: ts(now) }, now);
    return { taskId, updatedAt: now };
  });
}

export async function declineTask(uid: Uid, teamId: string, taskId: string, reason: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    if (task.assigneeUid !== uid) throw apiError("FORBIDDEN", "배정받은 사람만 거절할 수 있어요.");
    if (task.acceptance !== "pending") throw apiError("CASE_WRONG_STATE", "수락 대기 중인 배정이 아니에요.");
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.decline", { reason: reason.slice(0, 100) }, assignmentFields(null, uid, now), now);
    return { taskId, updatedAt: now };
  });
}

/* ── 마감 (C4, H2) ────────────────────────────────────── */

export async function setTaskDue(uid: Uid, teamId: string, taskId: string, dueAt: Ms | null, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const locked = await evidenceLockedIds(tx, ctx.teamRef);
    const { task } = ctx;
    if (dueAt === task.dueAt) return { taskId, updatedAt: task.updatedAt };
    const why = dueError(task, uid, dueAt, now, locked.has(taskId));
    if (why) throw apiError(why === PERMISSION_TEXT.dueLocked || why === PERMISSION_TEXT.duePastOwn ? "CASE_WRONG_STATE" : "FORBIDDEN", why);
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.due", { from: task.dueAt, to: dueAt }, { dueAt: ts(dueAt) }, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 링크 (C6, M3) ────────────────────────────────────── */

function linkToFirestore(l: LinkAttachment) {
  return { ...l, addedAt: ts(l.addedAt) };
}

function sameUrl(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    const norm = (u: URL) => `${u.protocol}//${u.host.toLowerCase()}${u.pathname.replace(/\/$/, "")}${u.search}${u.hash}`;
    return norm(x) === norm(y);
  } catch {
    return a === b;
  }
}

export async function addTaskLink(uid: Uid, teamId: string, taskId: string, body: AddLinkBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    if (task.links.length >= LINK_LIMIT) throw validationError({ url: `링크는 카드당 ${LINK_LIMIT}개까지예요.` });
    if (task.links.some((l) => sameUrl(l.url, body.url))) throw validationError({ url: "이미 올린 주소예요." });
    const link: LinkAttachment = {
      id: `l${randomBytes(6).toString("base64url")}`,
      url: body.url,
      title: body.title,
      kind: linkKindFromUrl(body.url),
      addedBy: uid, // 올린 사람은 서버가 정한다 (남의 이름으로 올리기 방지)
      addedAt: now,
    };
    const links = [...task.links, link].map(linkToFirestore);
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.link_add", { title: link.title.slice(0, 60), count: 1, linkId: link.id }, { links }, now);
    return { taskId, updatedAt: now };
  });
}

export async function removeTaskLink(uid: Uid, teamId: string, taskId: string, linkId: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    const target = task.links.find((l) => l.id === linkId);
    if (!target) throw apiError("NOT_FOUND");
    if (target.addedBy !== uid) throw apiError("FORBIDDEN", PERMISSION_TEXT.linkOwner);
    if (task.caseLock !== null && task.status === "done" && task.links.length <= 1) throw apiError("CASE_WRONG_STATE", PERMISSION_TEXT.linkLastLocked);
    const links = task.links.filter((l) => l.id !== linkId).map(linkToFirestore);
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.link_remove", { title: target.title.slice(0, 60), linkId }, { links }, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 보관 · 복구 (C9, H2) ─────────────────────────────── */

export async function setTaskArchived(uid: Uid, teamId: string, taskId: string, archived: boolean, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const locked = await evidenceLockedIds(tx, ctx.teamRef);
    const { task } = ctx;
    if (task.archived === archived) return { taskId, updatedAt: task.updatedAt };
    if (archived) {
      const why = archiveError(task, uid, now, locked.has(taskId));
      if (why) throw apiError(why === PERMISSION_TEXT.archivePastDue || task.caseLock !== null || locked.has(taskId) ? "CASE_WRONG_STATE" : "FORBIDDEN", why);
    } else if (uid !== task.createdBy && uid !== task.assigneeUid) {
      throw apiError("FORBIDDEN", "만든 사람이나 담당자만 꺼낼 수 있어요.");
    }
    writeWithLog(tx, teamId, ctx, uid, task.title, archived ? "task.archive" : "task.restore", {}, { archived }, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 의견 (C7) ────────────────────────────────────────── */

/** 카드 하나의 의견 상한 (보안 리뷰 M9: 스크립트로 수만 건 만들어 구독을 느리게 하는 것 방지) */
export const COMMENT_LIMIT = 300;

export async function addComment(uid: Uid, teamId: string, taskId: string, body: { id?: string; body: string }, now: Ms): Promise<{ commentId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const col = ctx.ref.collection("comments");
    const ref = body.id ? col.doc(body.id) : col.doc();
    if (body.id) {
      const existing = await tx.get(ref);
      if (existing.exists) {
        if (existing.get("authorUid") === uid) return { commentId: ref.id };
        throw validationError({ id: "이미 있는 ID예요." });
      }
    }
    if (ctx.task.commentCount >= COMMENT_LIMIT) throw apiError("VALIDATION_FAILED", `할 일 하나에 의견은 ${COMMENT_LIMIT}개까지예요.`);
    tx.create(ref, { authorUid: uid, body: body.body, createdAt: ts(now), editedAt: null, deleted: false });
    writeWithLog(tx, teamId, ctx, uid, ctx.task.title, "comment.add", { commentId: ref.id }, { commentCount: FieldValue.increment(1) }, now);
    return { commentId: ref.id };
  });
}

async function loadOwnComment(tx: Transaction, ctx: TaskCtx, uid: Uid, commentId: string) {
  const ref = ctx.ref.collection("comments").doc(commentId);
  const comment = await readDoc(ref, taskCommentSchema, tx);
  if (!comment) throw apiError("NOT_FOUND");
  if (comment.authorUid !== uid) throw apiError("FORBIDDEN", "내 의견만 고치거나 지울 수 있어요.");
  if (comment.deleted) throw apiError("CASE_WRONG_STATE", "이미 지운 의견이에요.");
  return { ref, comment };
}

/** 내 의견 고치기 (editedAt으로 "수정됨" 표시. 기록은 남기지 않는다 — 원고 C7) */
export async function editComment(uid: Uid, teamId: string, taskId: string, commentId: string, body: string, now: Ms): Promise<{ commentId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { ref } = await loadOwnComment(tx, ctx, uid, commentId);
    tx.update(ref, { body, editedAt: ts(now) });
    return { commentId };
  });
}

/** 내 의견 지우기: "삭제된 의견이에요" 자리 표시 + comment.delete 기록 */
export async function deleteComment(uid: Uid, teamId: string, taskId: string, commentId: string, now: Ms): Promise<{ commentId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { ref } = await loadOwnComment(tx, ctx, uid, commentId);
    tx.update(ref, { body: "", deleted: true, editedAt: ts(now) });
    writeWithLog(tx, teamId, ctx, uid, ctx.task.title, "comment.delete", { commentId }, {}, now);
    return { commentId };
  });
}

export { teamRefOf as taskTeamRef };
