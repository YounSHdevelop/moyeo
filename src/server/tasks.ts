import "server-only";
// 할 일 서버 로직 (보안 리뷰 C2 · C3 · H1 · H2 · M3 반영 — 예전에는 브라우저가 Firestore에 직접 썼다).
// 모든 변경: 팀원 확인 → 삭제 유예 확인 → 트랜잭션에서 읽기 → 권한 판정(domain/task.ts) → 카드 + 기록을 한 번에.
// 기록(logs)의 종류 · from/to · 대상 이름은 서버가 실제 변경에서 만든다 (브라우저가 정하지 않는다).
import { randomBytes } from "node:crypto";
import { FieldValue, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import { ACTIVE_CASE_STATUSES, OVERDUE_GRACE, evidenceTaskIds, overdueBase } from "@/domain/case";
import {
  LINK_LIMIT,
  OVERSIGHT_TEXT,
  PERMISSION_TEXT,
  TASK_LIMIT,
  agreeError,
  archiveError,
  assignError,
  completionAssignment,
  completionProofError,
  disputeError,
  dueError,
  isCommittedPastDue,
  leaderActionError,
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
  type LeaderActionBody,
  type MoveTaskBody,
} from "@/domain/schemas";
import type { LinkAttachment, LogType, Ms, Task, Team, Uid } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";
import { adminDb } from "./admin";
import { assertTeamActive, requireMember } from "./auth";
import { readDoc, ts } from "./docs";
import { apiError, validationError } from "./http";
import { notify } from "./inbox";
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
  return (await activeCaseInfo(tx, teamRef)).evidenceIds;
}

interface ActiveCaseInfo {
  evidenceIds: Set<string>;
  /** 진행 중 사건의 대상자 */
  targets: Uid[];
  /** 진행 중 사건의 대상자 · 발의자 · 재청자 (팀장 대행 금지 — 사건 당사자 보호) */
  parties: Uid[];
}

async function activeCaseInfo(tx: Transaction, teamRef: DocumentReference): Promise<ActiveCaseInfo> {
  const snap = await tx.get(teamRef.collection("cases").where("status", "in", [...ACTIVE_CASE_STATUSES]));
  const info: ActiveCaseInfo = { evidenceIds: new Set(), targets: [], parties: [] };
  for (const d of snap.docs) {
    const r = caseSchema.safeParse(normalizeTimestamps({ id: d.id, ...d.data() }));
    if (!r.success) continue;
    for (const id of evidenceTaskIds(r.data)) info.evidenceIds.add(id);
    info.targets.push(r.data.targetUid);
    info.parties.push(r.data.targetUid, r.data.proposerUid);
    if (r.data.seconderUid) info.parties.push(r.data.seconderUid);
  }
  return info;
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
  status: "todo" | "doing";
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
  const done = false; // 만들자마자 완료는 받지 않는다 (2차 검수 L4)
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
    completedBy: null,
    reopenedAt: null,
    reopenedBy: null,
    lastLogId: logId,
  });
  if (input.assigneeUid !== null && input.assigneeUid !== uid) {
    notify(tx, teamId, [input.assigneeUid], { type: "task.assigned", actorUid: uid, targetType: "task", targetId: ref.id, targetLabel: input.title, data: { dueAt: input.dueAt } }, now);
  }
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
      // 무엇에서 무엇으로 (2차 검수 N8, 각 200자)
      data.fromDescription = task.description.slice(0, 200);
      data.toDescription = body.description.slice(0, 200);
    }
    if (fields.length === 0) return { taskId, updatedAt: task.updatedAt };
    writeWithLog(tx, teamId, ctx, uid, body.title ?? task.title, "task.edit", { fields: fields.join(","), ...data }, patch, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 상태 · 순서 (C2) ─────────────────────────────────── */

/** 완료로 바꿀 때의 카드 변경 (완료한 사람 고정 C2 · 수락 대기 / 담당 없음이면 완료한 사람이 맡음 N7 · 늦은 완료 설명 N3) */
function completionPatch(task: Task, uid: Uid, now: Ms, note: string | null, data: Record<string, LogValue>, asLeader = false): Record<string, unknown> {
  const late = isCommittedPastDue(task, now);
  // 팀장 대행 완료: 완료 수는 원래 담당자가 아니라 실제로 끝낸 팀장에게 (담당 표시는 그대로)
  const { completedBy, patch: assign } = asLeader ? { completedBy: uid, patch: null } : completionAssignment(task, uid, now);
  const out: Record<string, unknown> = { completedAt: ts(now), completedBy, completionNote: note, dispute: null };
  if (assign) {
    for (const [k, v] of Object.entries(assign)) out[k] = typeof v === "number" && k !== "order" ? ts(v) : v;
    data.autoAssign = completedBy;
  }
  if (late) data.late = true;
  if (note) data.note = note.slice(0, 100);
  return out;
}

/** 완료 취소 (완료한 사람 · 이의 합의 · 팀장 대행 공통) */
function reopenPatch(uid: Uid, now: Ms): Record<string, unknown> {
  return { completedAt: null, completedBy: null, completionNote: null, dispute: null, reopenedAt: ts(now), reopenedBy: uid };
}

export async function moveTask(uid: Uid, teamId: string, taskId: string, body: MoveTaskBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const locked = body.status === "done" ? await evidenceLockedIds(tx, ctx.teamRef) : new Set<string>();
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
      // 늦은 완료는 결과물 링크 또는 결과 설명, 근거 카드(재청 전 포함)는 링크 (2차 검수 N3)
      const proof = completionProofError(task, now, body.note, locked.has(taskId));
      if (proof === PERMISSION_TEXT.completeNeedsLink) throw apiError("CASE_WRONG_STATE", proof);
      if (proof) throw validationError({ note: proof });
      Object.assign(patch, completionPatch(task, uid, now, body.note ?? null, data));
    } else if (task.status === "done") {
      Object.assign(patch, reopenPatch(uid, now));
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
    notify(tx, teamId, [assigneeUid], { type: "task.assigned", actorUid: uid, targetType: "task", targetId: taskId, targetLabel: task.title, data: { dueAt: task.dueAt } }, now);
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

export async function setTaskDue(uid: Uid, teamId: string, taskId: string, dueAt: Ms | null, now: Ms, reason?: string): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const locked = await evidenceLockedIds(tx, ctx.teamRef);
    const { task, team } = ctx;
    if (dueAt === task.dueAt) return { taskId, updatedAt: task.updatedAt };
    const why = dueError(task, uid, dueAt, now, locked.has(taskId), team.leaderUid, reason ?? null);
    if (why === PERMISSION_TEXT.dueReason) throw validationError({ reason: why });
    if (why) throw apiError(why === PERMISSION_TEXT.dueLocked || why === PERMISSION_TEXT.duePastOwn ? "CASE_WRONG_STATE" : "FORBIDDEN", why);
    const data: Record<string, LogValue> = { from: task.dueAt, to: dueAt };
    if (reason) data.reason = reason.slice(0, 100);
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.due", data, { dueAt: ts(dueAt) }, now);
    // 남이 내 카드 마감을 바꾸면 알림 (2차 검수 N4)
    notify(tx, teamId, [task.assigneeUid], { type: "task.due_change", actorUid: uid, targetType: "task", targetId: taskId, targetLabel: task.title, data }, now);
    return { taskId, updatedAt: now };
  });
}

/* ── 팀장 대행 (2차 검수 U1 · N3) ─────────────────────── */

/**
 * 팀장이 사유를 적고 남의 카드를 처리한다: 넘겨받기 · 다른 팀원에게 넘기기(수락 대기) · 완료 취소 · 대신 완료.
 * 진행 중 사건의 근거 카드 · 대상자 카드는 안 되고, 팀장이 사건 당사자여도 안 된다. 기록 + 원래 담당자에게 알림.
 */
export async function leaderAction(uid: Uid, teamId: string, taskId: string, body: LeaderActionBody, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const info = await activeCaseInfo(tx, ctx.teamRef);
    const { task, team } = ctx;
    const why = leaderActionError(
      task,
      uid,
      body.action,
      { leaderUid: team.leaderUid, evidenceLocked: info.evidenceIds.has(taskId), caseTargets: info.targets, caseParties: info.parties },
      body.assigneeUid,
    );
    if (why === OVERSIGHT_TEXT.leaderOnly) throw apiError("FORBIDDEN", why);
    if (why) throw apiError("CASE_WRONG_STATE", why);
    const owner = task.status === "done" ? (task.completedBy ?? task.assigneeUid) : task.assigneeUid;
    const data: Record<string, LogValue> = { action: body.action, reason: body.reason.slice(0, 200), from: task.assigneeUid };
    let patch: Record<string, unknown>;
    switch (body.action) {
      case "reassign": {
        const next = body.assigneeUid as Uid;
        if (!team.memberUids.includes(next)) throw validationError({ assigneeUid: "팀원만 담당으로 정할 수 있어요." });
        patch = { ...assignmentFields(next, uid, now), releasedFrom: null };
        data.to = next;
        break;
      }
      case "reopen":
        patch = { status: "doing", ...reopenPatch(uid, now) };
        data.to = "doing";
        break;
      case "complete": {
        const proof = completionProofError(task, now, body.note, false);
        if (proof) throw validationError({ note: proof });
        // 대신 완료한 일은 완료 수가 원래 담당자에게 가지 않는다 — 완료한 사람은 팀장
        patch = { status: "done", ...completionPatch(task, uid, now, body.note ?? null, data, true) };
        data.to = "done";
        break;
      }
    }
    // 이미 근거가 될 만큼 기한을 넘긴 일이면 원래 담당자의 근거로 남긴다 (대행으로 근거를 지우지 못하게)
    if (body.action !== "reopen" && isCommittedPastDue(task, now) && task.dueAt !== null && now - overdueBase(task.dueAt, task.acceptedAt) >= OVERDUE_GRACE) {
      patch.handover = { uid: task.assigneeUid, acceptedAt: ts(task.acceptedAt), dueAt: ts(task.dueAt), at: ts(now) };
      data.handover = true;
    }
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.leader_act", data, patch, now);
    notify(
      tx,
      teamId,
      [owner, body.action === "reassign" ? body.assigneeUid : null],
      { type: "task.leader_act", actorUid: uid, targetType: "task", targetId: taskId, targetLabel: task.title, data },
      now,
    );
    return { taskId, updatedAt: now };
  });
}

/* ── 이의 제기 (2차 검수 N3 ②: 팀원 2명 합의로 완료 취소) ─── */

export async function raiseDispute(uid: Uid, teamId: string, taskId: string, reason: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    const why = disputeError(task, uid);
    if (why) throw apiError("CASE_WRONG_STATE", why);
    const data: Record<string, LogValue> = { reason: reason.slice(0, 200) };
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.dispute", data, { dispute: { byUid: uid, reason, at: ts(now) } }, now);
    notify(tx, teamId, [task.completedBy ?? task.assigneeUid], { type: "task.dispute", actorUid: uid, targetType: "task", targetId: taskId, targetLabel: task.title, data }, now);
    return { taskId, updatedAt: now };
  });
}

export async function agreeDispute(uid: Uid, teamId: string, taskId: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    const why = agreeError(task, uid);
    if (why) throw apiError(why === OVERSIGHT_TEXT.disputeNone ? "CASE_WRONG_STATE" : "FORBIDDEN", why);
    const dispute = task.dispute as NonNullable<Task["dispute"]>;
    const owner = task.completedBy ?? task.assigneeUid;
    const data: Record<string, LogValue> = { by: dispute.byUid, reason: dispute.reason.slice(0, 200), from: "done", to: "doing" };
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.dispute_agree", data, { status: "doing", ...reopenPatch(uid, now) }, now);
    notify(tx, teamId, [owner, dispute.byUid], { type: "task.dispute_agree", actorUid: uid, targetType: "task", targetId: taskId, targetLabel: task.title, data }, now);
    return { taskId, updatedAt: now };
  });
}

export async function withdrawDispute(uid: Uid, teamId: string, taskId: string, now: Ms): Promise<TaskWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadTask(tx, uid, teamId, taskId);
    const { task } = ctx;
    if (!task.dispute) throw apiError("CASE_WRONG_STATE", OVERSIGHT_TEXT.disputeNone);
    if (task.dispute.byUid !== uid) throw apiError("FORBIDDEN", OVERSIGHT_TEXT.withdrawOthers);
    writeWithLog(tx, teamId, ctx, uid, task.title, "task.dispute_withdraw", {}, { dispute: null }, now);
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
