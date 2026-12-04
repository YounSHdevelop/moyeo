// 회의 서비스 (6.8절). 보안 리뷰(docs/review/fable-review.md C1 · C3) 뒤로 모든 쓰기는 서버 API로 보낸다 —
// 서버가 회의 만들기(지난 시각이면 기록용 backdated) · 참석(시작 ~ 잠금, 남이 바꾼 내 기록은 12시간 동안 나만 고침) ·
// 메모(버전 + 1, 이전 내용 보관) · 결정 사항 · 할 일로 만들기를 판정하고 기록과 함께 저장한다.
// 화면은 낙관적으로 먼저 바뀐다(src/lib/optimistic.ts). 함수 모양은 예전과 같게 두어 화면 코드는 그대로 쓴다.
import { collection, doc, getDoc, type Firestore } from "firebase/firestore";
import { ApiError } from "@/domain/errors";
import { attendanceLockAt } from "@/domain/meeting";
import {
  decisionTaskResponse,
  decisionWriteResponse,
  meetingWriteResponse,
  notesSaveResponse,
} from "@/domain/schemas";
import type { Meeting, Ms, Uid } from "@/domain/types";
import { caughtUpAt, optimisticInsert, optimisticPatch, withOptimistic } from "@/lib/optimistic";
import { api } from "./apiClient";
import { nowMs } from "./serverClock";
import type { TaskActor } from "./taskService";

export type MeetingActor = TaskActor;

/* ── 경로 ─────────────────────────────────────────────── */

export function meetingsCol(db: Firestore, teamId: string) {
  return collection(db, "teams", teamId, "meetings");
}
export function meetingDoc(db: Firestore, teamId: string, meetingId: string) {
  return doc(db, "teams", teamId, "meetings", meetingId);
}
function logsCol(db: Firestore, teamId: string) {
  return collection(db, "teams", teamId, "logs");
}

const enc = encodeURIComponent;
const meetingUrl = (teamId: string, meetingId?: string) => `/api/teams/${enc(teamId)}/meetings${meetingId ? `/${enc(meetingId)}` : ""}`;
const meetingsPath = (teamId: string) => `teams/${teamId}/meetings`;

/* ── 만들기 (E1) ──────────────────────────────────────── */

export interface NewMeetingInput {
  title: string;
  heldAt: Ms;
  endAt: Ms | null;
  place: string;
  scheduleId?: string | null;
}

export function createMeeting(db: Firestore, actor: MeetingActor, input: NewMeetingInput): { id: string; committed: Promise<void> } {
  const id = doc(meetingsCol(db, actor.teamId)).id;
  const now = nowMs();
  const body = { id, title: input.title.trim(), heldAt: input.heldAt, endAt: input.endAt, place: input.place.trim() };
  const preview: Meeting = {
    id,
    title: body.title,
    heldAt: input.heldAt,
    endAt: input.endAt,
    place: body.place,
    attendance: {},
    attendanceLockAt: attendanceLockAt(input.heldAt),
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId: input.scheduleId ?? null,
    createdBy: actor.uid,
    createdAt: now,
    updatedAt: now,
    lastLogId: "pending",
  };
  const token = optimisticInsert(meetingsPath(actor.teamId), preview);
  const committed = withOptimistic([token], () => api("POST", meetingUrl(actor.teamId), body, meetingWriteResponse), (r) => caughtUpAt(r.updatedAt)).then(
    () => undefined,
  );
  return { id, committed };
}

/* ── 참석 (E2) ────────────────────────────────────────── */

/**
 * 내 참석은 참석 · 불참 표시, 남의 참석은 "불참 확인"(value = absent)만 — 서버가 같은 규칙으로 확인한다 (2차 검수 N2).
 */
export function setAttendance(
  _db: Firestore,
  actor: MeetingActor,
  meeting: Pick<Meeting, "id" | "title"> & Partial<Pick<Meeting, "attendance" | "attendanceMarks" | "absenceConfirms">>,
  uid: Uid,
  value: "present" | "absent",
): Promise<void> {
  const now = nowMs();
  const patch: Record<string, unknown> = { updatedAt: now };
  if (uid === actor.uid) {
    if (meeting.attendance) patch.attendance = { ...meeting.attendance, [uid]: value };
    patch.attendanceMarks = { ...(meeting.attendanceMarks ?? {}), [uid]: { by: actor.uid, at: now } };
  } else {
    const confirms = meeting.absenceConfirms ?? {};
    patch.absenceConfirms = { ...confirms, [uid]: { ...(confirms[uid] ?? {}), [actor.uid]: now } };
  }
  const token = optimisticPatch(meetingsPath(actor.teamId), meeting.id, patch);
  return withOptimistic(
    [token],
    () => api("PUT", `${meetingUrl(actor.teamId, meeting.id)}/attendance/${enc(uid)}`, { value }, meetingWriteResponse),
    (r) => caughtUpAt(r.updatedAt),
  ).then(() => undefined);
}

/** 내가 한 불참 확인 거두기 */
export function withdrawAbsenceConfirm(
  _db: Firestore,
  actor: MeetingActor,
  meeting: Pick<Meeting, "id"> & Partial<Pick<Meeting, "absenceConfirms">>,
  uid: Uid,
): Promise<void> {
  const confirms = meeting.absenceConfirms ?? {};
  const mine = { ...(confirms[uid] ?? {}) };
  delete mine[actor.uid];
  const token = optimisticPatch(meetingsPath(actor.teamId), meeting.id, { absenceConfirms: { ...confirms, [uid]: mine }, updatedAt: nowMs() });
  return withOptimistic(
    [token],
    () => api("DELETE", `${meetingUrl(actor.teamId, meeting.id)}/attendance/${enc(uid)}`, undefined, meetingWriteResponse),
    (r) => caughtUpAt(r.updatedAt),
  ).then(() => undefined);
}

/* ── 일시 · 장소 · 제목 고치기 ─────────────────────────── */

export interface MeetingEditInput {
  title: string;
  place: string;
  heldAt: Ms;
  endAt: Ms | null;
}

/** 시각(heldAt)은 회의 시작 전에만 바꿀 수 있다(서버). 잠금 시각은 서버가 함께 맞춘다 */
export function editMeeting(_db: Firestore, actor: MeetingActor, meeting: Pick<Meeting, "id" | "title" | "heldAt" | "endAt" | "place">, input: MeetingEditInput): Promise<void> {
  const body: Record<string, unknown> = {};
  if (input.title.trim() !== meeting.title) body.title = input.title.trim();
  if (input.place.trim() !== meeting.place) body.place = input.place.trim();
  if (input.heldAt !== meeting.heldAt) body.heldAt = input.heldAt;
  if (input.endAt !== meeting.endAt) body.endAt = input.endAt;
  if (Object.keys(body).length === 0) return Promise.resolve();
  const patch: Record<string, unknown> = { ...body, updatedAt: nowMs() };
  if (body.heldAt !== undefined) patch.attendanceLockAt = attendanceLockAt(input.heldAt);
  const token = optimisticPatch(meetingsPath(actor.teamId), meeting.id, patch);
  return withOptimistic([token], () => api("PATCH", meetingUrl(actor.teamId, meeting.id), body, meetingWriteResponse), (r) => caughtUpAt(r.updatedAt)).then(
    () => undefined,
  );
}

/* ── 메모 (E3) ────────────────────────────────────────── */

/** 내가 읽은 뒤 다른 사람이 먼저 저장함 */
export class NotesConflictError extends Error {
  constructor(
    /** 먼저 저장한 사람 (알 수 없으면 null) */
    readonly byUid: Uid | null,
    readonly latestVersion: number,
  ) {
    super("NOTES_CONFLICT");
    this.name = "NotesConflictError";
  }
}

/** 메모 저장: 서버가 내가 읽은 버전이 최신일 때만 + 1로 저장한다. 아니면 NotesConflictError */
export async function saveNotes(
  _db: Firestore,
  actor: MeetingActor,
  meeting: Pick<Meeting, "id" | "title">,
  notes: string,
  baseVersion: number,
): Promise<number> {
  try {
    const r = await api("PUT", `${meetingUrl(actor.teamId, meeting.id)}/notes`, { notes, baseVersion }, notesSaveResponse);
    return r.notesVersion;
  } catch (e) {
    if (e instanceof ApiError && e.code === "NOTES_CONFLICT") {
      const by = e.fields?.byUid || null;
      const latest = Number(e.fields?.latestVersion);
      throw new NotesConflictError(by, Number.isFinite(latest) ? latest : baseVersion + 1);
    }
    throw e;
  }
}

/** 마지막 기록이 메모 저장이면 그 사람 (충돌 안내 "민지님이 먼저 수정했어요") */
export async function lastNotesEditor(db: Firestore, teamId: string, lastLogId: unknown): Promise<Uid | null> {
  if (typeof lastLogId !== "string" || !lastLogId) return null;
  try {
    const snap = await getDoc(doc(logsCol(db, teamId), lastLogId));
    const data = snap.data();
    if (data && data.type === "meeting.edit" && typeof data.actorUid === "string") return data.actorUid;
  } catch {
    // 기록을 못 읽으면 이름 없이 알린다
  }
  return null;
}

/* ── 결정 사항 (E4) ───────────────────────────────────── */

export class DecisionError extends Error {
  constructor(readonly code: "NOT_FOUND" | "ALREADY_LINKED" | "LIMIT" | "MEETING_GONE", readonly taskId: string | null = null) {
    super(code);
    this.name = "DecisionError";
  }
}

/** 서버 오류 → 화면이 다루던 DecisionError (그 밖의 오류는 그대로) */
function toDecisionError(e: unknown): unknown {
  if (!(e instanceof ApiError)) return e;
  if (e.code === "DECISION_LINKED") return new DecisionError("ALREADY_LINKED", e.fields?.taskId ?? null);
  if (e.code === "NOT_FOUND") return new DecisionError("NOT_FOUND");
  if (e.code === "VALIDATION_FAILED" && !e.fields) return new DecisionError("LIMIT");
  return e;
}

export interface DecisionDraft {
  text: string;
  assigneeUid: Uid | null;
  dueAt: Ms | null;
}

/** 결정 사항 한 줄 추가 */
export async function addDecision(_db: Firestore, actor: MeetingActor, meetingId: string, input: DecisionDraft): Promise<string> {
  try {
    const r = await api("POST", `${meetingUrl(actor.teamId, meetingId)}/decisions`, { ...input, text: input.text.trim() }, decisionWriteResponse);
    return r.decisionId;
  } catch (e) {
    throw toDecisionError(e);
  }
}

/** 아직 할 일로 만들지 않은 줄만 고치거나 지울 수 있다 (input이 null이면 지우기) */
export async function updateDecision(_db: Firestore, actor: MeetingActor, meetingId: string, decisionId: string, input: DecisionDraft | null): Promise<void> {
  const url = `${meetingUrl(actor.teamId, meetingId)}/decisions/${enc(decisionId)}`;
  try {
    if (input === null) await api("DELETE", url, undefined, decisionWriteResponse);
    else await api("PATCH", url, { ...input, text: input.text.trim() }, decisionWriteResponse);
  } catch (e) {
    throw toDecisionError(e);
  }
}

/**
 * 결정 사항 → 할 일 (E4). 서버가 한 트랜잭션에서 카드 + task.create 기록 + 결정 사항 연결을 한다.
 * 두 사람이 동시에 눌러도 카드는 하나만 생기고, 나중 사람은 ALREADY_LINKED. 나간 담당은 서버가 담당 없음으로.
 */
export async function decisionToTask(
  _db: Firestore,
  actor: MeetingActor,
  meetingId: string,
  decisionId: string,
  opts: { order: number; memberUids?: readonly Uid[] },
): Promise<string> {
  try {
    const r = await api("POST", `${meetingUrl(actor.teamId, meetingId)}/decisions/${enc(decisionId)}/task`, { order: opts.order }, decisionTaskResponse);
    return r.taskId;
  } catch (e) {
    throw toDecisionError(e);
  }
}
