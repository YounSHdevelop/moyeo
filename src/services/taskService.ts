// 할 일 서비스 (6.8절) — Firestore 직접 쓰기. 모든 변경은 "할 일 변경 + 기록 추가"를 한 묶음(writeBatch)으로.
// 보안 규칙(firestore.rules tasks · logs)이 요구하는 형식을 그대로 지킨다:
//  - 시각 필드는 serverTimestamp(), 카드에 lastLogId = 같은 묶음의 새 기록 ID, updatedAt
//  - 순서만 바꿀 때(order + updatedAt)는 기록 없이
// 화면은 SDK의 지연 보정으로 즉시 바뀌고, 서버가 거부하면 SDK가 되돌린다(6.10). commit()의 실패는 호출한 쪽이 토스트로 알린다.
import {
  Timestamp,
  collection,
  doc,
  increment,
  serverTimestamp,
  updateDoc,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Transaction,
  type WriteBatch,
} from "firebase/firestore";
import { linkKindFromUrl, type LinkInput } from "@/domain/task";
import type { LinkAttachment, LogType, Ms, Task, TaskStatus, Uid } from "@/domain/types";
import { nowMs } from "@/services/serverClock";

/** 누가 어느 팀에서 하는가 */
export interface TaskActor {
  teamId: string;
  uid: Uid;
}

type LogValue = string | number | boolean | null;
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

/* ── 공통 조각 ────────────────────────────────────────── */

/** 브라우저가 쓰는 기록 문서 (7.4 logs 규칙: 정확히 이 7개 필드) */
export function taskLogDoc(actor: TaskActor, type: LogType, task: TaskRef, data: Record<string, LogValue> = {}) {
  return {
    type,
    actorUid: actor.uid,
    targetType: "task" as const,
    targetId: task.id,
    targetLabel: task.title.slice(0, 100),
    data,
    createdAt: serverTimestamp(),
  };
}

/** 담당을 새로 정할 때의 필드: 없음 → none / 나 → self(바로 확정) / 남 → pending(수락 대기) */
export function assignmentFields(assigneeUid: Uid | null, myUid: Uid) {
  if (assigneeUid === null) {
    return { assigneeUid: null, acceptance: "none" as const, assignedBy: null, assignedAt: null, acceptedAt: null };
  }
  if (assigneeUid === myUid) {
    return { assigneeUid, acceptance: "self" as const, assignedBy: myUid, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() };
  }
  return { assigneeUid, acceptance: "pending" as const, assignedBy: myUid, assignedAt: serverTimestamp(), acceptedAt: null };
}

const ts = (ms: Ms | null) => (ms === null ? null : Timestamp.fromMillis(ms));

function linkToFirestore(l: LinkAttachment) {
  return { id: l.id, url: l.url, title: l.title, kind: l.kind, addedBy: l.addedBy, addedAt: Timestamp.fromMillis(l.addedAt) };
}

/** 카드 변경 + 새 기록을 한 묶음으로 */
function commitWithLog(
  db: Firestore,
  actor: TaskActor,
  task: TaskRef,
  patch: Record<string, unknown>,
  type: LogType,
  data: Record<string, LogValue> = {},
  label?: string,
): Promise<void> {
  const b = writeBatch(db);
  const logRef = doc(logsCol(db, actor.teamId));
  b.update(taskDoc(db, actor.teamId, task.id), { ...patch, updatedAt: serverTimestamp(), lastLogId: logRef.id });
  b.set(logRef, taskLogDoc(actor, type, { id: task.id, title: label ?? task.title }, data));
  return b.commit();
}

/* ── 만들기 ───────────────────────────────────────────── */

export interface NewTaskInput {
  title: string;
  description?: string;
  assigneeUid: Uid | null;
  dueAt: Ms | null;
  status?: TaskStatus;
  order: number;
  sourceMeetingId?: string | null;
}

export interface TaskCreateWrites {
  taskRef: DocumentReference;
  logRef: DocumentReference;
  task: Record<string, unknown>;
  log: ReturnType<typeof taskLogDoc>;
}

/** 할 일 만들기 문서 두 개(카드 + task.create 기록). 회의 결정 사항 → 할 일(트랜잭션)에서도 쓴다 */
export function buildTaskCreate(db: Firestore, actor: TaskActor, input: NewTaskInput, taskId?: string): TaskCreateWrites {
  const taskRef = taskId ? taskDoc(db, actor.teamId, taskId) : doc(tasksCol(db, actor.teamId));
  const logRef = doc(logsCol(db, actor.teamId));
  const status = input.status ?? "todo";
  const title = input.title.trim();
  const task = {
    title,
    description: (input.description ?? "").trim(),
    status,
    order: input.order,
    ...assignmentFields(input.assigneeUid, actor.uid),
    dueAt: ts(input.dueAt),
    links: [],
    commentCount: 0,
    archived: false,
    caseLock: null,
    sourceMeetingId: input.sourceMeetingId ?? null,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    completedAt: status === "done" ? serverTimestamp() : null,
    lastLogId: logRef.id,
  };
  const log = taskLogDoc(actor, "task.create", { id: taskRef.id, title }, { status, assigneeUid: input.assigneeUid });
  return { taskRef, logRef, task, log };
}

export function applyTaskCreate(writer: WriteBatch | Transaction, w: TaskCreateWrites): void {
  // WriteBatch.set과 Transaction.set은 모양이 같지만 타입이 달라 나눠 부른다
  if (isBatch(writer)) {
    writer.set(w.taskRef, w.task);
    writer.set(w.logRef, w.log);
  } else {
    writer.set(w.taskRef, w.task);
    writer.set(w.logRef, w.log);
  }
}

function isBatch(writer: WriteBatch | Transaction): writer is WriteBatch {
  return "commit" in writer;
}

/** 새 카드 ID는 바로 돌려주고(패널을 먼저 열 수 있게), 저장은 committed로 기다린다 */
export function createTask(db: Firestore, actor: TaskActor, input: NewTaskInput): { id: string; committed: Promise<void> } {
  const w = buildTaskCreate(db, actor, input);
  const b = writeBatch(db);
  applyTaskCreate(b, w);
  return { id: w.taskRef.id, committed: b.commit() };
}

/* ── 상태 · 순서 (C2) ─────────────────────────────────── */

/** 다른 열로 옮기기(task.status 기록) 또는 같은 열 안 순서만 바꾸기(기록 없음) */
export function moveTask(db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "status">, to: TaskStatus, order: number): Promise<void> {
  if (to === task.status) {
    return updateDoc(taskDoc(db, actor.teamId, task.id), { order, updatedAt: serverTimestamp() });
  }
  return commitWithLog(
    db,
    actor,
    task,
    { status: to, order, completedAt: to === "done" ? serverTimestamp() : null },
    "task.status",
    { from: task.status, to },
  );
}

/* ── 담당 (C3) ────────────────────────────────────────── */

export function assignTask(db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "assigneeUid">, assigneeUid: Uid | null): Promise<void> {
  return commitWithLog(db, actor, task, assignmentFields(assigneeUid, actor.uid), "task.assign", { from: task.assigneeUid, to: assigneeUid });
}

/** 수락: 담당자 본인만 (pending → accepted) */
export function acceptTask(db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return commitWithLog(db, actor, task, { acceptance: "accepted", acceptedAt: serverTimestamp() }, "task.accept");
}

/** 거절: 담당자 없음으로 + 사유 */
export function declineTask(db: Firestore, actor: TaskActor, task: TaskRef, reason: string): Promise<void> {
  return commitWithLog(db, actor, task, assignmentFields(null, actor.uid), "task.decline", { reason: reason.slice(0, 100) });
}

/* ── 마감 (C4) ────────────────────────────────────────── */

export function setDue(db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "dueAt">, dueAt: Ms | null): Promise<void> {
  return commitWithLog(db, actor, task, { dueAt: ts(dueAt) }, "task.due", { from: task.dueAt, to: dueAt });
}

/* ── 제목 · 설명 ──────────────────────────────────────── */

export function editTask(
  db: Firestore,
  actor: TaskActor,
  task: Pick<Task, "id" | "title" | "description">,
  patch: { title?: string; description?: string },
): Promise<void> {
  const next: Record<string, unknown> = {};
  const fields: string[] = [];
  if (patch.title !== undefined && patch.title.trim() !== task.title) {
    next.title = patch.title.trim();
    fields.push("title");
  }
  if (patch.description !== undefined && patch.description.trim() !== task.description) {
    next.description = patch.description.trim();
    fields.push("description");
  }
  if (fields.length === 0) return Promise.resolve();
  return commitWithLog(db, actor, task, next, "task.edit", { fields: fields.join(",") }, (next.title as string | undefined) ?? task.title);
}

/* ── 링크 (C6) ────────────────────────────────────────── */

export function addLink(db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "links">, input: LinkInput): Promise<void> {
  const link: LinkAttachment = {
    id: newId(db, actor.teamId),
    url: input.url.trim(),
    title: input.title.trim(),
    kind: linkKindFromUrl(input.url),
    addedBy: actor.uid,
    addedAt: nowMs(), // 배열 안에는 serverTimestamp를 쓸 수 없다
  };
  const links = [...task.links.map(linkToFirestore), linkToFirestore(link)];
  return commitWithLog(db, actor, task, { links }, "task.link_add", { title: link.title.slice(0, 60), count: 1 });
}

export function removeLink(db: Firestore, actor: TaskActor, task: Pick<Task, "id" | "title" | "links">, linkId: string): Promise<void> {
  const target = task.links.find((l) => l.id === linkId);
  const links = task.links.filter((l) => l.id !== linkId).map(linkToFirestore);
  return commitWithLog(db, actor, task, { links }, "task.link_remove", { title: target?.title.slice(0, 60) ?? "" });
}

/* ── 보관 (C9) ────────────────────────────────────────── */

export function archiveTask(db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return commitWithLog(db, actor, task, { archived: true }, "task.archive");
}

export function restoreTask(db: Firestore, actor: TaskActor, task: TaskRef): Promise<void> {
  return commitWithLog(db, actor, task, { archived: false }, "task.restore");
}

/* ── 의견 (C7) ────────────────────────────────────────── */

/** 의견 추가: 의견 + 카드(commentCount +1, 새 lastLogId) + comment.add 기록 */
export function addComment(db: Firestore, actor: TaskActor, task: TaskRef, body: string): { id: string; committed: Promise<void> } {
  const b = writeBatch(db);
  const commentRef = doc(commentsCol(db, actor.teamId, task.id));
  const logRef = doc(logsCol(db, actor.teamId));
  b.set(commentRef, { authorUid: actor.uid, body: body.trim(), createdAt: serverTimestamp(), editedAt: null, deleted: false });
  b.update(taskDoc(db, actor.teamId, task.id), { commentCount: increment(1), updatedAt: serverTimestamp(), lastLogId: logRef.id });
  b.set(logRef, taskLogDoc(actor, "comment.add", task, { commentId: commentRef.id }));
  return { id: commentRef.id, committed: b.commit() };
}

/** 내 의견 고치기 (기록 없음) */
export function editComment(db: Firestore, actor: TaskActor, taskId: string, commentId: string, body: string): Promise<void> {
  return updateDoc(doc(commentsCol(db, actor.teamId, taskId), commentId), { body: body.trim(), editedAt: serverTimestamp() });
}

/** 내 의견 지우기: "삭제된 의견이에요" 자리 표시로 남김 + comment.delete 기록 */
export function deleteComment(db: Firestore, actor: TaskActor, task: TaskRef, commentId: string): Promise<void> {
  const b = writeBatch(db);
  const logRef = doc(logsCol(db, actor.teamId));
  b.update(doc(commentsCol(db, actor.teamId, task.id), commentId), { body: "", deleted: true, editedAt: serverTimestamp() });
  b.update(taskDoc(db, actor.teamId, task.id), { updatedAt: serverTimestamp(), lastLogId: logRef.id });
  b.set(logRef, taskLogDoc(actor, "comment.delete", task, { commentId }));
  return b.commit();
}

/* ── 오류 문구 ────────────────────────────────────────── */

export function firestoreErrorCode(e: unknown): string | null {
  return typeof e === "object" && e !== null && typeof (e as { code?: unknown }).code === "string" ? (e as { code: string }).code : null;
}

/** 쓰기 실패 → 사람이 읽을 이유 (토스트 뒤에 붙인다) */
export function writeErrorHint(e: unknown): string {
  const code = firestoreErrorCode(e);
  if (code === "permission-denied") return "권한이 없거나 그사이 다른 사람이 바꿨어요.";
  if (code === "unavailable") return "인터넷 연결을 확인해 주세요.";
  return "잠시 뒤 다시 시도해 주세요.";
}

