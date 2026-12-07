// 회의 · 일정 · 공지 API (보안 리뷰 뒤 브라우저 직접 쓰기 → 서버). 예전 규칙 테스트(tests/rules/meetings · taskService)의 기능 확인을 옮겼다.
import { afterEach, describe, expect, it } from "vitest";
import { PUT as attendanceRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/attendance/[uid]/route";
import { DELETE as deleteDecisionRoute, PATCH as editDecisionRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/decisions/[decisionId]/route";
import { POST as decisionTaskRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/decisions/[decisionId]/task/route";
import { POST as addDecisionRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/decisions/route";
import { PUT as notesRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/notes/route";
import { PATCH as editMeetingRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/route";
import { POST as createMeetingRoute } from "@/app/api/teams/[teamId]/meetings/route";
import { DELETE as clearNoticeRoute, PUT as noticeRoute } from "@/app/api/teams/[teamId]/notice/route";
import { POST as confirmRoute } from "@/app/api/teams/[teamId]/schedules/[scheduleId]/confirm/route";
import { PUT as placeVoteRoute } from "@/app/api/teams/[teamId]/schedules/[scheduleId]/place-vote/route";
import { PUT as slotsRoute } from "@/app/api/teams/[teamId]/schedules/[scheduleId]/responses/me/route";
import { POST as createScheduleRoute } from "@/app/api/teams/[teamId]/schedules/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { DAY, HOUR, kstDateKey } from "@/domain/date";
import { meetingSchema } from "@/domain/schemas";
import type { Meeting } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, type TestUser } from "./helpers";
import { makeTeam, resetServerNow, setServerNow, type TeamFixture } from "./team-fixture";

async function readMeeting(f: TeamFixture, id: string): Promise<Meeting> {
  const s = await db().doc(`teams/${f.teamId}/meetings/${id}`).get();
  return meetingSchema.parse(normalizeTimestamps({ id: s.id, ...s.data() }));
}
const mk = (f: TeamFixture, by: TestUser, body: Record<string, unknown>) =>
  call<{ meetingId: string }>(createMeetingRoute, { user: by, params: { teamId: f.teamId }, body: { title: "2차 회의", place: "", endAt: null, ...body } });
const mp = (f: TeamFixture, meetingId: string, extra: Record<string, string> = {}) => ({ teamId: f.teamId, meetingId, ...extra });
const mark = (f: TeamFixture, by: TestUser, meetingId: string, uid: string, value: "present" | "absent") =>
  call(attendanceRoute, { method: "PUT", user: by, params: mp(f, meetingId, { uid }), body: { value } });

describe.skipIf(!EMULATOR)("회의 API", () => {
  afterEach(() => resetServerNow());

  it("만들기: 잠금 = 시작 + 24시간, meeting.create 기록. 1시간 넘게 지난 시각이면 기록용(backdated) (C1)", async () => {
    const f = await makeTeam();
    const now = Date.now();
    const a = await mk(f, f.u.minji, { id: "mA", heldAt: now + DAY });
    expect(a.status).toBe(201);
    const m = await readMeeting(f, "mA");
    expect(m.attendanceLockAt).toBe(now + 2 * DAY);
    expect(m.backdated).toBe(false);
    const log = (await db().doc(`teams/${f.teamId}/logs/${m.lastLogId}`).get()).data();
    expect(log).toMatchObject({ type: "meeting.create", actorUid: f.u.minji.uid, targetId: "mA" });
    const old = await mk(f, f.u.seojun, { heldAt: now - DAY + 60_000 });
    expect((await readMeeting(f, old.data.meetingId)).backdated).toBe(true);
    const recent = await mk(f, f.u.seojun, { heldAt: now - 30 * 60_000 });
    expect((await readMeeting(f, recent.data.meetingId)).backdated).toBe(false);
  });

  it("참석: 본인은 시작 30분 전 ~ 잠금, 남은 불참 확인만(시작 ~ 잠금), 지금 팀원만, 누가 언제 · 기록", async () => {
    const f = await makeTeam();
    const now = Date.now();
    const id = (await mk(f, f.u.minji, { heldAt: now + HOUR })).data.meetingId;
    expect((await mark(f, f.u.minji, id, f.u.minji.uid, "present")).status).toBe(409); // 시작 1시간 전
    expect((await mark(f, f.u.minji, id, f.u.doyun.uid, "present")).status).toBe(403); // 남을 참석으로는 못 적음
    setServerNow(now + 2 * HOUR);
    expect((await mark(f, f.u.minji, id, f.u.minji.uid, "present")).status).toBe(200);
    expect((await mark(f, f.u.minji, id, f.u.doyun.uid, "absent")).status).toBe(200);
    const m = await readMeeting(f, id);
    expect(m.attendance[f.u.doyun.uid]).toBeUndefined();
    expect(m.attendanceMarks?.[f.u.minji.uid]?.by).toBe(f.u.minji.uid);
    expect(m.absenceConfirms?.[f.u.doyun.uid]?.[f.u.minji.uid]).toBeTypeOf("number");
    const log = (await db().doc(`teams/${f.teamId}/logs/${m.lastLogId}`).get()).data();
    expect(log).toMatchObject({ type: "meeting.attendance", data: { uid: f.u.doyun.uid, to: "absent", kind: "confirm" } });
    expect((await mark(f, f.u.minji, id, "not-a-member", "present")).status).toBe(422);
    setServerNow(now + HOUR + DAY + 60_000); // 잠금 뒤
    expect((await mark(f, f.u.seojun, id, f.u.seojun.uid, "present")).status).toBe(409);
  });

  it("C1 방향 ③: 남이 잠금 직전에 내 참석을 바꾸면 12시간 동안 나만 고칠 수 있고, 그동안 남은 못 바꾼다", async () => {
    const f = await makeTeam();
    const now = Date.now();
    const id = (await mk(f, f.u.minji, { heldAt: now + HOUR })).data.meetingId;
    setServerNow(now + HOUR + DAY - 2 * 60_000); // 잠금 2분 전
    expect((await mark(f, f.u.seojun, id, f.u.seojun.uid, "present")).status).toBe(200);
    expect((await mark(f, f.u.seojun, id, f.u.doyun.uid, "absent")).status).toBe(200);
    setServerNow(now + HOUR + DAY + 2 * HOUR); // 잠금 뒤 2시간
    expect((await mark(f, f.u.haeun, id, f.u.haeun.uid, "present")).status).toBe(409); // 다른 사람은 잠김
    expect((await mark(f, f.u.doyun, id, f.u.doyun.uid, "present")).status).toBe(200); // 본인은 12시간 안에 표시
    expect((await readMeeting(f, id)).attendance[f.u.doyun.uid]).toBe("present");
    setServerNow(now + HOUR + DAY + 13 * HOUR); // 확인 + 12시간이 지나면 본인도 잠김
    expect((await mark(f, f.u.doyun, id, f.u.doyun.uid, "absent")).status).toBe(409);
  });

  it("시각 변경은 시작 전 · 미래로만 (잠금도 함께), 기록 from/to", async () => {
    const f = await makeTeam();
    const now = Date.now();
    const id = (await mk(f, f.u.minji, { heldAt: now + DAY })).data.meetingId;
    expect((await call(editMeetingRoute, { method: "PATCH", user: f.u.seojun, params: mp(f, id), body: { heldAt: now + 2 * DAY } })).status).toBe(200);
    const m = await readMeeting(f, id);
    expect(m.attendanceLockAt).toBe(now + 3 * DAY);
    expect((await db().doc(`teams/${f.teamId}/logs/${m.lastLogId}`).get()).data()).toMatchObject({ type: "meeting.edit", data: { from: now + DAY, to: now + 2 * DAY } });
    expect((await call(editMeetingRoute, { method: "PATCH", user: f.u.seojun, params: mp(f, id), body: { heldAt: now - HOUR } })).status).toBe(422);
    setServerNow(now + 2 * DAY + HOUR);
    expect((await call(editMeetingRoute, { method: "PATCH", user: f.u.seojun, params: mp(f, id), body: { heldAt: now + 5 * DAY } })).status).toBe(409);
  });

  it("메모: 읽은 버전 + 1로 저장, 이전 내용 보관 · 기록, 남이 먼저 저장했으면 409 NOTES_CONFLICT(누가)", async () => {
    const f = await makeTeam();
    const id = (await mk(f, f.u.minji, { heldAt: Date.now() - HOUR })).data.meetingId;
    const save = (by: TestUser, notes: string, baseVersion: number) =>
      call<{ notesVersion: number }>(notesRoute, { method: "PUT", user: by, params: mp(f, id), body: { notes, baseVersion } });
    expect((await save(f.u.minji, "발표 순서", 0)).data.notesVersion).toBe(1);
    expect((await save(f.u.seojun, "발표 순서 + 역할", 1)).data.notesVersion).toBe(2);
    const conflict = await save(f.u.haeun, "덮어쓰기", 1);
    expect(conflict.status).toBe(409);
    expect(conflict.error?.code).toBe("NOTES_CONFLICT");
    expect(conflict.error?.fields).toMatchObject({ byUid: f.u.seojun.uid, latestVersion: "2" });
    const versions = await db().collection(`teams/${f.teamId}/meetings/${id}/noteVersions`).get();
    expect(versions.docs.map((d) => d.get("notes"))).toContain("발표 순서");
  });

  it("결정 사항: 추가 · 고치기 · 지우기, 할 일로 만들기는 한 번만(DECISION_LINKED), 나간 담당은 담당 없음", async () => {
    const f = await makeTeam();
    const id = (await mk(f, f.u.minji, { heldAt: Date.now() - HOUR })).data.meetingId;
    const add = (body: Record<string, unknown>) =>
      call<{ decisionId: string }>(addDecisionRoute, { user: f.u.minji, params: mp(f, id), body: { assigneeUid: null, dueAt: null, ...body } });
    const d1 = (await add({ text: "자료는 금요일까지", assigneeUid: f.u.doyun.uid })).data.decisionId;
    const d2 = (await add({ text: "지울 줄" })).data.decisionId;
    expect((await call(editDecisionRoute, { method: "PATCH", user: f.u.seojun, params: mp(f, id, { decisionId: d1 }), body: { text: "자료는 목요일까지", assigneeUid: f.u.doyun.uid, dueAt: null } })).status).toBe(200);
    expect((await call(deleteDecisionRoute, { method: "DELETE", user: f.u.seojun, params: mp(f, id, { decisionId: d2 }) })).status).toBe(200);
    // 담당자가 나가면 담당 없음으로 만든다
    await call(leaveRoute, { user: f.u.doyun, params: { teamId: f.teamId }, body: {} });
    const t = await call<{ taskId: string }>(decisionTaskRoute, { user: f.u.seojun, params: mp(f, id, { decisionId: d1 }), body: { order: 3 } });
    expect(t.status).toBe(201);
    const task = (await db().doc(`teams/${f.teamId}/tasks/${t.data.taskId}`).get()).data();
    expect(task).toMatchObject({ title: "자료는 목요일까지", assigneeUid: null, sourceMeetingId: id });
    const again = await call(decisionTaskRoute, { user: f.u.haeun, params: mp(f, id, { decisionId: d1 }), body: { order: 4 } });
    expect(again.status).toBe(409);
    expect(again.error?.code).toBe("DECISION_LINKED");
    expect(again.error?.fields?.taskId).toBe(t.data.taskId);
    expect((await call(editDecisionRoute, { method: "PATCH", user: f.u.seojun, params: mp(f, id, { decisionId: d1 }), body: { text: "x" } })).status).toBe(409);
    expect((await readMeeting(f, id)).decisions).toHaveLength(1);
  });
});

describe.skipIf(!EMULATOR)("일정 · 공지 API", () => {
  const days = Array.from({ length: 7 }, (_, i) => kstDateKey(Date.now() + (i + 1) * DAY));
  const mkSchedule = (f: TeamFixture, by: TestUser) =>
    call<{ scheduleId: string }>(createScheduleRoute, {
      user: by,
      params: { teamId: f.teamId },
      body: { title: "3차 회의 시간", days, startHour: 9, endHour: 22, closesAt: Date.now() + 3 * DAY },
    });

  it("만들기(기록) · 내 가능한 시간은 격자 안 칸만 · 확정하면 회의 + 기록 2개, 확정 뒤 응답 거부", async () => {
    const f = await makeTeam();
    const s = await mkSchedule(f, f.u.seojun);
    expect(s.status).toBe(201);
    const sp = { teamId: f.teamId, scheduleId: s.data.scheduleId };
    expect((await call(slotsRoute, { method: "PUT", user: f.u.haeun, params: sp, body: { slots: [`${days[1]}T15`, `${days[1]}T16`], none: false } })).status).toBe(200);
    const resp = (await db().doc(`teams/${f.teamId}/schedules/${sp.scheduleId}/responses/${f.u.haeun.uid}`).get()).data();
    expect(resp).toMatchObject({ uid: f.u.haeun.uid, slots: [`${days[1]}T15`, `${days[1]}T16`], none: false });
    expect((await call(slotsRoute, { method: "PUT", user: f.u.haeun, params: sp, body: { slots: [`${days[1]}T03`], none: false } })).status).toBe(422);
    const c = await call<{ meetingId: string }>(confirmRoute, { user: f.u.minji, params: sp, body: { date: days[1], startHour: 15, endHour: 17, meetingTitle: "3차 회의", place: "" } });
    expect(c.status).toBe(201);
    const meeting = (await db().doc(`teams/${f.teamId}/meetings/${c.data.meetingId}`).get()).data();
    expect(meeting).toMatchObject({ title: "3차 회의", scheduleId: sp.scheduleId, backdated: false });
    const logs = await db().collection(`teams/${f.teamId}/logs`).where("type", "in", ["schedule.confirm", "meeting.create"]).get();
    expect(logs.size).toBe(2);
    expect((await call(slotsRoute, { method: "PUT", user: f.u.haeun, params: sp, body: { slots: [], none: true } })).status).toBe(409);
    expect((await call(confirmRoute, { user: f.u.minji, params: sp, body: { date: days[2], startHour: 15, endHour: 17, meetingTitle: "x", place: "" } })).status).toBe(409);
  });

  it("확정은 팀장만: 팀원 확정 거부(403, 회의 안 생김) · 팀장 확정 성공", async () => {
    const f = await makeTeam();
    const s = await mkSchedule(f, f.u.seojun);
    const sp = { teamId: f.teamId, scheduleId: s.data.scheduleId };
    const body = { date: days[1], startHour: 15, endHour: 17, meetingTitle: "3차 회의", place: "" };
    const denied = await call(confirmRoute, { user: f.u.doyun, params: sp, body });
    expect(denied.status).toBe(403);
    expect(denied.error?.code).toBe("FORBIDDEN");
    expect(denied.error?.message).toBe("팀장만 확정할 수 있어요.");
    expect((await db().doc(`teams/${f.teamId}/schedules/${sp.scheduleId}`).get()).data()?.status).toBe("open");
    expect((await db().collection(`teams/${f.teamId}/meetings`).get()).size).toBe(0);
    const okRes = await call<{ meetingId: string }>(confirmRoute, { user: f.u.minji, params: sp, body });
    expect(okRes.status).toBe(201);
    expect((await db().doc(`teams/${f.teamId}/schedules/${sp.scheduleId}`).get()).data()).toMatchObject({ status: "confirmed", confirmed: { byUid: f.u.minji.uid } });
  });

  it("장소 투표 연결은 한 번만, 그 팀의 투표만", async () => {
    const f = await makeTeam();
    const s = await mkSchedule(f, f.u.seojun);
    const sp = { teamId: f.teamId, scheduleId: s.data.scheduleId };
    expect((await call(placeVoteRoute, { method: "PUT", user: f.u.minji, params: sp, body: { voteId: "nope" } })).status).toBe(422);
    await db().doc(`teams/${f.teamId}/votes/vx`).set({ title: "장소" });
    await db().doc(`teams/${f.teamId}/votes/vy`).set({ title: "장소2" });
    expect((await call(placeVoteRoute, { method: "PUT", user: f.u.minji, params: sp, body: { voteId: "vx" } })).status).toBe(200);
    expect((await call(placeVoteRoute, { method: "PUT", user: f.u.minji, params: sp, body: { voteId: "vy" } })).status).toBe(409);
  });

  it("공지: 걸기(읽음은 나만) · 바꾸기 · 내리기, 기록 notice.set · notice.clear", async () => {
    const f = await makeTeam();
    expect((await call(noticeRoute, { method: "PUT", user: f.u.haeun, params: { teamId: f.teamId }, body: { text: "금요일까지 올려 주세요" } })).status).toBe(200);
    const team = (await db().doc(`teams/${f.teamId}`).get()).data();
    expect(team?.pinnedNotice).toMatchObject({ text: "금요일까지 올려 주세요", byUid: f.u.haeun.uid, readBy: [f.u.haeun.uid] });
    expect((await call(noticeRoute, { method: "PUT", user: f.u.haeun, params: { teamId: f.teamId }, body: { text: "가".repeat(201) } })).status).toBe(422);
    expect((await call(clearNoticeRoute, { method: "DELETE", user: f.u.minji, params: { teamId: f.teamId } })).status).toBe(200);
    expect((await db().doc(`teams/${f.teamId}`).get()).get("pinnedNotice")).toBeNull();
    const types = (await db().collection(`teams/${f.teamId}/logs`).get()).docs.map((d) => d.get("type"));
    expect(types).toEqual(expect.arrayContaining(["notice.set", "notice.clear"]));
  });
});
