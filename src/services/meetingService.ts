// 회의 서비스 (6.8절) — Firestore 직접 쓰기. 보안 규칙(firestore.rules meetings)이 요구하는 형식:
//  - 만들기: attendance {}, notesVersion 0, attendanceLockAt = heldAt + 24h, lastLogId + meeting.create 기록
//  - 참석: 시작 ~ 잠금 사이만, lastLogId + meeting.attendance 기록
//  - 시각 변경: 시작 전만, heldAt · attendanceLockAt 함께 + meeting.edit 기록
//  - 메모: notesVersion = 읽은 값 + 1 (남이 먼저 저장했으면 규칙이 거부 → 충돌 안내)
//  - 수정은 항상 updatedAt
// 일정 확정(scheduleService.confirmSlot)이 만드는 회의도 buildMeetingCreate와 같은 형식이어야 한다.
import {
  FieldPath,
  Timestamp,
  collection,
  doc,
  getDoc,
  runTransaction,
  serverTimestamp,
  writeBatch,
  type DocumentReference,
  type Firestore,
  type Transaction,
  type WriteBatch,
} from "firebase/firestore";
import { attendanceLockAt, DECISIONS_MAX } from "@/domain/meeting";
import { meetingSchema } from "@/domain/schemas";
import type { Decision, LogType, Meeting, Ms, Uid } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";
import { applyTaskCreate, buildTaskCreate, firestoreErrorCode, newId, type TaskActor } from "./taskService";

export type MeetingActor = TaskActor;
type LogValue = string | number | boolean | null;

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

export function meetingLogDoc(actor: MeetingActor, type: LogType, meeting: Pick<Meeting, "id" | "title">, data: Record<string, LogValue> = {}) {
  return {
    type,
    actorUid: actor.uid,
    targetType: "meeting" as const,
    targetId: meeting.id,
    targetLabel: meeting.title.slice(0, 100),
    data,
    createdAt: serverTimestamp(),
  };
}

const ts = (ms: Ms | null) => (ms === null ? null : Timestamp.fromMillis(ms));

function decisionToFirestore(d: Decision) {
  return { id: d.id, text: d.text, assigneeUid: d.assigneeUid, dueAt: ts(d.dueAt), taskId: d.taskId };
}

/* ── 만들기 (E1) ──────────────────────────────────────── */

export interface NewMeetingInput {
  title: string;
  heldAt: Ms;
  endAt: Ms | null;
  place: string;
  scheduleId?: string | null;
}

export interface MeetingCreateWrites {
  meetingRef: DocumentReference;
  logRef: DocumentReference;
  meeting: Record<string, unknown>;
  log: ReturnType<typeof meetingLogDoc>;
}

/** 회의 문서 + meeting.create 기록. 일정 확정(한 묶음에 일정 · 회의 · 기록 2개)에서도 같은 형식을 쓴다 */
export function buildMeetingCreate(db: Firestore, actor: MeetingActor, input: NewMeetingInput, meetingId?: string): MeetingCreateWrites {
  const meetingRef = meetingId ? meetingDoc(db, actor.teamId, meetingId) : doc(meetingsCol(db, actor.teamId));
  const logRef = doc(logsCol(db, actor.teamId));
  const title = input.title.trim();
  const meeting = {
    title,
    heldAt: Timestamp.fromMillis(input.heldAt),
    endAt: ts(input.endAt),
    place: input.place.trim(),
    attendance: {},
    attendanceLockAt: Timestamp.fromMillis(attendanceLockAt(input.heldAt)),
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId: input.scheduleId ?? null,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    lastLogId: logRef.id,
  };
  const log = meetingLogDoc(actor, "meeting.create", { id: meetingRef.id, title }, { heldAt: input.heldAt, fromSchedule: Boolean(input.scheduleId) });
  return { meetingRef, logRef, meeting, log };
}

export function applyMeetingCreate(writer: WriteBatch | Transaction, w: MeetingCreateWrites): void {
  if ("commit" in writer) {
    writer.set(w.meetingRef, w.meeting);
    writer.set(w.logRef, w.log);
  } else {
    writer.set(w.meetingRef, w.meeting);
    writer.set(w.logRef, w.log);
  }
}

export function createMeeting(db: Firestore, actor: MeetingActor, input: NewMeetingInput): { id: string; committed: Promise<void> } {
  const w = buildMeetingCreate(db, actor, input);
  const b = writeBatch(db);
  applyMeetingCreate(b, w);
  return { id: w.meetingRef.id, committed: b.commit() };
}

/* ── 참석 (E2) ────────────────────────────────────────── */

export function setAttendance(
  db: Firestore,
  actor: MeetingActor,
  meeting: Pick<Meeting, "id" | "title">,
  uid: Uid,
  value: "present" | "absent",
): Promise<void> {
  const b = writeBatch(db);
  const logRef = doc(logsCol(db, actor.teamId));
  b.update(
    meetingDoc(db, actor.teamId, meeting.id),
    new FieldPath("attendance", uid),
    value,
    "updatedAt",
    serverTimestamp(),
    "lastLogId",
    logRef.id,
  );
  b.set(logRef, meetingLogDoc(actor, "meeting.attendance", meeting, { uid, to: value }));
  return b.commit();
}

/* ── 일시 · 장소 · 제목 고치기 ─────────────────────────── */

export interface MeetingEditInput {
  title: string;
  place: string;
  heldAt: Ms;
  endAt: Ms | null;
}

/** 시각(heldAt)은 회의 시작 전에만 바꿀 수 있다(규칙). 잠금 시각은 함께 맞춘다 */
export function editMeeting(db: Firestore, actor: MeetingActor, meeting: Pick<Meeting, "id" | "title" | "heldAt" | "endAt" | "place">, input: MeetingEditInput): Promise<void> {
  const patch: Record<string, unknown> = {};
  const fields: string[] = [];
  if (input.title.trim() !== meeting.title) {
    patch.title = input.title.trim();
    fields.push("title");
  }
  if (input.place.trim() !== meeting.place) {
    patch.place = input.place.trim();
    fields.push("place");
  }
  if (input.heldAt !== meeting.heldAt) {
    patch.heldAt = Timestamp.fromMillis(input.heldAt);
    patch.attendanceLockAt = Timestamp.fromMillis(attendanceLockAt(input.heldAt));
    fields.push("heldAt");
  }
  if (input.endAt !== meeting.endAt) {
    patch.endAt = ts(input.endAt);
    fields.push("endAt");
  }
  if (fields.length === 0) return Promise.resolve();
  const b = writeBatch(db);
  const logRef = doc(logsCol(db, actor.teamId));
  b.update(meetingDoc(db, actor.teamId, meeting.id), { ...patch, updatedAt: serverTimestamp(), lastLogId: logRef.id });
  b.set(logRef, meetingLogDoc(actor, "meeting.edit", { id: meeting.id, title: (patch.title as string | undefined) ?? meeting.title }, { fields: fields.join(",") }));
  return b.commit();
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

/**
 * 메모 저장: notesVersion = baseVersion + 1 (+ meeting.edit 기록 — 충돌 안내에 "누가"를 보여 주려고).
 * 남이 먼저 저장했으면 규칙이 거부한다 → 최신 문서를 읽어 NotesConflictError로 바꿔 던진다.
 */
export async function saveNotes(
  db: Firestore,
  actor: MeetingActor,
  meeting: Pick<Meeting, "id" | "title">,
  notes: string,
  baseVersion: number,
): Promise<number> {
  const ref = meetingDoc(db, actor.teamId, meeting.id);
  const b = writeBatch(db);
  const logRef = doc(logsCol(db, actor.teamId));
  b.update(ref, { notes, notesVersion: baseVersion + 1, updatedAt: serverTimestamp(), lastLogId: logRef.id });
  b.set(logRef, meetingLogDoc(actor, "meeting.edit", meeting, { fields: "notes" }));
  try {
    await b.commit();
    return baseVersion + 1;
  } catch (e) {
    if (firestoreErrorCode(e) !== "permission-denied") throw e;
    const latest = await getDoc(ref).catch(() => null);
    const version = latest?.get("notesVersion");
    if (typeof version === "number" && version !== baseVersion) {
      throw new NotesConflictError(await lastNotesEditor(db, actor.teamId, latest?.get("lastLogId")), version);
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

async function readMeeting(tx: Transaction, ref: DocumentReference): Promise<Meeting> {
  const snap = await tx.get(ref);
  if (!snap.exists()) throw new DecisionError("MEETING_GONE");
  const parsed = meetingSchema.safeParse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
  if (!parsed.success) throw new DecisionError("MEETING_GONE");
  return parsed.data;
}

export interface DecisionDraft {
  text: string;
  assigneeUid: Uid | null;
  dueAt: Ms | null;
}

/** 결정 사항 한 줄 추가 (기록 없음 — 할 일로 만들 때 task.create 기록이 남는다) */
export async function addDecision(db: Firestore, actor: MeetingActor, meetingId: string, input: DecisionDraft): Promise<string> {
  const ref = meetingDoc(db, actor.teamId, meetingId);
  const id = newId(db, actor.teamId);
  await runTransaction(db, async (tx) => {
    const m = await readMeeting(tx, ref);
    if (m.decisions.length >= DECISIONS_MAX) throw new DecisionError("LIMIT");
    const decisions = [...m.decisions, { id, text: input.text.trim(), assigneeUid: input.assigneeUid, dueAt: input.dueAt, taskId: null }];
    tx.update(ref, { decisions: decisions.map(decisionToFirestore), updatedAt: serverTimestamp() });
  });
  return id;
}

/** 아직 할 일로 만들지 않은 줄만 고치거나 지울 수 있다 */
export async function updateDecision(db: Firestore, actor: MeetingActor, meetingId: string, decisionId: string, input: DecisionDraft | null): Promise<void> {
  const ref = meetingDoc(db, actor.teamId, meetingId);
  await runTransaction(db, async (tx) => {
    const m = await readMeeting(tx, ref);
    const target = m.decisions.find((d) => d.id === decisionId);
    if (!target) throw new DecisionError("NOT_FOUND");
    if (target.taskId) throw new DecisionError("ALREADY_LINKED", target.taskId);
    const decisions =
      input === null
        ? m.decisions.filter((d) => d.id !== decisionId)
        : m.decisions.map((d) => (d.id === decisionId ? { ...d, text: input.text.trim(), assigneeUid: input.assigneeUid, dueAt: input.dueAt } : d));
    tx.update(ref, { decisions: decisions.map(decisionToFirestore), updatedAt: serverTimestamp() });
  });
}

/**
 * 결정 사항 → 할 일 (E4). 한 트랜잭션에서: 이미 연결됐는지 확인 → 카드 + task.create 기록 → 결정 사항에 taskId.
 * 두 사람이 동시에 눌러도 카드는 하나만 생긴다. 담당자가 팀을 나갔으면 담당 없음으로 만든다.
 * 남(불참자 포함)에게 배정되면 자동으로 "수락 대기"(C3).
 */
export async function decisionToTask(
  db: Firestore,
  actor: MeetingActor,
  meetingId: string,
  decisionId: string,
  opts: { order: number; memberUids: readonly Uid[] },
): Promise<string> {
  const ref = meetingDoc(db, actor.teamId, meetingId);
  return runTransaction(db, async (tx) => {
    const m = await readMeeting(tx, ref);
    const target = m.decisions.find((d) => d.id === decisionId);
    if (!target) throw new DecisionError("NOT_FOUND");
    if (target.taskId) throw new DecisionError("ALREADY_LINKED", target.taskId);
    const assignee = target.assigneeUid && opts.memberUids.includes(target.assigneeUid) ? target.assigneeUid : null;
    const w = buildTaskCreate(db, actor, {
      title: target.text.slice(0, 60),
      description: `${m.title}에서 정한 일이에요.`,
      assigneeUid: assignee,
      dueAt: target.dueAt,
      order: opts.order,
      sourceMeetingId: m.id,
    });
    applyTaskCreate(tx, w);
    const decisions = m.decisions.map((d) => (d.id === decisionId ? { ...d, taskId: w.taskRef.id } : d));
    tx.update(ref, { decisions: decisions.map(decisionToFirestore), updatedAt: serverTimestamp() });
    return w.taskRef.id;
  });
}
