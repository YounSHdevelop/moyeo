import "server-only";
// 회의 서버 로직 (보안 리뷰 C1 · C3 · H1 반영 — 예전에는 브라우저가 Firestore에 직접 썼다).
//  - 만들기: 시작 시각이 지금 - 1시간보다 앞이면 "기록용"(backdated)으로 저장 → 경고 근거에서 빠진다
//  - 참석(2차 검수 N2): 참석은 각자 본인이 표시(시작 30분 전 ~ 내 잠금). 남은 "불참 확인"만 할 수 있고(시작 ~ 회의 잠금),
//    확인하려면 내가 먼저 "참석"을 표시해야 한다. 남이 내 불참을 확인하면 그 뒤 12시간 동안 내가 참석을 표시할 수 있다
//    (personalLockAt) + 알림함. 누가 언제 표시했는지 attendanceMarks · absenceConfirms에 남긴다
//  - 지난 시각으로 만든 "기록용" 회의는 만든 뒤 24시간 동안 참석을 적을 수 있다(근거에는 안 쓰임, U2)
//  - 메모: 내가 읽은 버전 + 1로만, 이전 내용은 noteVersions에 보관(최근 30개), meeting.edit 기록
//  - 결정 사항 · 할 일로 만들기
import { randomBytes } from "node:crypto";
import { FieldPath, FieldValue, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import {
  ATTENDANCE_LOCK_MS,
  DECISIONS_MAX,
  MEETING_LIMIT,
  SELF_CORRECTION_MS,
  SELF_MARK_LEAD_MS,
  attendanceLockAt,
  canConfirmAbsence,
  isBackdated,
  personalLockAt,
  selfMark,
} from "@/domain/meeting";
import { formatShortDateTime } from "@/domain/date";
import { meetingSchema, type CreateMeetingBody, type DecisionBody, type EditMeetingBody } from "@/domain/schemas";
import type { Decision, LogType, Meeting, Ms, Team, Uid } from "@/domain/types";
import { adminDb } from "./admin";
import { assertTeamActive, requireMember } from "./auth";
import { readDoc, ts } from "./docs";
import { ApiError, apiError, validationError } from "./http";
import { notify } from "./inbox";
import { appendLog } from "./logs";
import { assertTaskCapacity, writeNewTask } from "./tasks";

type LogValue = string | number | boolean | null;

const meetingsOf = (teamRef: DocumentReference) => teamRef.collection("meetings");

interface MeetingCtx {
  team: Team;
  teamRef: DocumentReference;
  ref: DocumentReference;
  meeting: Meeting;
}

async function loadMeeting(tx: Transaction, uid: Uid, teamId: string, meetingId: string): Promise<MeetingCtx> {
  const { team, teamRef } = await requireMember(teamId, uid, tx);
  assertTeamActive(team);
  const ref = meetingsOf(teamRef).doc(meetingId);
  const meeting = await readDoc(ref, meetingSchema, tx);
  if (!meeting) throw apiError("NOT_FOUND");
  return { team, teamRef, ref, meeting };
}

function log(tx: Transaction, teamId: string, uid: Uid, type: LogType, id: string, title: string, data: Record<string, LogValue>): string {
  return appendLog(tx, teamId, { type, actorUid: uid, targetType: "meeting", targetId: id, targetLabel: title.slice(0, 100), data });
}

function decisionToFirestore(d: Decision) {
  return { id: d.id, text: d.text, assigneeUid: d.assigneeUid, dueAt: ts(d.dueAt), taskId: d.taskId };
}

export interface MeetingWriteResult {
  meetingId: string;
  updatedAt: Ms;
}

/* ── 만들기 (E1, C1) ──────────────────────────────────── */

export interface NewMeetingFields {
  title: string;
  heldAt: Ms;
  endAt: Ms | null;
  place: string;
  scheduleId?: string | null;
}

/** 회의 문서 + meeting.create 기록 (일정 확정에서도 같은 형식). 읽기를 끝낸 뒤 부른다 */
export function writeNewMeeting(tx: Transaction, teamId: string, ref: DocumentReference, uid: Uid, input: NewMeetingFields, now: Ms): void {
  const backdated = isBackdated(input.heldAt, now);
  const logId = log(tx, teamId, uid, "meeting.create", ref.id, input.title, {
    heldAt: input.heldAt,
    fromSchedule: Boolean(input.scheduleId),
    backdated,
  });
  tx.create(ref, {
    title: input.title,
    heldAt: ts(input.heldAt),
    endAt: ts(input.endAt),
    place: input.place,
    attendance: {},
    // 기록용 회의는 만든 뒤 24시간 동안 참석을 적을 수 있다 (근거에는 쓰이지 않음, 2차 검수 U2)
    attendanceLockAt: ts(backdated ? Math.max(attendanceLockAt(input.heldAt), now + ATTENDANCE_LOCK_MS) : attendanceLockAt(input.heldAt)),
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId: input.scheduleId ?? null,
    createdBy: uid,
    createdAt: ts(now),
    updatedAt: ts(now),
    lastLogId: logId,
    backdated,
    attendanceMarks: {},
    absenceConfirms: {},
  });
}

export async function assertMeetingCapacity(tx: Transaction, teamRef: DocumentReference): Promise<void> {
  const snap = await tx.get(meetingsOf(teamRef).select());
  if (snap.size >= MEETING_LIMIT) throw apiError("VALIDATION_FAILED", `한 팀에 회의는 ${MEETING_LIMIT}개까지예요.`);
}

export async function createMeeting(uid: Uid, teamId: string, body: CreateMeetingBody, now: Ms): Promise<MeetingWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    assertTeamActive(team);
    const ref = body.id ? meetingsOf(teamRef).doc(body.id) : meetingsOf(teamRef).doc();
    if (body.id) {
      const existing = await tx.get(ref);
      if (existing.exists) {
        if (existing.get("createdBy") === uid) return { meetingId: ref.id, updatedAt: now };
        throw validationError({ id: "이미 있는 ID예요." });
      }
    }
    await assertMeetingCapacity(tx, teamRef);
    writeNewMeeting(tx, teamId, ref, uid, { title: body.title, heldAt: body.heldAt, endAt: body.endAt, place: body.place, scheduleId: null }, now);
    return { meetingId: ref.id, updatedAt: now };
  });
}

/* ── 제목 · 장소 · 일시 ───────────────────────────────── */

export async function editMeeting(uid: Uid, teamId: string, meetingId: string, body: EditMeetingBody, now: Ms): Promise<MeetingWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    const patch: Record<string, unknown> = {};
    const fields: string[] = [];
    const data: Record<string, LogValue> = {};
    if (body.title !== undefined && body.title !== m.title) {
      patch.title = body.title;
      fields.push("title");
      data.fromTitle = m.title;
      data.toTitle = body.title;
    }
    if (body.place !== undefined && body.place !== m.place) {
      patch.place = body.place;
      fields.push("place");
    }
    const heldAt = body.heldAt ?? m.heldAt;
    if (heldAt !== m.heldAt) {
      // 시각은 회의 시작 전에만, 미래 시각으로만 (참석 기록 창을 옮겨 근거를 만들거나 없애지 못하게)
      if (now >= m.heldAt) throw apiError("CASE_WRONG_STATE", "이미 시작한 회의는 시각을 바꿀 수 없어요.");
      if (heldAt <= now) throw validationError({ heldAt: "지금보다 뒤 시각으로만 옮길 수 있어요." });
      patch.heldAt = ts(heldAt);
      patch.attendanceLockAt = ts(attendanceLockAt(heldAt));
      fields.push("heldAt");
      data.from = m.heldAt;
      data.to = heldAt;
    }
    if (body.endAt !== undefined && body.endAt !== m.endAt) {
      if (body.endAt !== null && body.endAt <= heldAt) throw validationError({ endAt: "끝 시각은 시작 시각보다 뒤여야 해요." });
      patch.endAt = ts(body.endAt);
      fields.push("endAt");
    }
    if (fields.length === 0) return { meetingId, updatedAt: m.updatedAt };
    const logId = log(tx, teamId, uid, "meeting.edit", meetingId, body.title ?? m.title, { fields: fields.join(","), ...data });
    tx.update(ctx.ref, { ...patch, updatedAt: ts(now), lastLogId: logId });
    return { meetingId, updatedAt: now };
  });
}

/* ── 참석 (E2, C1 방향 ③, 2차 검수 N2 · N5 · U4) ─────────── */

export const ATTENDANCE_TEXT = {
  notStarted: "회의가 시작된 뒤에 불참을 확인할 수 있어요.",
  tooEarly: "참석은 회의 시작 30분 전부터 표시할 수 있어요.",
  locked: "참석 기록이 잠겼어요. 회의 시작 24시간 뒤에는 바꿀 수 없어요.",
  selfOnly: "남의 참석은 본인이 표시해요. 다른 팀원에게는 '불참 확인'만 할 수 있어요.",
  presentFirst: "내 참석을 먼저 표시해 주세요. 회의에 참석한 사람만 불참을 확인할 수 있어요.",
  notConfirmed: "내가 확인한 불참이 없어요.",
} as const;

/** 본인 참석 표시: 시작 30분 전 ~ 내 잠금 시각 */
async function markSelf(ctx: MeetingCtx, tx: Transaction, teamId: string, uid: Uid, value: "present" | "absent", now: Ms) {
  const m = ctx.meeting;
  if (now < m.heldAt - SELF_MARK_LEAD_MS) throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.tooEarly);
  if (now >= personalLockAt(m, uid)) throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.locked);
  const from = selfMark(m, uid);
  if (from === value && m.attendanceMarks?.[uid]?.by === uid) return false;
  const logId = log(tx, teamId, uid, "meeting.attendance", m.id, m.title, { uid, from: m.attendance[uid] ?? null, to: value, kind: "self" });
  tx.update(
    ctx.ref,
    new FieldPath("attendance", uid),
    value,
    new FieldPath("attendanceMarks", uid),
    { by: uid, at: ts(now) },
    "updatedAt",
    ts(now),
    "lastLogId",
    logId,
  );
  return true;
}

/**
 * PUT …/attendance/{uid}
 *  - 내 것: 참석 · 불참 표시
 *  - 남의 것: value = "absent"만 = 불참 확인 (내가 "참석"을 표시했어야 함). 대상자에게 알림
 */
export async function setAttendance(
  uid: Uid,
  teamId: string,
  meetingId: string,
  targetUid: Uid,
  value: "present" | "absent",
  now: Ms,
): Promise<MeetingWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    if (!ctx.team.memberUids.includes(targetUid)) throw validationError({ uid: "지금 팀원만 기록할 수 있어요." });
    if (targetUid === uid) {
      const changed = await markSelf(ctx, tx, teamId, uid, value, now);
      return { meetingId, updatedAt: changed ? now : m.updatedAt };
    }
    if (value !== "absent") throw apiError("FORBIDDEN", ATTENDANCE_TEXT.selfOnly);
    if (now < m.heldAt) throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.notStarted);
    if (!canConfirmAbsence(m, now)) throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.locked);
    if (selfMark(m, uid) !== "present") throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.presentFirst);
    if (m.absenceConfirms?.[targetUid]?.[uid] !== undefined) return { meetingId, updatedAt: m.updatedAt };
    const logId = log(tx, teamId, uid, "meeting.attendance", meetingId, m.title, { uid: targetUid, to: "absent", kind: "confirm" });
    tx.update(ctx.ref, new FieldPath("absenceConfirms", targetUid, uid), ts(now), "updatedAt", ts(now), "lastLogId", logId);
    // 본인에게 알림: 12시간 안에 참석을 표시할 수 있다 (U4)
    const until = Math.max(personalLockAt(m, targetUid), now + SELF_CORRECTION_MS);
    notify(
      tx,
      teamId,
      [targetUid],
      {
        type: "meeting.absence_confirm",
        actorUid: uid,
        targetType: "meeting",
        targetId: meetingId,
        targetLabel: m.title,
        data: { until, untilText: formatShortDateTime(until) },
      },
      now,
    );
    return { meetingId, updatedAt: now };
  });
}

/** DELETE …/attendance/{uid} — 내가 한 불참 확인 거두기 (회의 잠금 전) */
export async function withdrawAbsenceConfirm(uid: Uid, teamId: string, meetingId: string, targetUid: Uid, now: Ms): Promise<MeetingWriteResult> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    if (m.absenceConfirms?.[targetUid]?.[uid] === undefined) throw apiError("NOT_FOUND", ATTENDANCE_TEXT.notConfirmed);
    if (!canConfirmAbsence(m, now)) throw apiError("CASE_WRONG_STATE", ATTENDANCE_TEXT.locked);
    const logId = log(tx, teamId, uid, "meeting.attendance", meetingId, m.title, { uid: targetUid, to: null, kind: "unconfirm" });
    tx.update(ctx.ref, new FieldPath("absenceConfirms", targetUid, uid), FieldValue.delete(), "updatedAt", ts(now), "lastLogId", logId);
    return { meetingId, updatedAt: now };
  });
}

/* ── 메모 (E3, C3) ────────────────────────────────────── */

export class NotesConflict extends ApiError {
  constructor(
    readonly byUid: Uid | null,
    readonly latestVersion: number,
  ) {
    super("NOTES_CONFLICT", { fields: { byUid: byUid ?? "", latestVersion: String(latestVersion) } });
  }
}

/** 회의 하나에 남기는 메모 이전 버전 수 (L3) */
export const NOTE_VERSIONS_KEEP = 30;

export async function saveNotes(uid: Uid, teamId: string, meetingId: string, notes: string, baseVersion: number, now: Ms): Promise<{ notesVersion: number }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    if (m.notesVersion !== baseVersion) {
      let byUid: Uid | null = null;
      const lastLog = await tx.get(ctx.teamRef.collection("logs").doc(m.lastLogId));
      if (lastLog.exists && lastLog.get("type") === "meeting.edit" && typeof lastLog.get("actorUid") === "string") byUid = lastLog.get("actorUid");
      throw new NotesConflict(byUid, m.notesVersion);
    }
    if (notes === m.notes) return { notesVersion: m.notesVersion };
    // 이전 내용 보관 — 누가 지워도 되살릴 수 있게 (C3). 회의당 최근 30개만 (2차 검수 L3)
    if (m.notes) {
      const old = await tx.get(ctx.ref.collection("noteVersions").orderBy("version", "desc"));
      old.docs.slice(NOTE_VERSIONS_KEEP - 1).forEach((d) => tx.delete(d.ref));
      tx.create(ctx.ref.collection("noteVersions").doc(), { notes: m.notes, version: m.notesVersion, savedAt: ts(now), replacedBy: uid });
    }
    const logId = log(tx, teamId, uid, "meeting.edit", meetingId, m.title, { fields: "notes", fromLength: m.notes.length, toLength: notes.length });
    tx.update(ctx.ref, { notes, notesVersion: baseVersion + 1, updatedAt: ts(now), lastLogId: logId });
    return { notesVersion: baseVersion + 1 };
  });
}

/* ── 결정 사항 (E4) ───────────────────────────────────── */

const DECISION_TEXT = {
  limit: `결정 사항은 회의당 ${DECISIONS_MAX}개까지예요.`,
  linked: "이미 할 일로 만든 결정 사항은 고치거나 지울 수 없어요.",
} as const;

function checkAssignee(team: Team, assigneeUid: Uid | null) {
  if (assigneeUid !== null && !team.memberUids.includes(assigneeUid)) throw validationError({ assigneeUid: "팀원만 담당으로 정할 수 있어요." });
}

export async function addDecision(uid: Uid, teamId: string, meetingId: string, body: DecisionBody, now: Ms): Promise<{ decisionId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    if (m.decisions.length >= DECISIONS_MAX) throw apiError("VALIDATION_FAILED", DECISION_TEXT.limit);
    checkAssignee(ctx.team, body.assigneeUid);
    const id = `d${randomBytes(6).toString("base64url")}`;
    const decisions = [...m.decisions, { id, text: body.text, assigneeUid: body.assigneeUid, dueAt: body.dueAt, taskId: null }];
    const logId = log(tx, teamId, uid, "meeting.edit", meetingId, m.title, { fields: "decisions", decisionId: id, action: "add", toText: body.text.slice(0, 200) });
    tx.update(ctx.ref, { decisions: decisions.map(decisionToFirestore), updatedAt: ts(now), lastLogId: logId });
    return { decisionId: id };
  });
}

export async function updateDecision(
  uid: Uid,
  teamId: string,
  meetingId: string,
  decisionId: string,
  body: DecisionBody | null,
  now: Ms,
): Promise<{ decisionId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    const target = m.decisions.find((d) => d.id === decisionId);
    if (!target) throw apiError("NOT_FOUND");
    if (target.taskId) throw new ApiError("DECISION_LINKED", { message: DECISION_TEXT.linked, fields: { taskId: target.taskId } });
    if (body) checkAssignee(ctx.team, body.assigneeUid);
    const decisions =
      body === null
        ? m.decisions.filter((d) => d.id !== decisionId)
        : m.decisions.map((d) => (d.id === decisionId ? { ...d, text: body.text, assigneeUid: body.assigneeUid, dueAt: body.dueAt } : d));
    // 무엇에서 무엇으로 (2차 검수 N8, 각 200자)
    const logData: Record<string, LogValue> = { fields: "decisions", decisionId, action: body === null ? "delete" : "edit", fromText: target.text.slice(0, 200) };
    if (body) logData.toText = body.text.slice(0, 200);
    const logId = log(tx, teamId, uid, "meeting.edit", meetingId, m.title, logData);
    tx.update(ctx.ref, { decisions: decisions.map(decisionToFirestore), updatedAt: ts(now), lastLogId: logId });
    return { decisionId };
  });
}

/** 결정 사항 → 할 일: 한 트랜잭션에서 카드 + task.create 기록 + 결정 사항에 taskId (두 사람이 동시에 눌러도 하나만) */
export async function decisionToTask(uid: Uid, teamId: string, meetingId: string, decisionId: string, order: number, now: Ms): Promise<{ taskId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const ctx = await loadMeeting(tx, uid, teamId, meetingId);
    const m = ctx.meeting;
    const target = m.decisions.find((d) => d.id === decisionId);
    if (!target) throw apiError("NOT_FOUND");
    if (target.taskId) throw new ApiError("DECISION_LINKED", { fields: { taskId: target.taskId } });
    await assertTaskCapacity(tx, ctx.teamRef);
    const assignee = target.assigneeUid && ctx.team.memberUids.includes(target.assigneeUid) ? target.assigneeUid : null;
    const taskRef = ctx.teamRef.collection("tasks").doc();
    writeNewTask(
      tx,
      teamId,
      taskRef,
      uid,
      {
        title: target.text.slice(0, 60),
        description: `${m.title}에서 정한 일이에요.`,
        assigneeUid: assignee,
        dueAt: target.dueAt,
        status: "todo",
        order,
        sourceMeetingId: m.id,
      },
      now,
    );
    const decisions = m.decisions.map((d) => (d.id === decisionId ? { ...d, taskId: taskRef.id } : d));
    tx.update(ctx.ref, { decisions: decisions.map(decisionToFirestore), updatedAt: ts(now) });
    return { taskId: taskRef.id };
  });
}
