// 2차 검수 새 엔드포인트: 팀장 대행(U1 · N3) · 이의 제기 2인 합의(N3) · 불참 확인 거두기 · 알림함 · 추방 비밀값(L2)
import { afterEach, describe, expect, it } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { GET as eligibilityRoute } from "@/app/api/teams/[teamId]/cases/eligibility/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { POST as createMeetingRoute } from "@/app/api/teams/[teamId]/meetings/route";
import { DELETE as unconfirmRoute, PUT as attendanceRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/attendance/[uid]/route";
import { POST as leaderRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/leader-action/route";
import { DELETE as withdrawDisputeRoute, POST as disputeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/dispute/route";
import { POST as agreeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/dispute/agree/route";
import { POST as moveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/move/route";
import { DAY, endOfKstDay } from "@/domain/date";
import { assertHashReady } from "@/server/hash";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

type Key = "p" | "s" | "o" | "t";
const KEYS: Key[] = ["p", "s", "o", "t"];
const NAMES: Record<Key, string> = { p: "민지", s: "서준", o: "하은", t: "도윤" };
const REASON = "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.";
let seq = 0;

interface F {
  teamId: string;
  u: Record<Key, TestUser>;
}

async function makeTeam(): Promise<F> {
  seq += 1;
  const list = await Promise.all(KEYS.map((k) => newUser(k)));
  const u = Object.fromEntries(KEYS.map((k, i) => [k, list[i]])) as Record<Key, TestUser>;
  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, { user: u.p, body: { name: `대행 ${seq}`, course: "", dueAt: null, nickname: NAMES.p } });
  for (const k of KEYS.slice(1)) await call(joinRoute, { user: u[k], params: { code: created.data.inviteCode }, body: { nickname: NAMES[k] } });
  const now = Date.now();
  const card = (over: Record<string, unknown>) => ({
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
    ...over,
  });
  await db().doc(`teams/${created.data.teamId}/tasks/k6`).set(card({}));
  // 하은이 맡은 아직 기한 전인 일
  await db().doc(`teams/${created.data.teamId}/tasks/k7`).set(card({ title: "발표 자료", assigneeUid: u.o.uid, dueAt: ts(endOfKstDay(now + 5 * DAY)) }));
  return { teamId: created.data.teamId, u };
}

const inbox = async (f: F, who: TestUser) => (await db().collection(`teams/${f.teamId}/members/${who.uid}/inbox`).get()).docs.map((d) => d.data());
const task = async (f: F, id: string) => (await db().doc(`teams/${f.teamId}/tasks/${id}`).get()).data()!;
const lead = (f: F, by: TestUser, taskId: string, body: Record<string, unknown>) => call(leaderRoute, { user: by, params: { teamId: f.teamId, taskId }, body });

describe.skipIf(!EMULATOR)("2차 검수: 팀장 대행 · 이의 제기 · 알림함", () => {
  afterEach(() => {
    delete process.env.MOYEO_DEMO_NOW;
  });

  it("U1 팀장은 사유를 적고 연락 안 되는 팀원의 카드를 넘겨받는다 — 기록 · 알림, 근거는 원래 담당자에게 남는다", async () => {
    const f = await makeTeam();
    expect((await lead(f, f.u.s, "k6", { action: "reassign", reason: "연락이 안 돼서요", assigneeUid: f.u.s.uid })).status).toBe(403);
    expect((await lead(f, f.u.p, "k6", { action: "reassign", reason: "짧", assigneeUid: f.u.p.uid })).status).toBe(422);
    const r = await lead(f, f.u.p, "k6", { action: "reassign", reason: "도윤님이 입원해서 제가 넘겨받아요", assigneeUid: f.u.p.uid });
    expect(r.status).toBe(200);
    const t = await task(f, "k6");
    expect(t.assigneeUid).toBe(f.u.p.uid);
    expect(t.handover.uid).toBe(f.u.t.uid);
    const log = (await db().doc(`teams/${f.teamId}/logs/${t.lastLogId}`).get()).data()!;
    expect(log).toMatchObject({ type: "task.leader_act", actorUid: f.u.p.uid, data: { action: "reassign", reason: "도윤님이 입원해서 제가 넘겨받아요" } });
    expect((await inbox(f, f.u.t)).some((i) => i.type === "task.leader_act")).toBe(true);
    const el = await call<{ evidence: Array<{ refId: string }> }>(eligibilityRoute, {
      method: "GET",
      user: f.u.s,
      params: { teamId: f.teamId },
      path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}`,
    });
    expect(el.data.evidence.some((e) => e.refId === "k6")).toBe(true);
  });

  it("U1 대신 완료 · 완료 취소: 완료 수는 팀장에게, 기한 지난 일은 결과 설명이 필요", async () => {
    const f = await makeTeam();
    expect((await lead(f, f.u.p, "k6", { action: "complete", reason: "제가 대신 마무리했어요" })).status).toBe(422);
    const c = await lead(f, f.u.p, "k6", { action: "complete", reason: "제가 대신 마무리했어요", note: "조사 결과를 팀 드라이브 '조사' 폴더에 정리했어요." });
    expect(c.status).toBe(200);
    expect((await task(f, "k6")).completedBy).toBe(f.u.p.uid);
    expect((await call(moveRoute, { user: f.u.o, params: { teamId: f.teamId, taskId: "k7" }, body: { status: "done", order: 1 } })).status).toBe(200);
    const re = await lead(f, f.u.p, "k7", { action: "reopen", reason: "실수로 완료한 것 같아요" });
    expect(re.status).toBe(200);
    expect((await task(f, "k7")).status).toBe("doing");
    expect((await inbox(f, f.u.o)).some((i) => i.type === "task.leader_act" && i.data.action === "reopen")).toBe(true);
  });

  it("U1 진행 중 사건의 근거 · 대상자 카드는 대행 불가, 팀장이 사건 당사자여도 불가", async () => {
    const f = await makeTeam();
    expect((await call(proposeRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } })).status).toBe(201);
    expect((await lead(f, f.u.p, "k6", { action: "reassign", reason: "도윤님이 입원해서요", assigneeUid: f.u.p.uid })).status).toBe(409);
    const f2 = await makeTeam();
    expect((await call(proposeRoute, { user: f2.u.p, params: { teamId: f2.teamId }, body: { targetUid: f2.u.t.uid, reason: REASON } })).status).toBe(201);
    expect((await lead(f2, f2.u.p, "k7", { action: "reassign", reason: "하은님 일 넘겨받기", assigneeUid: f2.u.p.uid })).status).toBe(409);
  });

  it("N3 이의 제기 → 다른 팀원 1명 동의로 완료 취소 (완료한 사람 · 올린 사람은 동의 불가), 거두기", async () => {
    const f = await makeTeam();
    const params = { teamId: f.teamId, taskId: "k7" };
    expect((await call(moveRoute, { user: f.u.o, params, body: { status: "done", order: 1 } })).status).toBe(200);
    expect((await call(disputeRoute, { user: f.u.o, params, body: { reason: "내가 완료한 일에 이의" } })).status).toBe(409);
    // 올린 사람이 거둘 수 있다 (다른 사람은 403)
    await call(disputeRoute, { user: f.u.s, params, body: { reason: "다시 봐도 빈 문서예요." } });
    expect((await call(withdrawDisputeRoute, { method: "DELETE", user: f.u.t, params })).status).toBe(403);
    expect((await call(withdrawDisputeRoute, { method: "DELETE", user: f.u.s, params })).status).toBe(200);
    expect((await task(f, "k7")).status).toBe("done");
    expect((await call(disputeRoute, { user: f.u.s, params, body: { reason: "올린 링크가 빈 문서예요." } })).status).toBe(200);
    expect((await inbox(f, f.u.o)).some((i) => i.type === "task.dispute")).toBe(true);
    expect((await call(agreeRoute, { user: f.u.s, params })).status).toBe(403);
    expect((await call(agreeRoute, { user: f.u.o, params })).status).toBe(403);
    expect((await call(agreeRoute, { user: f.u.t, params })).status).toBe(200);
    const t = await task(f, "k7");
    expect(t.status).toBe("doing");
    expect(t.completedBy).toBeNull();
    expect(t.dispute).toBeNull();
    expect((await inbox(f, f.u.o)).some((i) => i.type === "task.dispute_agree")).toBe(true);
    // 다시 완료 → 같은 카드의 이의 합의는 7일에 1회 (3차 확인 H1)
    await call(moveRoute, { user: f.u.o, params, body: { status: "done", order: 1 } });
    const again = await call(disputeRoute, { user: f.u.t, params, body: { reason: "다시 봐도 빈 문서예요." } });
    expect(again.status).toBe(409);
    expect(again.error?.message).toContain("7일");
  });

  it("불참 확인은 확인한 사람이 회의 잠금 전에 거둘 수 있다", async () => {
    const f = await makeTeam();
    const m = await call<{ meetingId: string }>(createMeetingRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { title: "회의", heldAt: Date.now() - 10 * 60_000, endAt: null, place: "" } });
    const mp = { teamId: f.teamId, meetingId: m.data.meetingId };
    await call(attendanceRoute, { method: "PUT", user: f.u.p, params: { ...mp, uid: f.u.p.uid }, body: { value: "present" } });
    await call(attendanceRoute, { method: "PUT", user: f.u.p, params: { ...mp, uid: f.u.t.uid }, body: { value: "absent" } });
    expect((await call(unconfirmRoute, { method: "DELETE", user: f.u.s, params: { ...mp, uid: f.u.t.uid } })).status).toBe(404);
    expect((await call(unconfirmRoute, { method: "DELETE", user: f.u.p, params: { ...mp, uid: f.u.t.uid } })).status).toBe(200);
    const doc = (await db().doc(`teams/${f.teamId}/meetings/${m.data.meetingId}`).get()).data()!;
    expect(Object.keys(doc.absenceConfirms?.[f.u.t.uid] ?? {})).toHaveLength(0);
  });

  it("경고가 올라오면 대상자 알림함에 남는다 (사유는 넣지 않는다)", async () => {
    const f = await makeTeam();
    await call(proposeRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
    const items = await inbox(f, f.u.t);
    const item = items.find((i) => i.type === "case.proposed");
    expect(item).toBeTruthy();
    expect(JSON.stringify(item)).not.toContain("단톡");
  });

  it("L2 실제 환경에서 MOYEO_HASH_SECRET가 없으면 추방 기능은 503 (조용히 꺼지지 않음)", () => {
    const keep = { flag: process.env.NEXT_PUBLIC_USE_EMULATORS, secret: process.env.MOYEO_HASH_SECRET };
    try {
      process.env.NEXT_PUBLIC_USE_EMULATORS = "false";
      delete process.env.MOYEO_HASH_SECRET;
      expect(() => assertHashReady()).toThrow(expect.objectContaining({ code: "UNAVAILABLE", status: 503 }));
      process.env.MOYEO_HASH_SECRET = "x".repeat(32);
      expect(() => assertHashReady()).not.toThrow();
    } finally {
      process.env.NEXT_PUBLIC_USE_EMULATORS = keep.flag;
      if (keep.secret === undefined) delete process.env.MOYEO_HASH_SECRET;
      else process.env.MOYEO_HASH_SECRET = keep.secret;
    }
  });
});
