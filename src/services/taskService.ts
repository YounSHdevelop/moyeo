// 할 일 서비스 (6.8절). 보안 리뷰(docs/review/fable-review.md C2 · C3) 뒤로 모든 쓰기는 서버 API로 보낸다 —
// 서버가 권한을 판정하고 카드 변경과 기록(종류 · from/to · 대상 이름)을 한 트랜잭션에 쓴다.
// 화면은 보내기 전에 낙관적으로 바뀌고(src/lib/optimistic.ts), 서버가 거부하면 바로 원래 값으로 돌아간다(6.10).
// 함수 모양(인자 · 반환)은 예전 Firestore 직접 쓰기 때와 같게 두어 화면 코드는 그대로 쓴다.
import { collection, doc, type Firestore } from "firebase/firestore";
import { ApiError } from "@/domain/errors";
import {
  commentWriteResponse,
  taskWriteResponse,
  type CreateTaskBody,
} from "@/domain/schemas";
import { completionAssignment, linkKindFromUrl, type LinkInput } from "@/domain/task";
import type { LinkAttachment, Ms, Task, TaskStatus, Uid } from "@/domain/types";
import { caughtUpAt, optimisticInsert, optimisticPatch, withOptimistic } from "@/lib/optimistic";
import { nowMs } from "@/services/serverClock";
import { api } from "./apiClient";

/** 누가 어느 팀에서 하는가 */
export interface TaskActor {
  teamId: string;
  uid: Uid;
}

type TaskRef = Pick<Task, "id" | "title">;

/* ── 경로 ─────────────────────────────────────────────── */

export function tasksCol(db: Firestore, teamId: string) {
  return collection(db, "teams", teamId, "tasks");
}
export function taskDoc(db: Firestore, teamId: string, taskId: string) {
  return doc(db, "teams", teamId, "tasks", taskId);
}
export function commentsCol(db: Firestore, teamId: string, taskId: string) {
  return collection(db, "teams", teamId, "tasks", taskId, "comments");
}
export function logsCol(db: Firestore, teamId: string) {
  return collection(db, "teams", teamId, "logs");
}

/** 쓰기 없이 새 문서 ID만 만든다 (링크 ID 등) */
export function newId(db: Firestore, teamId: string): string {
  return doc(logsCol(db, teamId)).id;
}

/* ── 공통 ─────────────────────────────────────────────── */

const enc = encodeURIComponent;
const taskUrl = (teamId: string, taskId?: string) => `/api/teams/${enc(teamId)}/tasks${taskId ? `/${enc(taskId)}` : ""}`;
const tasksPath = (teamId: string) => `teams/${teamId}/tasks`;
const commentsPath = (teamId: string, taskId: string) => `teams/${teamId}/tasks/${taskId}/comments`;

/** 담당을 새로 정할 때 화면에 먼저 보일 값 (서버가 같은 규칙으로 정한다) */
export function assignmentFields(assigneeUid: Uid | null, myUid: Uid, now: Ms = nowMs()) {
  if (assigneeUid === null) {
    return { assigneeUid: null, acceptance: "none" as const, assignedBy: null, assignedAt: null, acceptedAt: null };
  }
  if (assigneeUid === myUid) return { assigneeUid, acceptance: "self" as const, assignedBy: myUid, assignedAt: now, acceptedAt: now };
  return { assigneeUid, acceptance: "pending" as const, assignedBy: myUid, assignedAt: now, acceptedAt: null };
}

/**
 * 같은 카드에 대한 요청은 보낸 순서대로 하나씩 (2차 검수 L6: 빠르게 두 번 끌었을 때 요청이 뒤바뀌어 도착하면
 * 먼저 끈 위치가 최종값이 되던 것). 화면은 바로 바뀌고(낙관적 반영), 서버 요청만 줄을 선다.
 */
const sendQueues = new Map<string, Promise<unknown>>();

function inOrder<T>(key: string, send: () => Promise<T>): Promise<T> {
  const prev = sendQueues.get(key) ?? Promise.resolve();
  const next = prev.then(send, send);
  sendQueues.set(key, next);
  const cleanup = () => {
    if (sendQueues.get(key) === next) sendQueues.delete(key);
  };
  next.then(cleanup, cleanup);
  return next;
}

/** 카드 하나를 먼저 바꿔 보이고 서버에 보낸다 */
async function patchAndSend(actor: TaskActor, taskId: string, patch: Record<string, unknown>, method: "POST" | "PUT" | "PATCH" | "DELETE", url: string, body: unknown): Promise<void> {
  const token = optimisticPatch(tasksPath(actor.teamId), taskId, { ...patch, updatedAt: nowMs() });
  await withOptimistic([token], () => inOrder(`${actor.teamId}/${taskId}`, () => api(method, url, body, taskWriteResponse)), (r) => caughtUpAt(r.updatedAt));
}

/* ── 만들기 ───────────────────────────────────────────── */

export interface NewTaskInput {
  title: string;
  description?: string;
  assigneeUid: Uid | null;
  dueAt: Ms | null;
  status?: "todo" | "doing";
  order: number;
  sourceMeetingId?: string | null;
}

/** 새 카드 ID는 바로 돌려주고(패널을 먼저 열 수 있게), 저장은 committed로 기다린다 */
export function createTask(db: Firestore, actor: TaskActor, input: NewTaskInput): { id: string; committed: Promise<void> } {
  const id = doc(tasksCol(db, actor.teamId)).id; // 쓰기 없이 ID만
  const now = nowMs();
  const status = input.status ?? "todo";
  const body: CreateTaskBody = {
    id,
    title: input.title.trim(),
    description: (input.description ?? "").trim(),
    assigneeUid: input.assigneeUid,
    dueAt: input.dueAt,
    status,
    order: input.order,
  };
  const preview: Task = {
    id,
    title: body.title,
    description: body.description,
    status,
    order: input.order,
    ...assignmentFields(input.assigneeUid, actor.uid, now),
    dueAt: input.dueAt,
    links: [],
    commentCount: 0,
    archived: false,
    caseLock: null,
    sourceMeetingId: input.sourceMeetingId ?? null,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
    completedAt: null,
    lastLogId: "pending",
  };
  const token = optimisticInsert(tasksPath(actor.teamId), preview);
  const committed = withOptimistic([token], () => api("POST", taskUrl(actor.teamId), body, taskWriteResponse), (r) => caughtUpAt(r.updatedAt)).then(
    () => undefined,
  );
  return { id, committed };
}

/* ── 상태 · 순서 (C2) ─────────────────────────────────── */

/**
 * 다른 열로 옮기기 또는 같은 열 안 순서만 바꾸기. 완료에서 되돌릴 때는 reason(이유)이 필요하다 —
 * 서버가 "완료한 담당자만 · 사유 필수"를 확인한다 (보안 리뷰 C2).
 */
export function moveTask(
  _db: Firestore,
  actor: TaskActor,
  task: Pick<Task, "id" | "title" | "status"> & Partial<Pick<Task, "assigneeUid" | "acceptance" | "assignedBy" | "assignedAt" | "acceptedAt">>,
  to: TaskStatus,
  order: number,
  reason?: string,
  note?: string,
): Promise<void> {
  const now = nowMs();
  const patch: Record<string, unknown> = { order };
  if (to !== task.status) {
    patch.status = to;
    patch.completedAt = to === "done" ? now : null;
    if (to === "done") {
      patch.completionNote = note ?? null;
      patch.dispute = null;
      // 담당이 없거나 수락 대기면 완료한 사람이 맡은 것으로 (서버와 같은 규칙, 2차 검수 N7)
      if (task.assigneeUid !== undefined && task.acceptance !== undefined) {
        const r = completionAssignment(
          { assigneeUid: task.assigneeUid, acceptance: task.acceptance, assignedBy: task.assignedBy ?? null, assignedAt: task.assignedAt ?? null, acceptedAt: task.acceptedAt ?? null },
          actor.uid,
          now,
        );
        patch.completedBy = r.completedBy;
        if (r.patch) Object.assign(patch, r.patch);
      }
    } else if (task.status === "done") {
      Object.assign(patch, { completedBy: null, completionNote: null, dispute: null });
    }
  }
  return patchAndSend(actor, task.id, patch, "POST", `${taskUrl(actor.teamId, task.id)}/move`, {
    status: to,
    order,
    ...(reason ? { reason } : {}),
    ...(note ? { note } : {}),
  });
}

/* ── 담당 (C3) ────────────────────────────────────────── */

export function assignTask(_db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "assigneeUid">, assigneeUid: Uid | null): Promise<void> {
  return patchAndSend(actor, task.id, assignmentFields(assigneeUid, actor.uid), "PUT", `${taskUrl(actor.teamId, task.id)}/assignee`, { assigneeUid });
}

/** 수락: 담당자 본인만 (pending → accepted) */
export function acceptTask(_db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return patchAndSend(actor, task.id, { acceptance: "accepted", acceptedAt: nowMs() }, "POST", `${taskUrl(actor.teamId, task.id)}/accept`, undefined);
}

/** 거절: 담당자 없음으로 + 사유 */
export function declineTask(_db: Firestore, actor: TaskActor, task: TaskRef, reason: string): Promise<void> {
  return patchAndSend(actor, task.id, assignmentFields(null, actor.uid), "POST", `${taskUrl(actor.teamId, task.id)}/decline`, { reason: reason.trim().slice(0, 100) });
}

/* ── 마감 (C4) ────────────────────────────────────────── */

/** 마감 바꾸기. 이미 지난 마감을 팀장이 바꿀 때는 reason(이유) — 담당자에게 알림이 간다 (2차 검수 N4) */
export function setDue(_db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "dueAt">, dueAt: Ms | null, reason?: string): Promise<void> {
  return patchAndSend(actor, task.id, { dueAt }, "PUT", `${taskUrl(actor.teamId, task.id)}/due`, { dueAt, ...(reason ? { reason: reason.trim() } : {}) });
}

/* ── 팀장 대행 · 이의 제기 (2차 검수 U1 · N3) ─────────── */

export interface LeaderActionInput {
  action: "reassign" | "reopen" | "complete";
  reason: string;
  assigneeUid?: Uid;
  note?: string;
}

export function leaderAction(_db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "status">, input: LeaderActionInput): Promise<void> {
  const now = nowMs();
  const patch: Record<string, unknown> =
    input.action === "reopen"
      ? { status: "doing", completedAt: null, completedBy: null, completionNote: null, dispute: null }
      : input.action === "complete"
        ? { status: "done", completedAt: now, completedBy: actor.uid, completionNote: input.note ?? null, dispute: null }
        : assignmentFields(input.assigneeUid ?? null, actor.uid, now);
  const body = { action: input.action, reason: input.reason.trim(), ...(input.assigneeUid ? { assigneeUid: input.assigneeUid } : {}), ...(input.note ? { note: input.note.trim() } : {}) };
  return patchAndSend(actor, task.id, patch, "POST", `${taskUrl(actor.teamId, task.id)}/leader-action`, body);
}

export function raiseDispute(_db: Firestore, actor: TaskActor, task: TaskRef, reason: string): Promise<void> {
  const text = reason.trim();
  return patchAndSend(actor, task.id, { dispute: { byUid: actor.uid, reason: text, at: nowMs() } }, "POST", `${taskUrl(actor.teamId, task.id)}/dispute`, { reason: text });
}

export function agreeDispute(_db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return patchAndSend(actor, task.id, { status: "doing", completedAt: null, completedBy: null, completionNote: null, dispute: null }, "POST", `${taskUrl(actor.teamId, task.id)}/dispute/agree`, undefined);
}

export function withdrawDispute(_db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return patchAndSend(actor, task.id, { dispute: null }, "DELETE", `${taskUrl(actor.teamId, task.id)}/dispute`, undefined);
}

/* ── 제목 · 설명 ──────────────────────────────────────── */

export function editTask(
  _db: Firestore,
  actor: TaskActor,
  task: Pick<Task, "id" | "title" | "description">,
  patch: { title?: string; description?: string },
): Promise<void> {
  const next: { title?: string; description?: string } = {};
  if (patch.title !== undefined && patch.title.trim() !== task.title) next.title = patch.title.trim();
  if (patch.description !== undefined && patch.description.trim() !== task.description) next.description = patch.description.trim();
  if (next.title === undefined && next.description === undefined) return Promise.resolve();
  return patchAndSend(actor, task.id, next, "PATCH", taskUrl(actor.teamId, task.id), next);
}

/* ── 링크 (C6, M3) ────────────────────────────────────── */

export function addLink(_db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "links">, input: LinkInput): Promise<void> {
  const preview: LinkAttachment = {
    id: `pending-${nowMs()}`,
    url: input.url.trim(),
    title: input.title.trim(),
    kind: linkKindFromUrl(input.url),
    addedBy: actor.uid,
    addedAt: nowMs(),
  };
  return patchAndSend(actor, task.id, { links: [...task.links, preview] }, "POST", `${taskUrl(actor.teamId, task.id)}/links`, {
    url: preview.url,
    title: preview.title,
  });
}

export function removeLink(_db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "links">, linkId: string): Promise<void> {
  return patchAndSend(actor, task.id, { links: task.links.filter((l) => l.id !== linkId) }, "DELETE", `${taskUrl(actor.teamId, task.id)}/links/${enc(linkId)}`, undefined);
}

/* ── 보관 (C9) ────────────────────────────────────────── */

export function archiveTask(_db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return patchAndSend(actor, task.id, { archived: true }, "POST", `${taskUrl(actor.teamId, task.id)}/archive`, undefined);
}

export function restoreTask(_db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return patchAndSend(actor, task.id, { archived: false }, "POST", `${taskUrl(actor.teamId, task.id)}/restore`, undefined);
}

/* ── 의견 (C7) ────────────────────────────────────────── */

/** 의견 추가: 의견을 먼저 보이고(의견 수 +1) 서버에 보낸다 */
export function addComment(db: Firestore, actor: TaskActor, task: TaskRef & Partial<Pick<Task, "commentCount">>, body: string): { id: string; committed: Promise<void> } {
  const id = doc(commentsCol(db, actor.teamId, task.id)).id;
  const text = body.trim();
  const tokens = [optimisticInsert(commentsPath(actor.teamId, task.id), { id, authorUid: actor.uid, body: text, createdAt: nowMs(), editedAt: null, deleted: false })];
  if (task.commentCount !== undefined) tokens.push(optimisticPatch(tasksPath(actor.teamId), task.id, { commentCount: task.commentCount + 1 }));
  const committed = withOptimistic(tokens, () => api("POST", `${taskUrl(actor.teamId, task.id)}/comments`, { id, body: text }, commentWriteResponse)).then(() => undefined);
  return { id, committed };
}

/** 내 의견 고치기 (기록 없음) */
export function editComment(_db: Firestore, actor: TaskActor, taskId: string, commentId: string, body: string): Promise<void> {
  const text = body.trim();
  const token = optimisticPatch(commentsPath(actor.teamId, taskId), commentId, { body: text, editedAt: nowMs() });
  return withOptimistic(
    [token],
    () => api("PATCH", `${taskUrl(actor.teamId, taskId)}/comments/${enc(commentId)}`, { body: text }, commentWriteResponse),
    () => (d) => d.body === text,
  ).then(() => undefined);
}

/** 내 의견 지우기: "삭제된 의견이에요" 자리 표시로 남김 + comment.delete 기록 (서버) */
export function deleteComment(_db: Firestore, actor: TaskActor, task: TaskRef, commentId: string): Promise<void> {
  const token = optimisticPatch(commentsPath(actor.teamId, task.id), commentId, { body: "", deleted: true, editedAt: nowMs() });
  return withOptimistic(
    [token],
    () => api("DELETE", `${taskUrl(actor.teamId, task.id)}/comments/${enc(commentId)}`, undefined, commentWriteResponse),
    () => (d) => d.deleted === true,
  ).then(() => undefined);
}

/* ── 오류 문구 ────────────────────────────────────────── */

export function firestoreErrorCode(e: unknown): string | null {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null;
}

/** 쓰기 실패 → 사람이 읽을 이유 (토스트 뒤에 붙인다). 서버가 알려 준 이유(해요체)가 있으면 그대로 */
export function writeErrorHint(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.code === "NETWORK" || e.code === "UNAVAILABLE") return "인터넷 연결을 확인해 주세요.";
    if (e.code === "INTERNAL") return "잠시 뒤 다시 시도해 주세요.";
    if (e.code === "VALIDATION_FAILED" && e.fields) return Object.values(e.fields)[0] ?? e.message;
    return e.message;
  }
  const code = firestoreErrorCode(e);
  if (code === "permission-denied") return "권한이 없거나 그사이 다른 사람이 바꿨어요.";
  if (code === "unavailable") return "인터넷 연결을 확인해 주세요.";
  return "잠시 뒤 다시 시도해 주세요.";
}

