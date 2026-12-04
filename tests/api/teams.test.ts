// 팀 · 초대 API 테스트 (9.5 ②: 정상 요청과 오류 상황을 모두). 에뮬레이터가 없으면 건너뛴다 → npm run test:emu
import { beforeAll, describe, expect, it } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { GET as previewRoute } from "@/app/api/invites/[code]/route";
import { DELETE as deleteMeRoute } from "@/app/api/me/route";
import { POST as inviteRoute } from "@/app/api/teams/[teamId]/invite/route";
import { POST as leaderRoute } from "@/app/api/teams/[teamId]/leader/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { PATCH as profileRoute } from "@/app/api/teams/[teamId]/members/me/route";
import { POST as restoreRoute } from "@/app/api/teams/[teamId]/restore/route";
import { DELETE as deleteTeamRoute, PATCH as patchTeamRoute } from "@/app/api/teams/[teamId]/route";
import { POST as syncRoute } from "@/app/api/teams/[teamId]/sync/route";
import { POST as createRoute } from "@/app/api/teams/route";
import { DELETE_GRACE_MS } from "@/domain/invite";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

type Created = { teamId: string; inviteCode: string };

async function createTeam(user: TestUser, name = "웹프 3조", nickname = "민지") {
  const r = await call<Created>(createRoute, { user, body: { name, course: "고급웹프로그래밍", dueAt: null, nickname } });
  expect(r.status).toBe(201);
  return r.data;
}

async function join(user: TestUser, code: string, nickname: string) {
  return call<{ teamId: string; joined: boolean }>(joinRoute, { user, params: { code }, body: { nickname } });
}

async function teamDoc(teamId: string) {
  return (await db().collection("teams").doc(teamId).get()).data();
}

describe.skipIf(!EMULATOR)("팀 · 초대 API (에뮬레이터)", () => {
  let leader: TestUser;
  beforeAll(async () => {
    leader = await newUser("leader");
  });

  describe("#4 팀 만들기", () => {
    it("201: 팀 · 팀원 · 초대 코드 · 기록이 함께 생긴다", async () => {
      const { teamId, inviteCode } = await createTeam(leader);
      expect(inviteCode).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
      const team = await teamDoc(teamId);
      expect(team).toMatchObject({ name: "웹프 3조", leaderUid: leader.uid, memberUids: [leader.uid], status: "active", inviteCode });
      const member = (await db().doc(`teams/${teamId}/members/${leader.uid}`).get()).data();
      expect(member).toMatchObject({ nickname: "민지", role: "leader", status: "active", colorIndex: 0 });
      const invite = (await db().doc(`invites/${inviteCode}`).get()).data();
      expect(invite).toMatchObject({ teamId, active: true });
      const logs = await db().collection(`teams/${teamId}/logs`).get();
      expect(logs.docs.map((d) => d.get("type"))).toContain("team.create");
    });
    it("401: 토큰 없음", async () => {
      const r = await call(createRoute, { body: { name: "팀이름", nickname: "나", dueAt: null } });
      expect(r.status).toBe(401);
      expect(r.error?.code).toBe("UNAUTHENTICATED");
    });
    it("401: 위조 토큰", async () => {
      const r = await call(createRoute, { user: { uid: "x", email: "x", token: "not-a-token" }, body: { name: "팀이름", nickname: "나", dueAt: null } });
      expect(r.status).toBe(401);
    });
    it("400: 본문이 JSON이 아님", async () => {
      const r = await call(createRoute, { user: leader, rawBody: "{not json" });
      expect(r.status).toBe(400);
      expect(r.error?.code).toBe("BAD_REQUEST");
    });
    it("422: 이름이 너무 짧음 / 공백만 — 필드별 문구", async () => {
      const r = await call(createRoute, { user: leader, body: { name: " 가 ", nickname: "   ", dueAt: null } });
      expect(r.status).toBe(422);
      expect(r.error?.code).toBe("VALIDATION_FAILED");
      expect(Object.keys(r.error?.fields ?? {})).toEqual(expect.arrayContaining(["name", "nickname"]));
    });
    it("422: 지난 발표일", async () => {
      const r = await call(createRoute, { user: leader, body: { name: "지난 팀", nickname: "나", dueAt: Date.now() - 86_400_000 } });
      expect(r.status).toBe(422);
      expect(r.error?.fields?.dueAt).toBeTruthy();
    });
    it("409 TEAM_LIMIT: 참여 중인 팀이 10개면", async () => {
      const u = await newUser("limit");
      // 요청 수 제한(시간당 5회)과 별개로 확인하려고 9개는 직접 만든다
      const batch = db().batch();
      for (let i = 0; i < 10; i += 1) batch.set(db().collection("teams").doc(), { memberUids: [u.uid], name: `x${i}` });
      await batch.commit();
      const r = await call(createRoute, { user: u, body: { name: "열한째", nickname: "나", dueAt: null } });
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("TEAM_LIMIT");
    });
  });

  describe("#2 · #3 초대 미리보기 · 가입", () => {
    let team: Created;
    beforeAll(async () => {
      team = await createTeam(await newUser("owner"), "가입 테스트", "팀장");
    });

    it("#2 200: 로그인 없이 팀 이름 · 과목 · 인원만", async () => {
      const r = await call(previewRoute, { method: "GET", params: { code: team.inviteCode } });
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ teamName: "가입 테스트", course: "고급웹프로그래밍", memberCount: 1, capacity: 8 });
    });
    it("#2 404: 없는 코드", async () => {
      const r = await call(previewRoute, { method: "GET", params: { code: "ZZZZ-ZZZZ" } });
      expect(r.status).toBe(404);
    });
    it("#3 201 가입 → 다시 요청하면 200 joined:false (중복 초대)", async () => {
      const u = await newUser("joiner");
      const first = await join(u, team.inviteCode.toLowerCase(), "서준");
      expect(first.status).toBe(201);
      expect(first.data).toEqual({ teamId: team.teamId, joined: true });
      const again = await join(u, team.inviteCode, "서준");
      expect(again.status).toBe(200);
      expect(again.data.joined).toBe(false);
      const t = await teamDoc(team.teamId);
      expect(t?.memberUids).toContain(u.uid);
      const m = (await db().doc(`teams/${team.teamId}/members/${u.uid}`).get()).data();
      expect(m).toMatchObject({ role: "member", status: "active", colorIndex: 1 });
    });
    it("#3 409 NICKNAME_TAKEN: 같은 팀 안에서 이름이 겹침", async () => {
      const r = await join(await newUser("dup"), team.inviteCode, "서준");
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("NICKNAME_TAKEN");
    });
    it("#3 422: 닉네임 없음", async () => {
      const r = await join(await newUser("noname"), team.inviteCode, "  ");
      expect(r.status).toBe(422);
    });
    it("#3 401: 로그인 안 함", async () => {
      const r = await call(joinRoute, { params: { code: team.inviteCode }, body: { nickname: "누구" } });
      expect(r.status).toBe(401);
    });
    it("#3 404: 없는 코드", async () => {
      const r = await join(await newUser("nf"), "ABCD-EFGH", "누구");
      expect(r.status).toBe(404);
    });
    it("#3 403 REMOVED_MEMBER: 추방된 사람", async () => {
      const u = await newUser("removed");
      await db().doc(`teams/${team.teamId}`).update({ removedUids: [u.uid] });
      const r = await join(u, team.inviteCode, "돌아옴");
      expect(r.status).toBe(403);
      expect(r.error?.code).toBe("REMOVED_MEMBER");
      await db().doc(`teams/${team.teamId}`).update({ removedUids: [] });
    });
    it("#3 410 INVITE_EXPIRED: 만료된 코드 (미리보기도 410)", async () => {
      const t = await createTeam(await newUser("exp"), "만료 팀", "팀장");
      await db().doc(`invites/${t.inviteCode}`).update({ expiresAt: ts(Date.now() - 1000) });
      const r = await join(await newUser("late"), t.inviteCode, "늦음");
      expect(r.status).toBe(410);
      expect(r.error?.code).toBe("INVITE_EXPIRED");
      const p = await call(previewRoute, { method: "GET", params: { code: t.inviteCode } });
      expect(p.status).toBe(410);
    });
    it("#3 409 TEAM_FULL: 8명이면 (마지막 자리에 둘이 동시에 → 한 명만)", async () => {
      const t = await createTeam(await newUser("full"), "가득 팀", "팀장");
      const fillers = ["a", "b", "c", "d", "e", "f"].map((x) => `filler-${x}-${Date.now()}`);
      const teamRef = db().doc(`teams/${t.teamId}`);
      const current = (await teamRef.get()).get("memberUids") as string[];
      await teamRef.update({ memberUids: [...current, ...fillers] }); // 7명
      const [a, b] = await Promise.all([newUser("racea"), newUser("raceb")]);
      const results = await Promise.all([join(a, t.inviteCode, "가"), join(b, t.inviteCode, "나")]);
      const statuses = results.map((r) => r.status).sort();
      expect(statuses).toEqual([201, 409]);
      expect(results.find((r) => r.status === 409)?.error?.code).toBe("TEAM_FULL");
      expect(((await teamRef.get()).get("memberUids") as string[]).length).toBe(8);
    });
    it("#3 409 TEAM_PENDING_DELETE: 삭제 예정 팀", async () => {
      const t = await createTeam(await newUser("pd"), "삭제 예정 팀", "팀장");
      await db().doc(`teams/${t.teamId}`).update({ status: "pendingDelete", deleteAfter: ts(Date.now() + DELETE_GRACE_MS) });
      const r = await join(await newUser("pdj"), t.inviteCode, "들어옴");
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("TEAM_PENDING_DELETE");
    });
  });

  describe("#5 · #6 · #7 · #8 팀 정보 · 초대 재발급 · 내 이름 · 위임", () => {
    let owner: TestUser;
    let member: TestUser;
    let team: Created;
    beforeAll(async () => {
      owner = await newUser("o");
      member = await newUser("m");
      team = await createTeam(owner, "설정 팀", "팀장");
      await join(member, team.inviteCode, "팀원");
    });

    it("#5 200: 팀장이 이름 · 과목 · 발표일 수정 (초대 미리보기에도 반영)", async () => {
      const dueAt = Date.now() + 7 * 86_400_000;
      const r = await call(patchTeamRoute, { method: "PATCH", user: owner, params: { teamId: team.teamId }, body: { name: "새 이름", dueAt } });
      expect(r.status).toBe(200);
      const t = await teamDoc(team.teamId);
      expect(t?.name).toBe("새 이름");
      const p = await call<{ teamName: string }>(previewRoute, { method: "GET", params: { code: team.inviteCode } });
      expect(p.data.teamName).toBe("새 이름");
    });
    it("#5 403: 팀원은 수정 불가 / 404: 팀원이 아닌 사람", async () => {
      const r = await call(patchTeamRoute, { method: "PATCH", user: member, params: { teamId: team.teamId }, body: { name: "몰래" } });
      expect(r.status).toBe(403);
      const outsider = await newUser("out");
      const r2 = await call(patchTeamRoute, { method: "PATCH", user: outsider, params: { teamId: team.teamId }, body: { name: "몰래" } });
      expect(r2.status).toBe(404);
    });
    it("#6 201: 재발급하면 이전 코드는 즉시 410", async () => {
      const old = team.inviteCode;
      const r = await call<{ inviteCode: string; inviteExpiresAt: number }>(inviteRoute, { user: owner, params: { teamId: team.teamId } });
      expect(r.status).toBe(201);
      expect(r.data.inviteCode).not.toBe(old);
      const oldJoin = await join(await newUser("old"), old, "옛 링크");
      expect(oldJoin.status).toBe(410);
      const forbidden = await call(inviteRoute, { user: member, params: { teamId: team.teamId } });
      expect(forbidden.status).toBe(403);
      team = { ...team, inviteCode: r.data.inviteCode };
    });
    it("#7 200 / 409 NICKNAME_TAKEN", async () => {
      const ok = await call(profileRoute, { method: "PATCH", user: member, params: { teamId: team.teamId }, body: { nickname: "새이름", roleLabel: "프론트" } });
      expect(ok.status).toBe(200);
      const taken = await call(profileRoute, { method: "PATCH", user: member, params: { teamId: team.teamId }, body: { nickname: "팀장" } });
      expect(taken.status).toBe(409);
      expect(taken.error?.code).toBe("NICKNAME_TAKEN");
    });
    it("#8 위임: 팀원이 시도하면 403, 팀원이 아닌 대상은 404, 팀장이 하면 두 값이 한 번에 바뀐다", async () => {
      const byMember = await call(leaderRoute, { user: member, params: { teamId: team.teamId }, body: { toUid: member.uid } });
      expect(byMember.status).toBe(403);
      const ghost = await call(leaderRoute, { user: owner, params: { teamId: team.teamId }, body: { toUid: "nobody" } });
      expect(ghost.status).toBe(404);
      const ok = await call<{ leaderUid: string }>(leaderRoute, { user: owner, params: { teamId: team.teamId }, body: { toUid: member.uid } });
      expect(ok.status).toBe(200);
      expect(ok.data.leaderUid).toBe(member.uid);
      expect((await teamDoc(team.teamId))?.leaderUid).toBe(member.uid);
      const roles = await Promise.all([owner.uid, member.uid].map(async (u) => (await db().doc(`teams/${team.teamId}/members/${u}`).get()).get("role")));
      expect(roles).toEqual(["member", "leader"]);
    });
  });

  describe("#9 나가기", () => {
    it("팀장이 나가면 가장 먼저 들어온 팀원이 팀장, 맡던 미완료 일은 담당자 없음", async () => {
      const [a, b, c] = await Promise.all([newUser("la"), newUser("lb"), newUser("lc")]);
      const t = await createTeam(a, "나가기 팀", "가");
      await join(b, t.inviteCode, "나");
      await join(c, t.inviteCode, "다");
      const tasks = db().collection(`teams/${t.teamId}/tasks`);
      await tasks.doc("open").set({ title: "미완료", status: "doing", assigneeUid: a.uid, acceptance: "accepted", archived: false });
      await tasks.doc("done").set({ title: "완료", status: "done", assigneeUid: a.uid, acceptance: "accepted", archived: false });

      const r = await call<{ left: boolean; newLeaderUid: string | null }>(leaveRoute, { user: a, params: { teamId: t.teamId }, body: {} });
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ left: true, newLeaderUid: b.uid });
      const team = await teamDoc(t.teamId);
      expect(team?.memberUids).toEqual([b.uid, c.uid]);
      expect(team?.leaderUid).toBe(b.uid);
      expect((await db().doc(`teams/${t.teamId}/members/${a.uid}`).get()).data()).toMatchObject({ status: "left", role: "member" });
      expect((await tasks.doc("open").get()).data()).toMatchObject({ assigneeUid: null, acceptance: "none" });
      expect((await tasks.doc("done").get()).get("assigneeUid")).toBe(a.uid);

      // 나간 사람은 팀 API에서 404
      const again = await call(leaveRoute, { user: a, params: { teamId: t.teamId }, body: {} });
      expect(again.status).toBe(404);
    });
    it("직접 고른 사람에게 위임", async () => {
      const [a, b, c] = await Promise.all([newUser("sa"), newUser("sb"), newUser("sc")]);
      const t = await createTeam(a, "고른 위임", "가");
      await join(b, t.inviteCode, "나");
      await join(c, t.inviteCode, "다");
      const r = await call<{ newLeaderUid: string }>(leaveRoute, { user: a, params: { teamId: t.teamId }, body: { successorUid: c.uid } });
      expect(r.data.newLeaderUid).toBe(c.uid);
    });
    it("409 LAST_MEMBER: 마지막 한 명", async () => {
      const a = await newUser("last");
      const t = await createTeam(a, "혼자 팀", "나");
      const r = await call(leaveRoute, { user: a, params: { teamId: t.teamId }, body: {} });
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("LAST_MEMBER");
    });
    it("나갔다가 다시 들어오면 문서를 되살린다 (색은 그대로)", async () => {
      const [a, b] = await Promise.all([newUser("ra"), newUser("rb")]);
      const t = await createTeam(a, "재가입 팀", "가");
      await join(b, t.inviteCode, "나");
      await call(leaveRoute, { user: b, params: { teamId: t.teamId }, body: {} });
      const back = await join(b, t.inviteCode, "나다시");
      expect(back.status).toBe(201);
      expect((await db().doc(`teams/${t.teamId}/members/${b.uid}`).get()).data()).toMatchObject({ status: "active", nickname: "나다시", colorIndex: 1 });
    });
  });

  describe("#10 · #11 · #12 팀 삭제 유예", () => {
    it("72시간 유예 → 유예 중 수정 409 → 팀원 누구나 취소 → 다시 요청 → 기한 지나면 sync가 삭제", async () => {
      const [a, b] = await Promise.all([newUser("da"), newUser("db")]);
      const t = await createTeam(a, "삭제 팀", "가");
      await join(b, t.inviteCode, "나");

      const wrong = await call(deleteTeamRoute, { method: "DELETE", user: a, params: { teamId: t.teamId }, body: { confirmName: "다른 이름" } });
      expect(wrong.status).toBe(422);
      expect(wrong.error?.fields?.confirmName).toBeTruthy();
      const byMember = await call(deleteTeamRoute, { method: "DELETE", user: b, params: { teamId: t.teamId }, body: { confirmName: "삭제 팀" } });
      expect(byMember.status).toBe(403);

      const before = Date.now();
      const req = await call<{ status: string; deleteAfter: number }>(deleteTeamRoute, { method: "DELETE", user: a, params: { teamId: t.teamId }, body: { confirmName: "삭제 팀" } });
      expect(req.status).toBe(200);
      expect(req.data.status).toBe("pendingDelete");
      expect(req.data.deleteAfter).toBeGreaterThanOrEqual(before + DELETE_GRACE_MS);
      expect(req.data.deleteAfter).toBeLessThan(Date.now() + DELETE_GRACE_MS + 5000);
      // 두 번 눌러도 같은 결과 (멱등)
      const again = await call<{ deleteAfter: number }>(deleteTeamRoute, { method: "DELETE", user: a, params: { teamId: t.teamId }, body: { confirmName: "삭제 팀" } });
      expect(again.data.deleteAfter).toBe(req.data.deleteAfter);

      const patch = await call(patchTeamRoute, { method: "PATCH", user: a, params: { teamId: t.teamId }, body: { name: "바꿈" } });
      expect(patch.status).toBe(409);
      expect(patch.error?.code).toBe("TEAM_PENDING_DELETE");

      const notYet = await call<{ status: string }>(syncRoute, { user: b, params: { teamId: t.teamId } });
      expect(notYet.data.status).toBe("pendingDelete");

      const restore = await call<{ status: string }>(restoreRoute, { user: b, params: { teamId: t.teamId } });
      expect(restore.status).toBe(200);
      expect(restore.data.status).toBe("active");
      const restoreAgain = await call(restoreRoute, { user: b, params: { teamId: t.teamId } });
      expect(restoreAgain.status).toBe(409);

      await call(deleteTeamRoute, { method: "DELETE", user: a, params: { teamId: t.teamId }, body: { confirmName: "삭제 팀" } });
      await db().doc(`teams/${t.teamId}`).update({ deleteAfter: ts(Date.now() - 1000) }); // 72시간이 지났다고 치고
      const done = await call<{ status: string }>(syncRoute, { user: b, params: { teamId: t.teamId } });
      expect(done.data.status).toBe("deleted");
      expect((await db().doc(`teams/${t.teamId}`).get()).exists).toBe(false);
      expect((await db().collection(`teams/${t.teamId}/members`).get()).empty).toBe(true);
      expect((await db().doc(`invites/${t.inviteCode}`).get()).exists).toBe(false);
    });
    it("혼자인 팀은 즉시 삭제", async () => {
      const a = await newUser("solo");
      const t = await createTeam(a, "혼자", "나");
      const r = await call<{ status: string }>(deleteTeamRoute, { method: "DELETE", user: a, params: { teamId: t.teamId }, body: { confirmName: "혼자" } });
      expect(r.data).toEqual({ status: "deleted" });
      expect((await db().doc(`teams/${t.teamId}`).get()).exists).toBe(false);
    });
    it("팀원이 아닌 사람의 sync · restore는 404", async () => {
      const t = await createTeam(await newUser("x1"), "남의 팀", "가");
      const outsider = await newUser("x2");
      expect((await call(syncRoute, { user: outsider, params: { teamId: t.teamId } })).status).toBe(404);
      expect((await call(restoreRoute, { user: outsider, params: { teamId: t.teamId } })).status).toBe(404);
      expect((await call(syncRoute, { user: outsider, params: { teamId: "no-such-team" } })).status).toBe(404);
    });
  });

  describe("#13 계정 삭제", () => {
    it("모든 팀에서 나가고(팀장은 자동 위임) 이름은 '탈퇴한 사용자', Auth 계정 삭제", async () => {
      const [a, b] = await Promise.all([newUser("acc"), newUser("acc2")]);
      const shared = await createTeam(a, "함께 팀", "가");
      await join(b, shared.inviteCode, "나");
      const solo = await createTeam(a, "혼자 팀", "가");

      const r = await call<{ deleted: boolean }>(deleteMeRoute, { method: "DELETE", user: a });
      expect(r.status).toBe(200);
      expect(r.data.deleted).toBe(true);
      const team = await teamDoc(shared.teamId);
      expect(team?.leaderUid).toBe(b.uid);
      expect(team?.memberUids).toEqual([b.uid]);
      expect((await db().doc(`teams/${shared.teamId}/members/${a.uid}`).get()).get("nickname")).toBe("탈퇴한 사용자");
      expect((await db().doc(`teams/${solo.teamId}`).get()).exists).toBe(false);
      // 지운 계정의 토큰으로는 팀에 접근할 수 없다 (계정 없음 401, 또는 팀원 아님 404)
      expect([401, 404]).toContain((await call(leaveRoute, { user: a, params: { teamId: shared.teamId }, body: {} })).status);
    });
  });
});
