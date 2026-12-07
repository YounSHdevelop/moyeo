import "server-only";
// 일정 · 고정 공지 서버 로직 (보안 리뷰 C3 반영 — 예전에는 브라우저가 Firestore에 직접 썼다).
// 일정 확정은 회의를 만들고(회의는 경고 근거가 된다), 공지는 팀 화면 맨 위에 걸리므로 서버가 기록과 함께 쓴다.
import type { DocumentReference } from "firebase-admin/firestore";
import { blockTimes, defaultScheduleClosesAt, gridSlotKeys } from "@/domain/schedule";
import { scheduleSchema, type ConfirmScheduleBody, type CreateScheduleBody } from "@/domain/schemas";
import type { Ms, Schedule, Uid } from "@/domain/types";
import { adminDb } from "./admin";
import { assertTeamActive, requireMember } from "./auth";
import { readDoc, ts } from "./docs";
import { apiError, validationError } from "./http";
import { appendLog } from "./logs";
import { assertMeetingCapacity, writeNewMeeting } from "./meetings";

export const SCHEDULE_LIMIT = 100;

const schedulesOf = (teamRef: DocumentReference) => teamRef.collection("schedules");

/* ── 만들기 ───────────────────────────────────────────── */

export async function createSchedule(uid: Uid, teamId: string, body: CreateScheduleBody, now: Ms): Promise<{ scheduleId: string }> {
  if (new Set(body.days).size !== body.days.length) throw validationError({ days: "같은 날짜가 두 번 들어 있어요." });
  const closesAt = body.closesAt ?? defaultScheduleClosesAt(body.days, now);
  if (closesAt <= now) throw validationError({ closesAt: "입력 마감은 지금보다 뒤여야 해요." });
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    assertTeamActive(team);
    const count = await tx.get(schedulesOf(teamRef).select());
    if (count.size >= SCHEDULE_LIMIT) throw apiError("VALIDATION_FAILED", `한 팀에 일정은 ${SCHEDULE_LIMIT}개까지예요.`);
    const ref = schedulesOf(teamRef).doc();
    const logId = appendLog(tx, teamId, {
      type: "schedule.create",
      actorUid: uid,
      targetType: "schedule",
      targetId: ref.id,
      targetLabel: body.title.slice(0, 100),
      data: { days: body.days.length },
    });
    tx.create(ref, {
      title: body.title,
      days: body.days,
      startHour: body.startHour,
      endHour: body.endHour,
      closesAt: ts(closesAt),
      status: "open",
      confirmed: null,
      placeVoteId: null,
      createdBy: uid,
      createdAt: ts(now),
      lastLogId: logId,
    });
    return { scheduleId: ref.id };
  });
}

async function loadOpenSchedule(tx: FirebaseFirestore.Transaction, uid: Uid, teamId: string, scheduleId: string) {
  const { team, teamRef } = await requireMember(teamId, uid, tx);
  assertTeamActive(team);
  const ref = schedulesOf(teamRef).doc(scheduleId);
  const schedule = await readDoc(ref, scheduleSchema, tx);
  if (!schedule) throw apiError("NOT_FOUND");
  return { team, teamRef, ref, schedule };
}

function assertOpen(s: Schedule) {
  if (s.status !== "open") throw apiError("CASE_WRONG_STATE", "이미 확정된 일정이에요.");
}

/* ── 내 가능한 시간 ───────────────────────────────────── */

export async function saveMySlots(uid: Uid, teamId: string, scheduleId: string, slots: string[], none: boolean, now: Ms): Promise<{ updatedAt: Ms }> {
  return adminDb().runTransaction(async (tx) => {
    const { ref, schedule } = await loadOpenSchedule(tx, uid, teamId, scheduleId);
    assertOpen(schedule);
    const grid = new Set(gridSlotKeys(schedule));
    const clean = none ? [] : [...new Set(slots)].sort();
    if (clean.some((k) => !grid.has(k))) throw validationError({ slots: "이 일정에 없는 칸이 들어 있어요." });
    tx.set(ref.collection("responses").doc(uid), { uid, slots: clean, none, updatedAt: ts(now) });
    return { updatedAt: now };
  });
}

/* ── 확정 → 회의 (D3) ─────────────────────────────────── */

export async function confirmSchedule(uid: Uid, teamId: string, scheduleId: string, body: ConfirmScheduleBody, now: Ms): Promise<{ scheduleId: string; meetingId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef, ref, schedule } = await loadOpenSchedule(tx, uid, teamId, scheduleId);
    // 확정은 팀장만 (3.2 D3)
    if (team.leaderUid !== uid) throw apiError("FORBIDDEN", "팀장만 확정할 수 있어요.");
    assertOpen(schedule);
    if (!schedule.days.includes(body.date)) throw validationError({ date: "이 일정에 없는 날짜예요." });
    if (body.startHour < schedule.startHour || body.endHour > schedule.endHour) throw validationError({ startHour: "이 일정의 시간 범위 밖이에요." });
    const times = blockTimes(body);
    if (!times) throw validationError({ date: "날짜 형식이 맞지 않아요." });
    await assertMeetingCapacity(tx, teamRef);
    const meetingRef = teamRef.collection("meetings").doc();
    const logId = appendLog(tx, teamId, {
      type: "schedule.confirm",
      actorUid: uid,
      targetType: "schedule",
      targetId: scheduleId,
      targetLabel: schedule.title.slice(0, 100),
      data: { date: body.date, startHour: body.startHour, endHour: body.endHour, meetingId: meetingRef.id },
    });
    tx.update(ref, {
      status: "confirmed",
      confirmed: { date: body.date, startHour: body.startHour, endHour: body.endHour, meetingId: meetingRef.id, byUid: uid, at: ts(now) },
      lastLogId: logId,
    });
    writeNewMeeting(tx, teamId, meetingRef, uid, { title: body.meetingTitle, heldAt: times.startMs, endAt: times.endMs, place: body.place, scheduleId }, now);
    return { scheduleId, meetingId: meetingRef.id };
  });
}

/** 장소 투표 연결 (일정마다 한 번만, 그 팀의 투표만) */
export async function linkPlaceVote(uid: Uid, teamId: string, scheduleId: string, voteId: string): Promise<{ scheduleId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const { teamRef, ref, schedule } = await loadOpenSchedule(tx, uid, teamId, scheduleId);
    const vote = await tx.get(teamRef.collection("votes").doc(voteId));
    if (!vote.exists) throw validationError({ voteId: "없는 투표예요." });
    if (schedule.placeVoteId === voteId) return { scheduleId };
    if (schedule.placeVoteId !== null) throw apiError("CASE_WRONG_STATE", "이미 장소 투표가 연결돼 있어요.");
    tx.update(ref, { placeVoteId: voteId });
    return { scheduleId };
  });
}

/* ── 고정 공지 ────────────────────────────────────────── */

export async function setPinnedNotice(uid: Uid, teamId: string, text: string | null, now: Ms): Promise<{ pinned: boolean }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    assertTeamActive(team);
    if (text === null) {
      if (team.pinnedNotice === null) return { pinned: false };
      appendLog(tx, teamId, { type: "notice.clear", actorUid: uid, targetType: "team", targetId: teamId, targetLabel: team.name.slice(0, 100), data: {} });
      tx.update(teamRef, { pinnedNotice: null });
      return { pinned: false };
    }
    appendLog(tx, teamId, {
      type: "notice.set",
      actorUid: uid,
      targetType: "team",
      targetId: teamId,
      targetLabel: team.name.slice(0, 100),
      data: { length: text.length, replaced: team.pinnedNotice !== null },
    });
    tx.update(teamRef, { pinnedNotice: { text, byUid: uid, at: ts(now), readBy: [uid] } });
    return { pinned: true };
  });
}
