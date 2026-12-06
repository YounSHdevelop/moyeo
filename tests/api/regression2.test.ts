// 2차 검수(docs/review/fable-review2.md) 높음 · 중간 시나리오와 U1 · U2의 서버(API) 회귀 테스트.
// 실제 Route Handler를 에뮬레이터 위에서 부른다. 시간 경과는 MOYEO_DEMO_NOW(서버 시계)로.
// 새 엔드포인트(팀장 대행 · 이의 제기 · 알림함)는 tests/api/oversight.test.ts.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { GET as eligibilityRoute } from "@/app/api/teams/[teamId]/cases/eligibility/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { PATCH as updateTeamRoute } from "@/app/api/teams/[teamId]/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { POST as createMeetingRoute } from "@/app/api/teams/[teamId]/meetings/route";
import { PUT as attendanceRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/attendance/[uid]/route";
import { PUT as notesRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/notes/route";
import { POST as addDecisionRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/decisions/route";
import { PATCH as editDecisionRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/decisions/[decisionId]/route";
import { POST as moveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/move/route";
import { PUT as assigneeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/assignee/route";
import { PUT as dueRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/due/route";
import { PATCH as editTaskRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/route";
import { POST as createTaskRoute } from "@/app/api/teams/[teamId]/tasks/route";
import { PUT as placeVoteRoute } from "@/app/api/teams/[teamId]/schedules/[scheduleId]/place-vote/route";
import { POST as createScheduleRoute } from "@/app/api/teams/[teamId]/schedules/route";
import { DAY, HOUR, endOfKstDay, kstDateKey, kstParts } from "@/domain/date";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

const pad = (n: number) => String(n).padStart(2, "0");
function setServerNow(ms: number) {
  const p = kstParts(ms);
  process.env.MOYEO_DEMO_NOW = `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
function resetServerNow() {
  delete process.env.MOYEO_DEMO_NOW;
}

type Key = "p" | "s" | "o" | "t";
const KEYS: Key[] = ["p", "s", "o", "t"];
const NAMES: Record<Key, string> = { p: "민지", s: "서준", o: "하은", t: "도윤" };
const REASON = "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.";
let seq = 0;

interface F {
  teamId: string;
  inviteCode: string;
  u: Record<Key, TestUser>;
}

/** p가 팀장. withTask면 t에게 기한이 3일 지난 수락한 일(k6) */
async function makeTeam(opts: { withTask?: boolean; dueAt?: number | null } = {}): Promise<F> {
  seq += 1;
  const list = await Promise.all(KEYS.map((k) => newUser(k)));
  const u = Object.fromEntries(KEYS.map((k, i) => [k, list[i]])) as Record<Key, TestUser>;
  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: u.p,
    body: { name: `2차 ${seq}`, course: "", dueAt: opts.dueAt ?? null, nickname: NAMES.p },
  });
  expect(created.status).toBe(201);
  const { teamId, inviteCode } = created.data;
  for (const k of KEYS.slice(1)) {
    expect((await call(joinRoute, { user: u[k], params: { code: inviteCode }, body: { nickname: NAMES[k] } })).status).toBe(201);
  }
  const now = Date.now();
  if (opts.withTask !== false) {
    await db()
      .doc(`teams/${teamId}/tasks/k6`)
      .set({
        title: "자료 조사 정리",
        description: "",
        status: "doing",
        order: 1,
        assigneeUid: u.t.uid,
        acceptance: "accepted",
        assignedBy: u.p.uid,
        assignedAt: ts(now - 10 * DAY),
        acceptedAt: ts(now - 9 * DAY),
        dueAt: ts(endOfKstDay(now - 3 * DAY)),
        links: [],
        commentCount: 0,
        archived: false,
        caseLock: null,
        sourceMeetingId: null,
        createdBy: u.p.uid,
        createdAt: ts(now - 20 * DAY),
        updatedAt: ts(now - 20 * DAY),
        completedAt: null,
        lastLogId: "seed",
      });
  }
  return { teamId, inviteCode, u };
}

type Elig = { allowed: boolean; reasonCode: string | null; evidence: Array<{ kind: string; refId: string }>; notes: string[] };
const elig = (f: F, by: TestUser) =>
  call<Elig>(eligibilityRoute, { method: "GET", user: by, params: { teamId: f.teamId }, path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}` });
const att = (f: F, by: TestUser, meetingId: string, target: TestUser, value: "present" | "absent") =>
  call(attendanceRoute, { method: "PUT", user: by, params: { teamId: f.teamId, meetingId, uid: target.uid }, body: { value } });
const meeting = (f: F, by: TestUser, title: string, heldAt: number) =>
  call<{ meetingId: string }>(createMeetingRoute, { user: by, params: { teamId: f.teamId }, body: { title, heldAt, endAt: null, place: "" } });
const inbox = async (f: F, who: TestUser) => (await db().collection(`teams/${f.teamId}/members/${who.uid}/inbox`).get()).docs.map((d) => d.data());

describe.skipIf(!EMULATOR)("API 회귀 2: 2차 검수 높음 · 중간 · U1 · U2", () => {
  beforeAll(() => resetServerNow());
  afterEach(() => resetServerNow());

  /* ── N1 ─────────────────────────────────────────────── */

  it("N1 기한 넘긴 일을 가진 채 나갔다가 다시 들어오면 담당 · 수락이 원래대로 돌아오고 근거가 남는다", async () => {
    const f = await makeTeam();
    const before = await elig(f, f.u.p);
    expect(before.data.evidence.some((e) => e.refId === "k6")).toBe(true);
    expect((await call(leaveRoute, { user: f.u.t, params: { teamId: f.teamId }, body: {} })).status).toBe(200);
    const released = (await db().doc(`teams/${f.teamId}/tasks/k6`).get()).data()!;
    expect(released.assigneeUid).toBeNull();
    expect(released.releasedFrom?.uid).toBe(f.u.t.uid);
    expect((await call(joinRoute, { user: f.u.t, params: { code: f.inviteCode }, body: { nickname: NAMES.t } })).status).toBe(201);
    const task = (await db().doc(`teams/${f.teamId}/tasks/k6`).get()).data()!;
    expect(task.assigneeUid).toBe(f.u.t.uid);
    expect(task.acceptance).toBe("accepted");
    expect(task.acceptedAt.toMillis()).toBe(released.releasedFrom.acceptedAt.toMillis());
    const after = await elig(f, f.u.p);
    expect(after.data.allowed).toBe(true);
    expect(after.data.evidence.some((e) => e.refId === "k6")).toBe(true);
  });

  it("N1 그 사이 다른 사람이 맡은 카드는 되돌리지 않는다", async () => {
    const f = await makeTeam();
    await call(leaveRoute, { user: f.u.t, params: { teamId: f.teamId }, body: {} });
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.s, params: { teamId: f.teamId, taskId: "k6" }, body: { assigneeUid: f.u.s.uid } })).status).toBe(200);
    await call(joinRoute, { user: f.u.t, params: { code: f.inviteCode }, body: { nickname: NAMES.t } });
    expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("assigneeUid")).toBe(f.u.s.uid);
  });

  /* ── N2 · N5 · U2 (회의 참석) ─────────────────────────── */

  it("N2 한 사람이 '방금 시작한 회의' 2개를 만들어 남을 불참 처리해도 24시간 뒤 근거가 되지 않는다", async () => {
    const f = await makeTeam({ withTask: false });
    const now = Date.now();
    for (const i of [1, 2]) {
      const m = await meeting(f, f.u.s, `긴급 회의 ${i}`, now - 50 * 60_000 + i * 60_000);
      expect(m.status).toBe(201);
      await att(f, f.u.s, m.data.meetingId, f.u.s, "present");
      await att(f, f.u.s, m.data.meetingId, f.u.t, "absent");
    }
    setServerNow(now + DAY + 13 * HOUR);
    const el = await elig(f, f.u.s);
    expect(el.data.evidence.filter((e) => e.kind === "meeting_absence")).toHaveLength(0);
    const pr = await call(proposeRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
    expect(pr.status).toBe(422);
  });

  it("N2 실제로 참석한(본인 표시) 2명 이상이 불참을 확인한 정상 회의 2개는 근거가 된다", async () => {
    const f = await makeTeam({ withTask: false });
    const now = Date.now();
    for (const i of [1, 2]) {
      const m = await meeting(f, f.u.p, `${i}차 회의`, now + i * HOUR);
      setServerNow(now + i * HOUR + 10 * 60_000);
      for (const k of ["p", "s", "o"] as Key[]) expect((await att(f, f.u[k], m.data.meetingId, f.u[k], "present")).status).toBe(200);
      expect((await att(f, f.u.p, m.data.meetingId, f.u.t, "absent")).status).toBe(200);
      expect((await att(f, f.u.s, m.data.meetingId, f.u.t, "absent")).status).toBe(200);
      resetServerNow();
    }
    setServerNow(now + 3 * HOUR + DAY + 13 * HOUR);
    const el = await elig(f, f.u.o);
    expect(el.data.evidence.filter((e) => e.kind === "meeting_absence")).toHaveLength(2);
  });

  it("N2 남의 참석은 '불참 확인'만 — 남을 '참석'으로 표시하면 403, 내가 참석 표시를 하기 전엔 불참 확인도 409", async () => {
    const f = await makeTeam({ withTask: false });
    const m = await meeting(f, f.u.p, "회의", Date.now() - 10 * 60_000);
    const other = await att(f, f.u.p, m.data.meetingId, f.u.t, "present");
    expect(other.status).toBe(403);
    const early = await att(f, f.u.s, m.data.meetingId, f.u.t, "absent");
    expect(early.status).toBe(409);
  });

  it("N2 본인 참석 표시는 회의 시작 30분 전부터 된다", async () => {
    const f = await makeTeam({ withTask: false });
    const m = await meeting(f, f.u.p, "회의", Date.now() + 20 * 60_000);
    expect((await att(f, f.u.o, m.data.meetingId, f.u.o, "present")).status).toBe(200);
  });

  it("N5 본인이 잠금 직전 '참석'을 눌러도 참석자 2명이 불참을 확인했으면 '다툼'으로 남는다(근거 제외 · 참고 기록에 표시)", async () => {
    const f = await makeTeam({ withTask: false });
    const now = Date.now();
    const m = await meeting(f, f.u.p, "정기 회의", now + 5 * 60_000);
    setServerNow(now + HOUR);
    for (const k of ["p", "s", "o"] as Key[]) await att(f, f.u[k], m.data.meetingId, f.u[k], "present");
    await att(f, f.u.p, m.data.meetingId, f.u.t, "absent");
    await att(f, f.u.s, m.data.meetingId, f.u.t, "absent");
    setServerNow(now + 5 * 60_000 + DAY - 2 * 60_000);
    expect((await att(f, f.u.t, m.data.meetingId, f.u.t, "present")).status).toBe(200);
    setServerNow(now + 2 * DAY);
    const el = await elig(f, f.u.p);
    expect(el.data.evidence).toHaveLength(0);
    expect(el.data.notes.some((n) => n.includes("서로 달라서"))).toBe(true);
  });

  it("U4 남이 내 불참을 확인하면 내 알림함에 남는다", async () => {
    const f = await makeTeam({ withTask: false });
    const m = await meeting(f, f.u.p, "회의", Date.now() - 10 * 60_000);
    await att(f, f.u.p, m.data.meetingId, f.u.p, "present");
    await att(f, f.u.p, m.data.meetingId, f.u.t, "absent");
    const items = await inbox(f, f.u.t);
    expect(items.some((i) => i.type === "meeting.absence_confirm")).toBe(true);
  });

  it("U2 회의가 끝난 다음 날 만든 회의록(기록용)도 만든 뒤 24시간 동안은 참석을 적을 수 있다", async () => {
    const f = await makeTeam({ withTask: false });
    const m = await meeting(f, f.u.p, "어제 회의", Date.now() - 26 * HOUR);
    expect(m.status).toBe(201);
    const snap = await db().doc(`teams/${f.teamId}/meetings/${m.data.meetingId}`).get();
    expect(snap.get("backdated")).toBe(true);
    expect((await att(f, f.u.p, m.data.meetingId, f.u.p, "present")).status).toBe(200);
  });

  /* ── N3 (늦은 완료 · 재청 대기 중 완료) ───────────────── */

  it("N3 기한이 지난 수락한 일은 결과물 링크나 결과 설명(20자 이상) 없이 완료할 수 없다", async () => {
    const f = await makeTeam();
    const params = { teamId: f.teamId, taskId: "k6" };
    const bare = await call(moveRoute, { user: f.u.t, params, body: { status: "done", order: 1 } });
    expect(bare.status).toBe(422);
    expect(bare.error?.fields?.note).toBeTruthy();
    const short = await call(moveRoute, { user: f.u.t, params, body: { status: "done", order: 1, note: "다 했어요" } });
    expect(short.status).toBe(422);
    const ok = await call(moveRoute, { user: f.u.t, params, body: { status: "done", order: 1, note: "자료 조사 정리본을 팀 드라이브 '조사' 폴더에 올렸어요." } });
    expect(ok.status).toBe(200);
    const task = (await db().doc(`teams/${f.teamId}/tasks/k6`).get()).data()!;
    expect(task.completionNote).toContain("드라이브");
  });

  it("N3 재청 대기 중인 경고의 근거 카드는 결과물 링크 없이 완료할 수 없다(설명만으로는 안 됨)", async () => {
    const f = await makeTeam();
    expect((await call(proposeRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } })).status).toBe(201);
    const r = await call(moveRoute, {
      user: f.u.t,
      params: { teamId: f.teamId, taskId: "k6" },
      body: { status: "done", order: 1, note: "자료 조사 정리본을 팀 드라이브 '조사' 폴더에 올렸어요." },
    });
    expect(r.status).toBe(409);
  });

  /* ── N4 (남의 마감) ───────────────────────────────────── */

  it("N4 담당자 · 팀장이 아닌 팀원은 남의 카드 마감을 늦추거나 없앨 수 없다", async () => {
    const f = await makeTeam();
    const r = await call(dueRoute, { method: "PUT", user: f.u.o, params: { teamId: f.teamId, taskId: "k6" }, body: { dueAt: null } });
    expect(r.status).toBe(403);
    const el = await elig(f, f.u.p);
    expect(el.data.allowed).toBe(true);
  });

  it("N4 이미 지난 마감은 팀장만 사유와 함께 바꿀 수 있고, 담당자에게 알림이 간다", async () => {
    const f = await makeTeam();
    const params = { teamId: f.teamId, taskId: "k6" };
    const next = endOfKstDay(Date.now() + 2 * DAY);
    const noReason = await call(dueRoute, { method: "PUT", user: f.u.p, params, body: { dueAt: next } });
    expect(noReason.status).toBe(422);
    const ok = await call(dueRoute, { method: "PUT", user: f.u.p, params, body: { dueAt: next, reason: "도윤님이 입원해서 이틀 연장해요" } });
    expect(ok.status).toBe(200);
    const items = await inbox(f, f.u.t);
    expect(items.some((i) => i.type === "task.due_change")).toBe(true);
  });

  it("N4 수락 대기 카드도 담당자 · 팀장이 아닌 팀원은 마감을 바꿀 수 없다", async () => {
    const f = await makeTeam({ withTask: false });
    const c = await call<{ taskId: string }>(createTaskRoute, {
      user: f.u.p,
      params: { teamId: f.teamId },
      body: { title: "발표 대본", assigneeUid: f.u.t.uid, dueAt: endOfKstDay(Date.now() + 5 * DAY), order: 1 },
    });
    const r = await call(dueRoute, { method: "PUT", user: f.u.o, params: { teamId: f.teamId, taskId: c.data.taskId }, body: { dueAt: endOfKstDay(Date.now() + 9 * DAY) } });
    expect(r.status).toBe(403);
  });

  /* ── N6 (발표일 당기기) ──────────────────────────────── */

  it("N6 발표일을 당겨도 최근 7일 안에 있던 가장 늦은 발표일로 '3일 전'을 판정한다", async () => {
    const now = Date.now();
    const f = await makeTeam({ dueAt: endOfKstDay(now + 30 * DAY) });
    const pulled = await call(updateTeamRoute, { method: "PATCH", user: f.u.p, params: { teamId: f.teamId }, body: { dueAt: endOfKstDay(now + 3 * DAY) } });
    expect(pulled.status).toBe(200);
    setServerNow(now + 25 * HOUR);
    const p = await call(proposeRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
    expect(p.status).toBe(201);
  });

  /* ── N7 (수락 없이 · 담당 없이 완료) ─────────────────── */

  it("N7 수락 대기인 본인이 완료하면 수락한 것으로, 담당 없는 카드를 완료하면 완료한 사람이 담당이 된다", async () => {
    const f = await makeTeam({ withTask: false });
    const due = endOfKstDay(Date.now() + 5 * DAY);
    const a = await call<{ taskId: string }>(createTaskRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { title: "배정된 일", assigneeUid: f.u.o.uid, dueAt: due, order: 1 } });
    expect((await call(moveRoute, { user: f.u.o, params: { teamId: f.teamId, taskId: a.data.taskId }, body: { status: "done", order: 1 } })).status).toBe(200);
    const ta = (await db().doc(`teams/${f.teamId}/tasks/${a.data.taskId}`).get()).data()!;
    expect(ta.completedBy).toBe(f.u.o.uid);
    expect(ta.acceptance).toBe("accepted");

    const b = await call<{ taskId: string }>(createTaskRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { title: "담당 없는 일", assigneeUid: null, dueAt: due, order: 2 } });
    expect((await call(moveRoute, { user: f.u.s, params: { teamId: f.teamId, taskId: b.data.taskId }, body: { status: "done", order: 1 } })).status).toBe(200);
    const tb = (await db().doc(`teams/${f.teamId}/tasks/${b.data.taskId}`).get()).data()!;
    expect(tb.assigneeUid).toBe(f.u.s.uid);
    expect(tb.acceptance).toBe("self");
    expect(tb.completedBy).toBe(f.u.s.uid);
  });

  /* ── N8 (무엇에서 무엇으로) · L3 ──────────────────────── */

  it("N8 설명 · 결정 사항 변경 기록에 이전 · 새 내용이 남는다", async () => {
    const f = await makeTeam();
    await call(editTaskRoute, { method: "PATCH", user: f.u.p, params: { teamId: f.teamId, taskId: "k6" }, body: { description: "비슷한 서비스 5개" } });
    await call(editTaskRoute, { method: "PATCH", user: f.u.p, params: { teamId: f.teamId, taskId: "k6" }, body: { description: "비슷한 서비스 3개" } });
    const t = await db().doc(`teams/${f.teamId}/tasks/k6`).get();
    const tlog = (await db().doc(`teams/${f.teamId}/logs/${t.get("lastLogId")}`).get()).data()!;
    expect(tlog.data).toMatchObject({ fromDescription: "비슷한 서비스 5개", toDescription: "비슷한 서비스 3개" });

    const m = await meeting(f, f.u.p, "회의", Date.now() - 10 * 60_000);
    const mp = { teamId: f.teamId, meetingId: m.data.meetingId };
    const d = await call<{ decisionId: string }>(addDecisionRoute, { user: f.u.p, params: mp, body: { text: "발표는 도윤" } });
    await call(editDecisionRoute, { method: "PATCH", user: f.u.s, params: { ...mp, decisionId: d.data.decisionId }, body: { text: "발표는 하은" } });
    const md = await db().doc(`teams/${f.teamId}/meetings/${m.data.meetingId}`).get();
    const mlog = (await db().doc(`teams/${f.teamId}/logs/${md.get("lastLogId")}`).get()).data()!;
    expect(mlog.data).toMatchObject({ fromText: "발표는 도윤", toText: "발표는 하은" });
  });

  it("L3 회의 메모 이전 버전은 최근 30개만 남는다", async () => {
    const f = await makeTeam({ withTask: false });
    const m = await meeting(f, f.u.p, "회의", Date.now() - 10 * 60_000);
    const mp = { teamId: f.teamId, meetingId: m.data.meetingId };
    for (let v = 0; v < 34; v += 1) {
      expect((await call(notesRoute, { method: "PUT", user: f.u.p, params: mp, body: { notes: `메모 ${v}`, baseVersion: v } })).status).toBe(200);
    }
    const versions = await db().collection(`teams/${f.teamId}/meetings/${m.data.meetingId}/noteVersions`).get();
    expect(versions.size).toBeLessThanOrEqual(30);
    expect(versions.docs.map((x) => x.get("notes"))).toContain("메모 32");
  }, 60_000);

  /* ── 낮음 ─────────────────────────────────────────────── */

  it("L1 장소 투표 연결의 voteId에 '/'가 있으면 500이 아니라 422", async () => {
    const f = await makeTeam({ withTask: false });
    const days = Array.from({ length: 7 }, (_, i) => kstDateKey(Date.now() + (i + 2) * DAY));
    const s = await call<{ scheduleId: string }>(createScheduleRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { title: "회의 시간", days, startHour: 9, endHour: 18 } });
    const r = await call(placeVoteRoute, { method: "PUT", user: f.u.p, params: { teamId: f.teamId, scheduleId: s.data.scheduleId }, body: { voteId: "a/b" } });
    expect(r.status).toBe(422);
  });

  it("L4 할 일을 만들자마자 완료로 둘 수 없다", async () => {
    const f = await makeTeam({ withTask: false });
    const r = await call(createTaskRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { title: "부풀리기", assigneeUid: f.u.s.uid, status: "done", order: 1 } });
    expect(r.status).toBe(422);
  });
});
