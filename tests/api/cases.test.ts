// 경고 사건 API 테스트 (8.4 #19~#27, 3.4 규칙표, 9.1 엣지 케이스). 정상 요청과 오류 상황을 모두.
// 에뮬레이터가 없으면 건너뛴다 → npx firebase-tools@15 emulators:exec --config firebase.cases.json ... "vitest run tests/api/cases.test.ts"
//
// 시간이 지나야 생기는 일(재청 기한 · 소명 기한 · 검토 기간 · 쿨다운)은 서버 함수에 "지금"을 넘겨 확인한다.
// 추방 투표의 투표하기(#15) · 마감(#17)은 투표 담당 API라, 여기서는 투표 문서 · 용지를 직접 만든 뒤
// 마감 함수가 하듯 같은 트랜잭션에서 prepareKickVoteResult → applyKickVoteResult를 불러 검증한다.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as myCaseRoute } from "@/app/api/me/cases/[caseId]/route";
import { GET as myCasesRoute } from "@/app/api/me/cases/route";
import { POST as closeRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/close/route";
import { PUT as defenseRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/defense/route";
import { POST as secondRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/second/route";
import { POST as syncRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/sync/route";
import { POST as voteRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/vote/route";
import { POST as withdrawRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/withdraw/route";
import { GET as eligibilityRoute } from "@/app/api/teams/[teamId]/cases/eligibility/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { DAY, HOUR, endOfKstDay } from "@/domain/date";
import { caseSchema, voteSchema } from "@/domain/schemas";
import type { Case, Member, Team, Vote } from "@/domain/types";
import { decideKick, KICK_NO, KICK_YES, type Decision } from "@/domain/vote";
import {
  applyKickVoteResult,
  onMemberLeftCases,
  openKickVote,
  prepareKickVoteResult,
  proposeCase,
  saveDefense,
  secondCase,
  syncCases,
} from "@/server/cases";
import { memberToFirestore, teamToFirestore } from "@/server/docs";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

const REASON = "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.";

/* ── 준비: 팀 · 할 일 · 회의를 직접 만든다 ───────────────── */

interface Fixture {
  teamId: string;
  /** p 발의자 · s 재청자 · o 다른 팀원 · t 대상자 · m 나 */
  u: Record<"p" | "s" | "o" | "t" | "m", TestUser>;
  /** 대상자의 기한 지난 수락한 일 */
  taskId: string;
  /** 대상자의 수락 대기 일 (참고 기록) */
  pendingTaskId: string;
}

let users: Record<"p" | "s" | "o" | "t" | "m", TestUser>;
let seq = 0;

function taskDoc(over: Record<string, unknown>) {
  const now = Date.now();
  return {
    title: "할 일",
    description: "",
    status: "todo",
    order: 1,
    assigneeUid: null,
    acceptance: "none",
    assignedBy: null,
    assignedAt: null,
    acceptedAt: null,
    dueAt: null,
    links: [],
    commentCount: 0,
    archived: false,
    caseLock: null,
    sourceMeetingId: null,
    createdBy: "x",
    createdAt: ts(now - 20 * DAY),
    updatedAt: ts(now - 20 * DAY),
    completedAt: null,
    lastLogId: "seed",
    ...over,
  };
}

/**
 * 팀 하나: 5명(또는 who로 고른 사람), 대상자 t는
 *  - "자료 조사 정리": 9일 전 수락, 3일 전 마감, 진행 중 → 근거 (가)
 *  - 2 · 3 · 4차 회의 연속 불참(잠김) → 근거 (윤서)
 *  - "발표 대본 초안": 수락 대기 → 참고 기록
 */
async function makeTeam(opts: { who?: ("p" | "s" | "o" | "t" | "m")[]; leader?: "p" | "t"; dueAt?: number | null; withEvidence?: boolean } = {}): Promise<Fixture> {
  seq += 1;
  const now = Date.now();
  const who = opts.who ?? ["p", "s", "o", "t", "m"];
  const teamRef = db().collection("teams").doc(`case-test-${now}-${seq}`);
  const leaderKey = opts.leader ?? "p";
  const team: Team = {
    id: teamRef.id,
    name: `사건 테스트 ${seq}`,
    course: "고급웹프로그래밍",
    dueAt: opts.dueAt === undefined ? null : opts.dueAt,
    weeklyGoal: "",
    leaderUid: users[leaderKey].uid,
    memberUids: who.map((k) => users[k].uid),
    removedUids: [],
    inviteCode: `CASE${seq}`,
    inviteExpiresAt: now + 7 * DAY,
    pinnedNotice: null,
    status: "active",
    deleteAfter: null,
    deleteRequestedBy: null,
    createdBy: users[leaderKey].uid,
    createdAt: now - 30 * DAY,
  };
  const names: Record<string, string> = { p: "민지", s: "서준", o: "하은", t: "도윤", m: "윤서" };
  const batch = db().batch();
  batch.set(teamRef, teamToFirestore(team));
  who.forEach((k, i) => {
    const m: Member = {
      uid: users[k].uid,
      nickname: names[k],
      roleLabel: "",
      role: k === leaderKey ? "leader" : "member",
      status: "active",
      colorIndex: i,
      // 대상자가 아닌 사람 중 "하은(o)"이 가장 먼저 들어온 것으로 (팀장 위임 확인용)
      joinedAt: now - 30 * DAY + (k === "o" ? 0 : (i + 1) * HOUR),
      leftAt: null,
      lastSeenAt: now,
    };
    batch.set(teamRef.collection("members").doc(m.uid), memberToFirestore(m));
  });
  const t = users.t.uid;
  const taskRef = teamRef.collection("tasks").doc("k6");
  if (opts.withEvidence !== false) {
    batch.set(
      taskRef,
      taskDoc({
        title: "자료 조사 정리",
        status: "doing",
        assigneeUid: t,
        acceptance: "accepted",
        assignedBy: users.p.uid,
        assignedAt: ts(now - 10 * DAY),
        acceptedAt: ts(now - 9 * DAY),
        dueAt: ts(endOfKstDay(now - 3 * DAY)),
      }),
    );
    const meetings = [14, 11, 8, 5];
    meetings.forEach((daysAgo, i) => {
      const heldAt = now - daysAgo * DAY;
      const attendance: Record<string, string> = {};
      for (const k of who) attendance[users[k].uid] = k === "t" && i > 0 ? "absent" : "present";
      batch.set(teamRef.collection("meetings").doc(`m${i + 1}`), {
        title: `${i + 1}차 회의`,
        heldAt: ts(heldAt),
        endAt: null,
        place: "",
        attendance,
        attendanceLockAt: ts(heldAt + DAY),
        notes: "",
        notesVersion: 0,
        decisions: [],
        scheduleId: null,
        createdBy: users.p.uid,
        createdAt: ts(heldAt),
        updatedAt: ts(heldAt),
        lastLogId: "seed",
      });
    });
  }
  batch.set(
    teamRef.collection("tasks").doc("k1"),
    taskDoc({
      title: "발표 대본 초안",
      assigneeUid: t,
      acceptance: "pending",
      assignedBy: users.p.uid,
      assignedAt: ts(now - 6 * DAY),
      dueAt: ts(endOfKstDay(now - 1 * DAY)),
    }),
  );
  await batch.commit();
  return { teamId: teamRef.id, u: users, taskId: "k6", pendingTaskId: "k1" };
}

async function readCase(teamId: string, caseId: string): Promise<Case> {
  const snap = await db().doc(`teams/${teamId}/cases/${caseId}`).get();
  return caseSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}

async function readVote(teamId: string, voteId: string): Promise<Vote> {
  const snap = await db().doc(`teams/${teamId}/votes/${voteId}`).get();
  return voteSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}

async function logTypes(teamId: string): Promise<string[]> {
  const snap = await db().collection(`teams/${teamId}/logs`).get();
  return snap.docs.map((d) => d.get("type") as string);
}

const propose = (f: Fixture, by: TestUser, targetUid = f.u.t.uid, reason = REASON) =>
  call<{ caseId: string; status: string; secondDueAt: number }>(proposeRoute, { user: by, params: { teamId: f.teamId }, body: { targetUid, reason } });

const act = (route: typeof secondRoute, f: Fixture, caseId: string, by: TestUser) =>
  call<Record<string, unknown>>(route, { user: by, params: { teamId: f.teamId, caseId } });

/** 발의 + 재청까지 (소명 기간) */
async function toDefense(f: Fixture): Promise<string> {
  const r = await propose(f, f.u.p);
  expect(r.status).toBe(201);
  const s = await act(secondRoute, f, r.data.caseId, f.u.s);
  expect(s.status).toBe(200);
  return r.data.caseId;
}

/** 소명 기한이 지난 뒤 추방 투표 열기까지 (투표 중) */
async function toVoting(f: Fixture): Promise<{ caseId: string; voteId: string; c: Case }> {
  const caseId = await toDefense(f);
  const c = await readCase(f.teamId, caseId);
  const after = (c.defenseDueAt as number) + 1;
  const v = await openKickVote(f.u.p.uid, f.teamId, caseId, after);
  return { caseId, voteId: v.voteId, c: await readCase(f.teamId, caseId) };
}

/** 투표 마감 함수가 하듯: 같은 트랜잭션에서 읽기(prepare) → 판정 → applyKickVoteResult */
async function closeKickVote(f: Fixture, voteId: string, yes: TestUser[], no: TestUser[], now: number): Promise<Decision> {
  const ballots = db().collection(`teams/${f.teamId}/votes/${voteId}/ballots`);
  const batch = db().batch();
  for (const u of yes) batch.set(ballots.doc(u.uid), { uid: u.uid, optionIds: [KICK_YES], updatedAt: ts(now) });
  for (const u of no) batch.set(ballots.doc(u.uid), { uid: u.uid, optionIds: [KICK_NO], updatedAt: ts(now) });
  batch.update(db().doc(`teams/${f.teamId}/votes/${voteId}`), { votedUids: [...yes, ...no].map((u) => u.uid) });
  await batch.commit();
  return db().runTransaction(async (tx) => {
    const ref = db().doc(`teams/${f.teamId}/votes/${voteId}`);
    const snap = await tx.get(ref);
    const vote = voteSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
    await prepareKickVoteResult(tx, f.teamId, vote); // 투표 쪽 읽기 단계에서
    const tally = { [KICK_YES]: yes.length, [KICK_NO]: no.length };
    const d = decideKick(vote, tally);
    const decision: Decision = { ...d, participants: yes.length + no.length, eligible: vote.eligibleUids.length, quorum: vote.quorum };
    await applyKickVoteResult(tx, f.teamId, vote, decision, now); // 여기서부터 쓰기
    tx.update(ref, { status: d.outcome === "void_quorum" ? "void" : "closed", result: { outcome: d.outcome, winnerOptionIds: [], finalizedAt: ts(now) } });
    return decision;
  });
}

describe.skipIf(!EMULATOR)("경고 사건 API (에뮬레이터)", () => {
  const prevRate = process.env.MOYEO_DISABLE_RATE_LIMIT;
  beforeAll(async () => {
    process.env.MOYEO_DISABLE_RATE_LIMIT = "1"; // 발의는 하루 3회 제한 — 이 파일은 같은 사람이 여러 번 발의한다
    const [p, s, o, t, m] = await Promise.all([newUser("p"), newUser("s"), newUser("o"), newUser("t"), newUser("m")]);
    users = { p, s, o, t, m };
  });
  afterAll(() => {
    if (prevRate === undefined) delete process.env.MOYEO_DISABLE_RATE_LIMIT;
    else process.env.MOYEO_DISABLE_RATE_LIMIT = prevRate;
  });

  describe("#19 경고 올리기 가능 여부", () => {
    it("200: 근거 2종류(수락한 일 기한 지남 + 회의 연속 불참 3회) · 참고 기록(수락 대기)", async () => {
      const f = await makeTeam();
      const r = await call<{ allowed: boolean; evidence: { kind: string; refId: string }[]; notes: string[]; reasonCode: string | null }>(eligibilityRoute, {
        method: "GET",
        user: f.u.p,
        params: { teamId: f.teamId },
        path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}`,
      });
      expect(r.status).toBe(200);
      expect(r.data.allowed).toBe(true);
      expect(r.data.reasonCode).toBeNull();
      expect(r.data.evidence.map((e) => e.refId)).toEqual(["k6", "m2", "m3", "m4"]);
      expect(r.data.notes.join(" ")).toContain("발표 대본 초안");
      expect(r.data.notes.join(" ")).toContain("근거에 포함되지 않아요");
    });
    it("200 allowed:false CASE_NO_EVIDENCE: 기록이 없는 팀원", async () => {
      const f = await makeTeam();
      const r = await call<{ allowed: boolean; reasonCode: string }>(eligibilityRoute, {
        method: "GET",
        user: f.u.p,
        params: { teamId: f.teamId },
        path: `/x?targetUid=${f.u.o.uid}`,
      });
      expect(r.status).toBe(200);
      expect(r.data).toMatchObject({ allowed: false, reasonCode: "CASE_NO_EVIDENCE" });
    });
    it("404: 대상이 팀원이 아님 / 부른 사람이 팀원이 아님", async () => {
      const f = await makeTeam({ who: ["p", "s", "o", "t"] });
      const a = await call(eligibilityRoute, { method: "GET", user: f.u.p, params: { teamId: f.teamId }, path: `/x?targetUid=${f.u.m.uid}` });
      expect(a.status).toBe(404);
      const b = await call(eligibilityRoute, { method: "GET", user: f.u.m, params: { teamId: f.teamId }, path: `/x?targetUid=${f.u.t.uid}` });
      expect(b.status).toBe(404);
    });
    it("422: targetUid 없음 · 401: 토큰 없음", async () => {
      const f = await makeTeam();
      const a = await call(eligibilityRoute, { method: "GET", user: f.u.p, params: { teamId: f.teamId }, path: "/x" });
      expect(a.status).toBe(422);
      const b = await call(eligibilityRoute, { method: "GET", params: { teamId: f.teamId }, path: `/x?targetUid=${f.u.t.uid}` });
      expect(b.status).toBe(401);
    });
  });

  describe("#20 발의", () => {
    it("201: 사건 생성(재청 기한 = 48시간 뒤, 근거 미리보기) + case.propose 기록", async () => {
      const f = await makeTeam();
      const before = Date.now();
      const r = await propose(f, f.u.p);
      expect(r.status).toBe(201);
      expect(r.data.status).toBe("proposed");
      expect(r.data.secondDueAt - before).toBeGreaterThanOrEqual(48 * HOUR);
      expect(r.data.secondDueAt - before).toBeLessThan(48 * HOUR + 60_000);
      const c = await readCase(f.teamId, r.data.caseId);
      expect(c).toMatchObject({ targetUid: f.u.t.uid, targetNickname: "도윤", proposerUid: f.u.p.uid, seconderUid: null, reason: REASON });
      expect(c.evidence).toHaveLength(4);
      expect(await logTypes(f.teamId)).toContain("case.propose");
    });
    it("422 CASE_NO_EVIDENCE: 근거가 없으면 경고를 올릴 수 없다 (규칙 1)", async () => {
      const f = await makeTeam();
      const r = await propose(f, f.u.p, f.u.o.uid);
      expect(r.status).toBe(422);
      expect(r.error?.code).toBe("CASE_NO_EVIDENCE");
    });
    it("422 VALIDATION_FAILED: 사유 20자 미만 · 300자 초과", async () => {
      const f = await makeTeam();
      const a = await propose(f, f.u.p, f.u.t.uid, "답이 없어요");
      expect(a.status).toBe(422);
      expect(a.error?.code).toBe("VALIDATION_FAILED");
      expect(a.error?.fields?.reason).toBeTruthy();
      const b = await propose(f, f.u.p, f.u.t.uid, "가".repeat(301));
      expect(b.status).toBe(422);
    });
    it("403: 자기 자신에게 발의", async () => {
      const f = await makeTeam();
      const r = await propose(f, f.u.t, f.u.t.uid);
      expect(r.status).toBe(403);
      expect(r.error?.code).toBe("FORBIDDEN");
    });
    it("404: 팀원이 아닌 사람이 발의 / 대상이 팀원이 아님 · 401: 토큰 없음", async () => {
      const f = await makeTeam({ who: ["p", "s", "o", "t"] });
      expect((await propose(f, f.u.m)).status).toBe(404);
      expect((await propose(f, f.u.p, f.u.m.uid)).status).toBe(404);
      const anon = await call(proposeRoute, { params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
      expect(anon.status).toBe(401);
    });
    it("409 CASE_ACTIVE_EXISTS: 진행 중 사건은 1건 — 중복 사건 · 대상자의 맞발의 모두 막힘 (규칙 13)", async () => {
      const f = await makeTeam();
      expect((await propose(f, f.u.p)).status).toBe(201);
      const dup = await propose(f, f.u.o);
      expect(dup.status).toBe(409);
      expect(dup.error?.code).toBe("CASE_ACTIVE_EXISTS");
      const counter = await propose(f, f.u.t, f.u.p.uid);
      expect(counter.status).toBe(409);
      expect(counter.error?.code).toBe("CASE_ACTIVE_EXISTS");
    });
    it("동시에 두 사람이 발의하면 하나만 생긴다 (트랜잭션)", async () => {
      const f = await makeTeam();
      const [a, b] = await Promise.all([propose(f, f.u.p), propose(f, f.u.o)]);
      expect([a.status, b.status].sort()).toEqual([201, 409]);
      const cases = await db().collection(`teams/${f.teamId}/cases`).get();
      expect(cases.size).toBe(1);
    });
    it("409 CASE_TOO_LATE: 발표 3일 전부터 새 경고 불가 (규칙 14)", async () => {
      const f = await makeTeam({ dueAt: endOfKstDay(Date.now() + 2 * DAY) });
      const r = await propose(f, f.u.p);
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("CASE_TOO_LATE");
    });
    it("409 TEAM_PENDING_DELETE: 삭제 유예 중인 팀", async () => {
      const f = await makeTeam();
      await db().doc(`teams/${f.teamId}`).update({ status: "pendingDelete", deleteAfter: ts(Date.now() + DAY), deleteRequestedBy: f.u.p.uid });
      const r = await propose(f, f.u.p);
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("TEAM_PENDING_DELETE");
    });
  });

  describe("#21 재청", () => {
    it("200: 다른 팀원 재청 → 소명 기간, 기한 = 72시간 뒤 그날 23:59:59, 근거 고정 + 근거 카드 잠금", async () => {
      const f = await makeTeam();
      const p = await propose(f, f.u.p);
      const before = Date.now();
      const r = await act(secondRoute, f, p.data.caseId, f.u.s);
      expect(r.status).toBe(200);
      expect(r.data.status).toBe("defense");
      const c = await readCase(f.teamId, p.data.caseId);
      expect(c.seconderUid).toBe(f.u.s.uid);
      expect(c.defenseDueAt).toBe(endOfKstDay((c.defenseStartedAt as number) + 72 * HOUR));
      expect(c.defenseStartedAt).toBeGreaterThanOrEqual(before);
      expect(c.reviewDueAt).toBe((c.defenseDueAt as number) + 7 * DAY);
      const task = await db().doc(`teams/${f.teamId}/tasks/k6`).get();
      expect(task.get("caseLock")).toBe(c.id);
      expect(await logTypes(f.teamId)).toContain("case.second");
    });
    it("403: 발의자 · 대상자는 재청할 수 없다 (규칙 4)", async () => {
      const f = await makeTeam();
      const p = await propose(f, f.u.p);
      expect((await act(secondRoute, f, p.data.caseId, f.u.p)).status).toBe(403);
      expect((await act(secondRoute, f, p.data.caseId, f.u.t)).status).toBe(403);
    });
    it("409 CASE_WRONG_STATE: 이미 재청된 사건 / 404: 없는 사건", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      const again = await act(secondRoute, f, caseId, f.u.o);
      expect(again.status).toBe(409);
      expect(again.error?.code).toBe("CASE_WRONG_STATE");
      expect((await act(secondRoute, f, "no-such-case", f.u.o)).status).toBe(404);
    });
    it("재청 기한(48시간)이 지나면 소멸 — 늦은 재청은 409, 사건은 lapsed로 저장 (재청 전이라 대상자 쿨다운 없음, 보안 리뷰 H3)", async () => {
      const f = await makeTeam();
      const p = await propose(f, f.u.p);
      const late = p.data.secondDueAt; // 정확히 48시간이 된 순간부터 소멸
      await expect(secondCase(f.u.s.uid, f.teamId, p.data.caseId, late)).rejects.toMatchObject({ code: "CASE_WRONG_STATE" });
      const c = await readCase(f.teamId, p.data.caseId);
      expect(c.status).toBe("lapsed");
      expect(c.closedAt).toBe(p.data.secondDueAt);
      expect(c.cooldownUntil).toBeNull();
      expect(await logTypes(f.teamId)).toContain("case.lapsed");
    });
    it("재청 시점에 근거가 사라졌으면(과제 완료) 소멸", async () => {
      const f = await makeTeam({ withEvidence: false });
      // 근거: 기한 지난 수락한 일 하나만
      const now = Date.now();
      await db().doc(`teams/${f.teamId}/tasks/k6`).set(
        taskDoc({ title: "자료 조사 정리", status: "doing", assigneeUid: f.u.t.uid, acceptance: "accepted", acceptedAt: ts(now - 9 * DAY), dueAt: ts(endOfKstDay(now - 3 * DAY)) }),
      );
      const p = await propose(f, f.u.p);
      expect(p.status).toBe(201);
      await db().doc(`teams/${f.teamId}/tasks/k6`).update({ status: "done", completedAt: ts(Date.now()) });
      const r = await act(secondRoute, f, p.data.caseId, f.u.s);
      expect(r.status).toBe(409);
      expect((await readCase(f.teamId, p.data.caseId)).status).toBe("lapsed");
    });
  });

  describe("#22 소명", () => {
    it("200: 대상자 본인만, 기한 전까지 고칠 수 있다", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      const body = { body: "알바 일정이 겹쳐 연락이 늦었습니다. 자료 조사는 금요일까지 올리겠습니다." };
      const r = await call<{ updatedAt: number }>(defenseRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, caseId }, body });
      expect(r.status).toBe(200);
      const r2 = await call(defenseRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, caseId }, body: { body: "고친 소명입니다." } });
      expect(r2.status).toBe(200);
      expect((await readCase(f.teamId, caseId)).defense?.body).toBe("고친 소명입니다.");
      expect((await logTypes(f.teamId)).filter((t) => t === "case.defense")).toHaveLength(2);
    });
    it("403: 대상자가 아닌 사람 · 422: 빈 소명 / 1000자 초과", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      expect((await call(defenseRoute, { method: "PUT", user: f.u.p, params: { teamId: f.teamId, caseId }, body: { body: "대신 씀" } })).status).toBe(403);
      expect((await call(defenseRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, caseId }, body: { body: "   " } })).status).toBe(422);
      expect((await call(defenseRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, caseId }, body: { body: "가".repeat(1001) } })).status).toBe(422);
    });
    it("409 CASE_WRONG_STATE: 소명 기간 밖 (재청 전 · 기한 지난 뒤)", async () => {
      const f = await makeTeam();
      const p = await propose(f, f.u.p);
      const early = await call(defenseRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, caseId: p.data.caseId }, body: { body: "미리 씀" } });
      expect(early.status).toBe(409);
      await act(secondRoute, f, p.data.caseId, f.u.s);
      const c = await readCase(f.teamId, p.data.caseId);
      await expect(saveDefense(f.u.t.uid, f.teamId, c.id, "늦게 씀", (c.defenseDueAt as number) + 1)).rejects.toMatchObject({ code: "CASE_WRONG_STATE" });
      expect((await readCase(f.teamId, c.id)).status).toBe("review"); // 시간 경과는 저장됨
    });
  });

  describe("#23 철회 · #24 종결", () => {
    it("200: 발의자 철회 → withdrawn, 쿨다운 7일, 근거 카드 잠금 해제 → 같은 사람에게 다시 발의하면 409 CASE_COOLDOWN (규칙 12)", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      expect((await act(withdrawRoute, f, caseId, f.u.s)).status).toBe(403); // 재청자는 철회 불가
      const r = await act(withdrawRoute, f, caseId, f.u.p);
      expect(r.status).toBe(200);
      expect(r.data.status).toBe("withdrawn");
      const c = await readCase(f.teamId, caseId);
      expect(c.cooldownUntil).toBe((c.closedAt as number) + 7 * DAY);
      expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("caseLock")).toBeNull();
      const again = await propose(f, f.u.o);
      expect(again.status).toBe(409);
      expect(again.error?.code).toBe("CASE_COOLDOWN");
      expect(again.error?.message).toContain("부터 새 경고를 올릴 수 있어요");
      expect((await act(withdrawRoute, f, caseId, f.u.p)).status).toBe(409); // 이미 끝난 사건
    });
    it("쿨다운이 끝나도 같은 근거는 다시 쓸 수 없다 → 422 CASE_NO_EVIDENCE", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      await act(withdrawRoute, f, caseId, f.u.p);
      const c = await readCase(f.teamId, caseId);
      await expect(
        proposeCase(f.u.o.uid, f.teamId, { targetUid: f.u.t.uid, reason: REASON }, (c.cooldownUntil as number) + 1),
      ).rejects.toMatchObject({ code: "CASE_NO_EVIDENCE" });
    });
    it("#24 종결: 검토 기간에 발의자 · 재청자만 → resolved / 소명 기간엔 409 / 다른 팀원 403", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      expect((await act(closeRoute, f, caseId, f.u.p)).status).toBe(409);
      // 소명 기한이 지난 것으로 만든다
      await db().doc(`teams/${f.teamId}/cases/${caseId}`).update({ defenseDueAt: ts(Date.now() - 1000), reviewDueAt: ts(Date.now() + 7 * DAY) });
      expect((await act(closeRoute, f, caseId, f.u.o)).status).toBe(403);
      const r = await act(closeRoute, f, caseId, f.u.s);
      expect(r.status).toBe(200);
      expect(r.data.status).toBe("resolved");
      expect(await logTypes(f.teamId)).toContain("case.resolved");
    });
  });

  describe("#26 동기화 (근거 해소 · 기한 경과)", () => {
    it("근거 과제를 완료하면 자동 해소 → resolved, 잠금 해제, 쿨다운 (규칙 7)", async () => {
      const f = await makeTeam({ withEvidence: false });
      const now = Date.now();
      await db().doc(`teams/${f.teamId}/tasks/k6`).set(
        taskDoc({ title: "자료 조사 정리", status: "doing", assigneeUid: f.u.t.uid, acceptance: "accepted", acceptedAt: ts(now - 9 * DAY), dueAt: ts(endOfKstDay(now - 3 * DAY)) }),
      );
      const caseId = await toDefense(f);
      expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("caseLock")).toBe(caseId);
      const doneAt = Date.now();
      await db().doc(`teams/${f.teamId}/tasks/k6`).update({
        status: "done",
        completedAt: ts(doneAt),
        links: [{ id: "l1", url: "https://docs.google.com/x", title: "결과물", kind: "gdocs", addedBy: f.u.t.uid, addedAt: ts(doneAt) }],
      });
      const r = await act(syncRoute, f, caseId, f.u.m);
      expect(r.status).toBe(200);
      expect(r.data.status).toBe("resolved");
      const c = await readCase(f.teamId, caseId);
      expect(c.closedAt).toBe(doneAt);
      expect(c.cooldownUntil).toBe(doneAt + 7 * DAY);
      expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("caseLock")).toBeNull();
      // 다시 불러도 같은 결과 (멱등)
      expect((await act(syncRoute, f, caseId, f.u.m)).data.status).toBe("resolved");
      expect((await logTypes(f.teamId)).filter((t) => t === "case.resolved")).toHaveLength(1);
    });
    it("syncCases: 소명 기한 → 검토, 검토 기간 7일 경과 → 소멸", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      const c = await readCase(f.teamId, caseId);
      await syncCases(f.teamId, (c.defenseDueAt as number) + 1);
      expect((await readCase(f.teamId, caseId)).status).toBe("review");
      await syncCases(f.teamId, (c.reviewDueAt as number) + 1);
      const lapsed = await readCase(f.teamId, caseId);
      expect(lapsed.status).toBe("lapsed");
      expect(lapsed.closedAt).toBe(c.reviewDueAt);
    });
    it("404: 팀원이 아닌 사람", async () => {
      const f = await makeTeam({ who: ["p", "s", "o", "t"] });
      const caseId = await toDefense(f);
      expect((await act(syncRoute, f, caseId, f.u.m)).status).toBe(404);
    });
  });

  describe("#25 추방 투표 열기 + 투표 결과 반영 (applyKickVoteResult)", () => {
    it("소명 기간에는 409, 다른 팀원은 403", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      expect((await act(voteRoute, f, caseId, f.u.p)).status).toBe(409);
      expect((await act(voteRoute, f, caseId, f.u.o)).status).toBe(403);
    });
    it("201: 검토 기간에 재청자가 열면 추방 투표(대상자 뺀 4명 · 익명 · 48시간 · 마감 뒤 공개) + 사건 voting", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      await db().doc(`teams/${f.teamId}/cases/${caseId}`).update({ defenseDueAt: ts(Date.now() - 1000), reviewDueAt: ts(Date.now() + 7 * DAY) });
      const r = await call<{ voteId: string; closesAt: number }>(voteRoute, { user: f.u.s, params: { teamId: f.teamId, caseId } });
      expect(r.status).toBe(201);
      const v = await readVote(f.teamId, r.data.voteId);
      expect(v).toMatchObject({ type: "kick", anonymous: true, resultVisibility: "afterClose", quorum: 4, caseId, status: "open", tally: {} });
      expect(v.eligibleUids).not.toContain(f.u.t.uid);
      expect(v.eligibleUids).toHaveLength(4);
      expect(v.closesAt - v.createdAt).toBe(48 * HOUR);
      const c = await readCase(f.teamId, caseId);
      expect(c).toMatchObject({ status: "voting", voteId: r.data.voteId });
      expect(await logTypes(f.teamId)).toEqual(expect.arrayContaining(["case.vote_open", "vote.create"]));
      // 투표가 열리면 철회 불가
      expect((await act(withdrawRoute, f, caseId, f.u.p)).status).toBe(409);
    });
    it("409 TEAM_TOO_SMALL: 팀원 4명 미만이면 열 수 없다 (규칙 9) — 경고 · 소명 기록은 유지", async () => {
      const f = await makeTeam({ who: ["p", "s", "t"] });
      const caseId = await toDefense(f);
      const c = await readCase(f.teamId, caseId);
      await expect(openKickVote(f.u.p.uid, f.teamId, caseId, (c.defenseDueAt as number) + 1)).rejects.toMatchObject({ code: "TEAM_TOO_SMALL" });
      expect((await readCase(f.teamId, caseId)).status).toBe("review");
    });
    it("가결(전원 참여 · 전원 찬성): 팀에서 제외 · removedUids · 담당 해제 · 잠금 해제 · 팀장 위임 · 기록", async () => {
      const f = await makeTeam({ leader: "t" }); // 대상자가 팀장 (규칙 19)
      const { caseId, voteId, c } = await toVoting(f);
      const vote = await readVote(f.teamId, voteId);
      const now = vote.closesAt + 5 * 60 * 1000; // 마감 5분 뒤 처음 본 사람이 확정
      const d = await closeKickVote(f, voteId, [f.u.p, f.u.s, f.u.o, f.u.m], [], now);
      expect(d.outcome).toBe("passed");
      const after = await readCase(f.teamId, caseId);
      expect(after).toMatchObject({ status: "passed", cooldownUntil: null });
      expect(after.closedAt).toBe(vote.closesAt);
      const team = (await db().doc(`teams/${f.teamId}`).get()).data();
      expect(team?.memberUids).not.toContain(f.u.t.uid);
      expect(team?.removedUids).toContain(f.u.t.uid);
      expect(team?.leaderUid).toBe(f.u.o.uid); // 가장 먼저 들어온 팀원
      const member = (await db().doc(`teams/${f.teamId}/members/${f.u.t.uid}`).get()).data();
      expect(member).toMatchObject({ status: "removed", role: "member" });
      expect((await db().doc(`teams/${f.teamId}/members/${f.u.o.uid}`).get()).get("role")).toBe("leader");
      const k6 = (await db().doc(`teams/${f.teamId}/tasks/k6`).get()).data();
      expect(k6).toMatchObject({ assigneeUid: null, acceptance: "none", caseLock: null });
      const k1 = (await db().doc(`teams/${f.teamId}/tasks/k1`).get()).data();
      expect(k1).toMatchObject({ assigneeUid: null, acceptance: "none" });
      expect(await logTypes(f.teamId)).toEqual(expect.arrayContaining(["case.passed", "member.removed", "leader.transfer"]));
      expect(c.status).toBe("voting");

      // 같은 결과를 다시 반영해도 바뀌지 않는다 (멱등)
      await db().runTransaction(async (tx) => {
        await applyKickVoteResult(tx, f.teamId, vote, d, now + 1000);
      });
      expect((await logTypes(f.teamId)).filter((t) => t === "case.passed")).toHaveLength(1);

      // #27 추방된 본인은 팀에 못 들어가도 자기 사건 기록을 본다 (규칙 16)
      const mine = await call<{ case: Case; teamName: string; voteOutcome: string; names: Record<string, string> }>(myCaseRoute, {
        method: "GET",
        user: f.u.t,
        params: { caseId },
        path: `/api/me/cases/${caseId}?teamId=${f.teamId}`,
      });
      expect(mine.status).toBe(200);
      expect(mine.data.case.status).toBe("passed");
      expect(mine.data.voteOutcome).toBe("passed");
      expect(mine.data.names[f.u.p.uid]).toBe("민지");
      expect(mine.data.names[f.u.s.uid]).toBe("서준");
      const list = await call<{ cases: { caseId: string; member: boolean }[] }>(myCasesRoute, { method: "GET", user: f.u.t });
      expect(list.status).toBe(200);
      expect(list.data.cases.find((x) => x.caseId === caseId)?.member).toBe(false);
      // 대상자가 아닌 사람 · teamId 없음
      expect((await call(myCaseRoute, { method: "GET", user: f.u.p, params: { caseId }, path: `/x?teamId=${f.teamId}` })).status).toBe(404);
      expect((await call(myCaseRoute, { method: "GET", user: f.u.t, params: { caseId }, path: "/x" })).status).toBe(422);
    });
    it("부결(반대 1표): rejected, 쿨다운 = 마감 + 7일, 팀은 그대로 (규칙 10 · 12)", async () => {
      const f = await makeTeam();
      const { caseId, voteId } = await toVoting(f);
      const vote = await readVote(f.teamId, voteId);
      const d = await closeKickVote(f, voteId, [f.u.p, f.u.s, f.u.o], [f.u.m], vote.closesAt);
      expect(d.outcome).toBe("rejected");
      const c = await readCase(f.teamId, caseId);
      expect(c.status).toBe("rejected");
      expect(c.cooldownUntil).toBe(vote.closesAt + 7 * DAY);
      expect((await db().doc(`teams/${f.teamId}`).get()).get("memberUids")).toContain(f.u.t.uid);
      expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("caseLock")).toBeNull();
      await expect(proposeCase(f.u.o.uid, f.teamId, { targetUid: f.u.t.uid, reason: REASON }, vote.closesAt + DAY)).rejects.toMatchObject({ code: "CASE_COOLDOWN" });
    });
    it("미투표 1명이면 부결 (전원 참여가 아님)", async () => {
      const f = await makeTeam();
      const { caseId, voteId } = await toVoting(f);
      const vote = await readVote(f.teamId, voteId);
      await closeKickVote(f, voteId, [f.u.p, f.u.s, f.u.o], [], vote.closesAt);
      expect((await readCase(f.teamId, caseId)).status).toBe("rejected");
    });
    it("투표 문서가 확정됐는데 사건이 그대로면 동기화(#26)가 결과를 반영한다", async () => {
      const f = await makeTeam();
      const { caseId, voteId } = await toVoting(f);
      const vote = await readVote(f.teamId, voteId);
      await db().doc(`teams/${f.teamId}/votes/${voteId}`).update({
        status: "closed",
        votedUids: [f.u.p.uid],
        result: { outcome: "rejected", winnerOptionIds: [], finalizedAt: ts(vote.closesAt + 1000) },
      });
      const r = await act(syncRoute, f, caseId, f.u.o);
      expect(r.data.status).toBe("rejected");
    });
  });

  describe("팀원이 나갔을 때 (onMemberLeftCases)", () => {
    it("대상자가 나가면 '대상자 탈퇴로 종료', 열린 추방 투표는 취소 (9.1 #8)", async () => {
      const f = await makeTeam();
      const { caseId, voteId } = await toVoting(f);
      const left = await call(leaveRoute, { user: f.u.t, params: { teamId: f.teamId }, body: {} });
      expect(left.status).toBe(200);
      await onMemberLeftCases(f.teamId, f.u.t.uid, Date.now());
      const c = await readCase(f.teamId, caseId);
      expect(c).toMatchObject({ status: "target_left", cooldownUntil: null });
      expect((await readVote(f.teamId, voteId)).status).toBe("cancelled");
      expect(await logTypes(f.teamId)).toEqual(expect.arrayContaining(["case.target_left", "vote.cancel"]));
      // 추방(removedUids)은 아니지만, 바로 다시 들어오는 것은 정해진 시각까지 막는다 (보안 리뷰 H4)
      const team = await db().doc(`teams/${f.teamId}`).get();
      expect(team.get("removedUids")).not.toContain(f.u.t.uid);
      expect(team.get("rejoinBlockedUntil")?.[f.u.t.uid]).toBeGreaterThan(Date.now());
    });
    it("발의자가 재청 전에 나가면 철회로 처리 (재청 전이라 대상자 쿨다운 없음, 보안 리뷰 H3)", async () => {
      const f = await makeTeam();
      const p = await propose(f, f.u.p);
      await call(leaveRoute, { user: f.u.p, params: { teamId: f.teamId }, body: {} });
      await onMemberLeftCases(f.teamId, f.u.p.uid, Date.now());
      const c = await readCase(f.teamId, p.data.caseId);
      expect(c.status).toBe("withdrawn");
      expect(c.cooldownUntil).toBeNull();
    });
    it("재청 뒤 발의자가 나가면 사건은 그대로 (재청자가 이어서 진행)", async () => {
      const f = await makeTeam();
      const caseId = await toDefense(f);
      await call(leaveRoute, { user: f.u.p, params: { teamId: f.teamId }, body: {} });
      await onMemberLeftCases(f.teamId, f.u.p.uid, Date.now());
      expect((await readCase(f.teamId, caseId)).status).toBe("defense");
    });
  });
});
