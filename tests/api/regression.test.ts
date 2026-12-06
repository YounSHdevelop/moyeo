// 리뷰(docs/review/fable-review.md) 치명 · 높음 · 중간 시나리오의 서버(API) 회귀 테스트.
// 실제 Route Handler를 에뮬레이터 위에서 부른다. 시간 경과는 MOYEO_DEMO_NOW(서버 시계)로.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { DELETE as deleteMeRoute } from "@/app/api/me/route";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { POST as secondRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/second/route";
import { POST as openVoteRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/vote/route";
import { POST as withdrawRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/withdraw/route";
import { GET as eligibilityRoute } from "@/app/api/teams/[teamId]/cases/eligibility/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as inviteRoute } from "@/app/api/teams/[teamId]/invite/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { PATCH as profileRoute } from "@/app/api/teams/[teamId]/members/me/route";
import { DELETE as deleteTeamRoute, PATCH as updateTeamRoute } from "@/app/api/teams/[teamId]/route";
import { PUT as ballotRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/ballot/route";
import { POST as closeVoteRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/close/route";
import { POST as createVoteRoute } from "@/app/api/teams/[teamId]/votes/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { POST as createMeetingRoute } from "@/app/api/teams/[teamId]/meetings/route";
import { POST as createScheduleRoute } from "@/app/api/teams/[teamId]/schedules/route";
import { PUT as attendanceRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/attendance/[uid]/route";
import { PUT as notesRoute } from "@/app/api/teams/[teamId]/meetings/[meetingId]/notes/route";
import { POST as moveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/move/route";
import { PUT as assigneeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/assignee/route";
import { PUT as dueRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/due/route";
import { POST as addLinkRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/links/route";
import { DAY, HOUR, endOfKstDay, kstDateKey, kstParts } from "@/domain/date";
import { caseSchema } from "@/domain/schemas";
import type { Case } from "@/domain/types";
import { KICK_YES } from "@/domain/vote";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

const REASON = "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.";
const ROOT = path.resolve(__dirname, "../..");

/* ── 서버 시계 ──────────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
function setServerNow(ms: number) {
  const p = kstParts(ms);
  process.env.MOYEO_DEMO_NOW = `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
function resetServerNow() {
  delete process.env.MOYEO_DEMO_NOW;
}

/* ── 준비 ───────────────────────────────────────────────── */

type Key = "p" | "s" | "o" | "t" | "m";
const NAMES: Record<Key, string> = { p: "민지", s: "서준", o: "하은", t: "도윤", m: "윤서" };
let seq = 0;

export interface RegFixture {
  teamId: string;
  inviteCode: string;
  u: Record<Key, TestUser>;
}

function taskDoc(over: Record<string, unknown>, now: number) {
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

/** API로 팀을 만들고(p가 팀장) who의 나머지가 초대로 들어온 뒤, 대상자 t에게 근거(기한 넘긴 수락한 일)를 넣는다 */
async function makeTeam(who: Key[] = ["p", "s", "o", "t", "m"], opts: { dueAt?: number | null } = {}): Promise<RegFixture> {
  seq += 1;
  const list = await Promise.all((["p", "s", "o", "t", "m"] as Key[]).map((k) => newUser(k)));
  const u = Object.fromEntries((["p", "s", "o", "t", "m"] as Key[]).map((k, i) => [k, list[i]])) as Record<Key, TestUser>;
  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: u.p,
    body: { name: `회귀 ${seq}`, course: "", dueAt: opts.dueAt ?? null, nickname: NAMES.p },
  });
  expect(created.status).toBe(201);
  const { teamId, inviteCode } = created.data;
  for (const k of who.filter((x) => x !== "p")) {
    const j = await call(joinRoute, { user: u[k], params: { code: inviteCode }, body: { nickname: NAMES[k] } });
    expect(j.status).toBe(201);
  }
  const now = Date.now();
  if (who.includes("t")) {
    await db()
      .collection("teams")
      .doc(teamId)
      .collection("tasks")
      .doc("k6")
      .set(
        taskDoc(
          {
            title: "자료 조사 정리",
            status: "doing",
            assigneeUid: u.t.uid,
            acceptance: "accepted",
            assignedBy: u.p.uid,
            assignedAt: ts(now - 10 * DAY),
            acceptedAt: ts(now - 9 * DAY),
            dueAt: ts(endOfKstDay(now - 3 * DAY)),
          },
          now,
        ),
      );
  }
  return { teamId, inviteCode, u };
}

async function readCase(teamId: string, caseId: string): Promise<Case> {
  const snap = await db().doc(`teams/${teamId}/cases/${caseId}`).get();
  return caseSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}

const propose = (f: RegFixture, by: TestUser) =>
  call<{ caseId: string }>(proposeRoute, { user: by, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
const second = (f: RegFixture, by: TestUser, caseId: string) => call(secondRoute, { user: by, params: { teamId: f.teamId, caseId } });

/* ── 테스트 ─────────────────────────────────────────────── */

describe.skipIf(!EMULATOR)("API 회귀: 리뷰 높음 · 중간 (사건 · 팀 · 투표)", () => {
  beforeAll(() => {
    resetServerNow();
  });
  afterEach(() => {
    resetServerNow();
  });
  afterAll(() => {
    resetServerNow();
  });

  it("H3 재청 전 철회는 대상자 쿨다운 · 근거 소각이 없다 → 다른 팀원이 바로 다시 올릴 수 있다", async () => {
    const f = await makeTeam();
    const p = await propose(f, f.u.p);
    expect(p.status).toBe(201);
    const w = await call(withdrawRoute, { user: f.u.p, params: { teamId: f.teamId, caseId: p.data.caseId } });
    expect(w.status).toBe(200);
    const el = await call<{ allowed: boolean; evidence: unknown[] }>(eligibilityRoute, {
      method: "GET",
      user: f.u.s,
      params: { teamId: f.teamId },
      path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}`,
    });
    expect(el.data.allowed).toBe(true);
    expect(el.data.evidence.length).toBeGreaterThan(0);
    const again = await propose(f, f.u.s);
    expect(again.status).toBe(201);
  });

  it("H3 재청 전 철회한 발의자 본인은 7일 동안 같은 사람에게 다시 올릴 수 없다", async () => {
    const f = await makeTeam();
    const p = await propose(f, f.u.p);
    await call(withdrawRoute, { user: f.u.p, params: { teamId: f.teamId, caseId: p.data.caseId } });
    const again = await propose(f, f.u.p);
    expect(again.status).toBe(409);
    expect(again.error?.code).toBe("CASE_COOLDOWN");
  });

  it("H4 진행 중 사건의 대상자가 나갔다가 초대 링크로 바로 들어오면 403 REJOIN_BLOCKED", async () => {
    const f = await makeTeam();
    const p = await propose(f, f.u.p);
    expect((await second(f, f.u.s, p.data.caseId)).status).toBe(200);
    const left = await call(leaveRoute, { user: f.u.t, params: { teamId: f.teamId }, body: {} });
    expect(left.status).toBe(200);
    expect((await readCase(f.teamId, p.data.caseId)).status).toBe("target_left");
    const back = await call(joinRoute, { user: f.u.t, params: { code: f.inviteCode }, body: { nickname: "도윤" } });
    expect(back.status).toBe(403);
    expect(back.error?.code).toBe("REJOIN_BLOCKED");
  });

  it("H5 발의 뒤 들어온 사람은 재청할 수 없다", async () => {
    const f = await makeTeam(["p", "s", "t"]);
    const p = await propose(f, f.u.p);
    expect(p.status).toBe(201);
    const j = await call(joinRoute, { user: f.u.o, params: { code: f.inviteCode }, body: { nickname: "하은" } });
    expect(j.status).toBe(201);
    const s = await second(f, f.u.o, p.data.caseId);
    expect(s.status).toBe(403);
  });

  it("H5 3명 팀은 사건 중에 1명이 들어와도 추방 투표를 열 수 없다 (발의 시점 팀원 기준)", async () => {
    const f = await makeTeam(["p", "s", "t"]);
    const p = await propose(f, f.u.p);
    expect((await second(f, f.u.s, p.data.caseId)).status).toBe(200);
    const j = await call(joinRoute, { user: f.u.o, params: { code: f.inviteCode }, body: { nickname: "하은" } });
    expect(j.status).toBe(201);
    const c = await readCase(f.teamId, p.data.caseId);
    setServerNow((c.defenseDueAt as number) + HOUR);
    const v = await call(openVoteRoute, { user: f.u.p, params: { teamId: f.teamId, caseId: p.data.caseId } });
    expect(v.status).toBe(409);
    expect(v.error?.code).toBe("TEAM_TOO_SMALL");
  });

  it("H6 팀장이 발표일을 3일 안으로 당겨도 24시간 동안은 이전 발표일 기준으로 경고를 올릴 수 있고, 기록에 from · to가 남는다", async () => {
    const f = await makeTeam(undefined, { dueAt: endOfKstDay(Date.now() + 20 * DAY) });
    const before = Date.now();
    const pulled = endOfKstDay(Date.now() + 2 * DAY);
    const r = await call(updateTeamRoute, { method: "PATCH", user: f.u.p, params: { teamId: f.teamId }, body: { dueAt: pulled } });
    expect(r.status).toBe(200);
    const p = await propose(f, f.u.s);
    expect(p.status).toBe(201);
    const logs = await db().collection(`teams/${f.teamId}/logs`).where("type", "==", "team.edit").get();
    const edit = logs.docs.map((d) => d.data()).find((d) => d.data?.fields === "dueAt");
    expect(edit?.data?.to).toBe(pulled);
    expect(typeof edit?.data?.from).toBe("number");
    expect(before).toBeGreaterThan(0);
  });

  it("H7 members.uid 컬렉션 그룹 인덱스 설정이 있다", () => {
    const idx = JSON.parse(readFileSync(path.join(ROOT, "firestore.indexes.json"), "utf8")) as {
      fieldOverrides: Array<{ collectionGroup: string; fieldPath: string; indexes: Array<{ queryScope: string }> }>;
    };
    const o = idx.fieldOverrides.find((x) => x.collectionGroup === "members" && x.fieldPath === "uid");
    expect(o?.indexes.some((i) => i.queryScope === "COLLECTION_GROUP")).toBe(true);
  });

  it("H8 추방된 사람이 계정을 지우고 같은 이메일로 다시 가입해도 403 REMOVED_MEMBER", async () => {
    const f = await makeTeam();
    const p = await propose(f, f.u.p);
    expect((await second(f, f.u.s, p.data.caseId)).status).toBe(200);
    const c = await readCase(f.teamId, p.data.caseId);
    setServerNow((c.defenseDueAt as number) + HOUR);
    const opened = await call<{ voteId: string; closesAt: number }>(openVoteRoute, { user: f.u.p, params: { teamId: f.teamId, caseId: p.data.caseId } });
    expect(opened.status).toBe(201);
    for (const k of ["p", "s", "o", "m"] as Key[]) {
      const b = await call(ballotRoute, { method: "PUT", user: f.u[k], params: { teamId: f.teamId, voteId: opened.data.voteId }, body: { optionIds: [KICK_YES] } });
      expect(b.status).toBe(200);
    }
    setServerNow(opened.data.closesAt + HOUR);
    const closed = await call<{ result: { outcome: string } }>(closeVoteRoute, { user: f.u.p, params: { teamId: f.teamId, voteId: opened.data.voteId } });
    expect(closed.data.result.outcome).toBe("passed");
    resetServerNow();

    const del = await call(deleteMeRoute, { method: "DELETE", user: f.u.t });
    expect(del.status).toBe(200);
    // 같은 이메일로 다시 가입 → 새 uid
    const res = await fetch(`http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: f.u.t.email, password: "moyeo1234", returnSecureToken: true }),
    });
    const body = (await res.json()) as { idToken: string; localId: string };
    expect(body.localId).not.toBe(f.u.t.uid);
    const reborn: TestUser = { uid: body.localId, token: body.idToken, email: f.u.t.email };
    const inv = await call<{ inviteCode: string }>(inviteRoute, { user: await leaderOf(f), params: { teamId: f.teamId } });
    const j = await call(joinRoute, { user: reborn, params: { code: inv.data.inviteCode }, body: { nickname: "새 도윤" } });
    expect(j.status).toBe(403);
    expect(j.error?.code).toBe("REMOVED_MEMBER");
    // 원문 이메일은 팀 문서에 없다
    const team = await db().doc(`teams/${f.teamId}`).get();
    expect(JSON.stringify(team.data())).not.toContain(f.u.t.email);
  });

  it("M1 · M2 '투표한 뒤 공개' · 익명 투표의 득표수는 마감 전 투표 문서에 없다", async () => {
    const f = await makeTeam(["p", "s", "o"]);
    const mk = (anonymous: boolean, resultVisibility: string) =>
      call<{ voteId: string }>(createVoteRoute, {
        user: f.u.p,
        params: { teamId: f.teamId },
        body: {
          type: "agenda",
          title: `투표 ${resultVisibility} ${anonymous}`,
          description: "",
          options: [{ label: "가" }, { label: "나" }],
          multiple: false,
          anonymous,
          allowAddOption: false,
          resultVisibility,
          closesAt: Date.now() + 2 * DAY,
        },
      });
    const afterVote = await mk(false, "afterVote");
    const anon = await mk(true, "always");
    for (const v of [afterVote.data.voteId, anon.data.voteId]) {
      const doc0 = await db().doc(`teams/${f.teamId}/votes/${v}`).get();
      const opt = (doc0.get("options") as Array<{ id: string }>)[0].id;
      const b = await call(ballotRoute, { method: "PUT", user: f.u.p, params: { teamId: f.teamId, voteId: v }, body: { optionIds: [opt] } });
      expect(b.status).toBe(200);
      const after = await db().doc(`teams/${f.teamId}/votes/${v}`).get();
      expect(after.get("tally")).toEqual({});
    }
  });

  it("M6 닉네임 변경은 기록(from · to)으로 남고, 진행 중 사건의 당사자는 이름을 바꿀 수 없다", async () => {
    const f = await makeTeam();
    const r = await call(profileRoute, { method: "PATCH", user: f.u.o, params: { teamId: f.teamId }, body: { nickname: "하은2" } });
    expect(r.status).toBe(200);
    const logs = await db().collection(`teams/${f.teamId}/logs`).where("type", "==", "member.rename").get();
    expect(logs.docs.map((d) => d.get("data"))).toContainEqual(expect.objectContaining({ from: "하은", to: "하은2" }));
    const p = await propose(f, f.u.p);
    expect(p.status).toBe(201);
    const blocked = await call(profileRoute, { method: "PATCH", user: f.u.t, params: { teamId: f.teamId }, body: { nickname: "도윤." } });
    expect(blocked.status).toBe(409);
  });

  it("M6 보이지 않는 차이(공백 · 전각)만 다른 닉네임은 같은 이름으로 본다", async () => {
    const f = await makeTeam(["p", "s"]);
    const r = await call(profileRoute, { method: "PATCH", user: f.u.s, params: { teamId: f.teamId }, body: { nickname: "민 지" } });
    expect(r.status).toBe(409);
    expect(r.error?.code).toBe("NICKNAME_TAKEN");
  });

  it("L6 삭제 유예 중에는 초대 재발급 · 팀장 위임이 막힌다", async () => {
    const f = await makeTeam(["p", "s"]);
    const del = await call(deleteTeamRoute, { method: "DELETE", user: f.u.p, params: { teamId: f.teamId }, body: { confirmName: `회귀 ${seq}` } });
    expect(del.status).toBe(200);
    const inv = await call(inviteRoute, { user: f.u.p, params: { teamId: f.teamId } });
    expect(inv.status).toBe(409);
    expect(inv.error?.code).toBe("TEAM_PENDING_DELETE");
  });

  it("L2 발의하면 팀 문서에 진행 중 사건 ID(activeCaseId)가 같은 트랜잭션으로 기록되고, 끝나면 지워진다", async () => {
    const f = await makeTeam();
    const p = await propose(f, f.u.p);
    expect((await db().doc(`teams/${f.teamId}`).get()).get("activeCaseId")).toBe(p.data.caseId);
    await call(withdrawRoute, { user: f.u.p, params: { teamId: f.teamId, caseId: p.data.caseId } });
    expect((await db().doc(`teams/${f.teamId}`).get()).get("activeCaseId") ?? null).toBeNull();
  });
});

async function leaderOf(f: RegFixture): Promise<TestUser> {
  const team = await db().doc(`teams/${f.teamId}`).get();
  const leader = team.get("leaderUid") as string;
  return (Object.values(f.u).find((x) => x.uid === leader) ?? f.u.p) as TestUser;
}

/* ── 2부: 치명 C1~C3 · 높음 H1 · H2 · 중간 M3 — 서버로 옮긴 쓰기 경로 (브라우저 직접 쓰기 거부는 tests/rules/regression.test.ts) ── */

describe.skipIf(!EMULATOR)("API 회귀: 리뷰 치명 · 높음 (서버로 옮긴 쓰기)", () => {
  afterEach(() => resetServerNow());

  it("C1 지난 시각(23시간 59분 전)으로 만든 회의는 기록용 — 남을 불참으로 적어도 경고 근거가 되지 않는다", async () => {
    const f = await makeTeam();
    const now = Date.now();
    for (const i of [1, 2]) {
      const m = await call<{ meetingId: string }>(createMeetingRoute, {
        user: f.u.s,
        params: { teamId: f.teamId },
        body: { title: `긴급 회의 ${i}`, heldAt: now - DAY + 60_000 * i, endAt: null, place: "" },
      });
      expect(m.status).toBe(201);
      expect((await db().doc(`teams/${f.teamId}/meetings/${m.data.meetingId}`).get()).get("backdated")).toBe(true);
      await call(attendanceRoute, { method: "PUT", user: f.u.s, params: { teamId: f.teamId, meetingId: m.data.meetingId, uid: f.u.s.uid }, body: { value: "present" } });
      const a = await call(attendanceRoute, { method: "PUT", user: f.u.s, params: { teamId: f.teamId, meetingId: m.data.meetingId, uid: f.u.t.uid }, body: { value: "absent" } });
      expect(a.status).toBe(200);
    }
    setServerNow(now + 2 * DAY);
    const el = await call<{ evidence: Array<{ kind: string }> }>(eligibilityRoute, {
      method: "GET",
      user: f.u.s,
      params: { teamId: f.teamId },
      path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}`,
    });
    expect(el.data.evidence.some((e) => e.kind === "meeting_absence")).toBe(false);
  });

  it("C2 남의 완료 카드를 되돌리거나 담당을 나로 바꾸지 못하고, 리포트 완료 수는 완료한 사람(completedBy) 기준", async () => {
    const f = await makeTeam(["p", "s", "o", "t"]);
    const ref = db().doc(`teams/${f.teamId}/tasks/kDone`);
    await ref.set({ ...(await db().doc(`teams/${f.teamId}/tasks/k6`).get()).data(), title: "끝낸 일", dueAt: ts(Date.now() + DAY) });
    const params = { teamId: f.teamId, taskId: "kDone" };
    expect((await call(moveRoute, { user: f.u.t, params, body: { status: "done", order: 1 } })).status).toBe(200);
    expect((await call(moveRoute, { user: f.u.s, params, body: { status: "doing", order: 1, reason: "다시" } })).status).toBe(403);
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.s, params, body: { assigneeUid: f.u.s.uid } })).status).toBe(409);
    const snap = await ref.get();
    expect(snap.get("completedBy")).toBe(f.u.t.uid);
    // 리포트 완료 수가 completedBy를 따르는 것은 tests/unit/report.test.ts (C2)
  });

  it("C3 지난 회의 메모 덮어쓰기는 기록(meeting.edit)과 이전 버전이 남는다 · 기록 종류는 서버가 정한다", async () => {
    const f = await makeTeam(["p", "s", "t"]);
    const m = await call<{ meetingId: string }>(createMeetingRoute, { user: f.u.p, params: { teamId: f.teamId }, body: { title: "회의", heldAt: Date.now() - HOUR, endAt: null, place: "" } });
    const mp = { teamId: f.teamId, meetingId: m.data.meetingId };
    await call(notesRoute, { method: "PUT", user: f.u.p, params: mp, body: { notes: "중요한 회의록", baseVersion: 0 } });
    const r = await call(notesRoute, { method: "PUT", user: f.u.s, params: mp, body: { notes: "", baseVersion: 1, type: "comment.delete" } });
    expect(r.status).toBe(200);
    const meeting = await db().doc(`teams/${f.teamId}/meetings/${m.data.meetingId}`).get();
    const log = (await db().doc(`teams/${f.teamId}/logs/${meeting.get("lastLogId")}`).get()).data();
    expect(log).toMatchObject({ type: "meeting.edit", actorUid: f.u.s.uid, data: { fields: "notes" } });
    const versions = await meeting.ref.collection("noteVersions").get();
    expect(versions.docs.map((d) => d.get("notes"))).toContain("중요한 회의록");
  });

  it("H1 형식이 틀린 값은 서버가 거부하고, 예전에 망가진 카드도 근거 판정에 들어간다", async () => {
    const f = await makeTeam();
    const bad = await call(moveRoute, { user: f.u.t, params: { teamId: f.teamId, taskId: "k6" }, rawBody: '{"status":"doing","order":"NaN"}' });
    expect(bad.status).toBe(422);
    // 예전 브라우저 쓰기로 이미 망가진 문서 (links에 문자열)
    await db().doc(`teams/${f.teamId}/tasks/k6`).update({ links: ["junk"], order: "x" });
    const el = await call<{ evidence: Array<{ kind: string; refId: string }> }>(eligibilityRoute, {
      method: "GET",
      user: f.u.s,
      params: { teamId: f.teamId },
      path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}`,
    });
    expect(el.data.evidence.some((e) => e.refId === "k6")).toBe(true);
  });

  it("H2 담당자가 이미 지난 자기 마감을 30일 뒤로 미루기 → 409", async () => {
    const f = await makeTeam();
    const r = await call(dueRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, taskId: "k6" }, body: { dueAt: Date.now() + 30 * DAY } });
    expect(r.status).toBe(409);
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.t, params: { teamId: f.teamId, taskId: "k6" }, body: { assigneeUid: null } })).status).toBe(409);
  });

  it("H2 발의(재청 전)된 근거 카드는 팀장 · 만든 사람도 마감을 못 바꾼다", async () => {
    const f = await makeTeam();
    expect((await propose(f, f.u.p)).status).toBe(201);
    const r = await call(dueRoute, { method: "PUT", user: f.u.p, params: { teamId: f.teamId, taskId: "k6" }, body: { dueAt: Date.now() + 30 * DAY } });
    expect(r.status).toBe(409);
  });

  it("M3 javascript: 주소 · 남의 이름으로 링크 올리기 → 422 · addedBy는 올린 사람", async () => {
    const f = await makeTeam(["p", "s", "t"]);
    const params = { teamId: f.teamId, taskId: "k6" };
    expect((await call(addLinkRoute, { user: f.u.s, params, body: { url: "javascript:alert(1)", title: "결과물" } })).status).toBe(422);
    expect((await call(addLinkRoute, { user: f.u.s, params, body: { url: "https://a.b/c", title: "결과물", addedBy: f.u.t.uid } })).status).toBe(200);
    expect((await db().doc(`teams/${f.teamId}/tasks/k6`).get()).get("links")[0].addedBy).toBe(f.u.s.uid);
  });
});

/* ── 3부: QA가 찾은 서버 문제 (2026-12-05) ── */

describe.skipIf(!EMULATOR)("API 회귀: QA — 시연 시계 · 일정 입력 마감", () => {
  afterEach(() => resetServerNow());

  it("QA1 시연 시계를 켜면 팀 만들기 · 가입 · 할 일 기록의 createdAt도 시연 시각(서버가 쓰는 모든 시각이 같은 시계)", async () => {
    const demo = Date.now() - 9 * DAY;
    setServerNow(demo);
    const f = await makeTeam();
    const team = normalizeTimestamps((await db().doc(`teams/${f.teamId}`).get()).data()) as Record<string, number>;
    const logs = await db().collection(`teams/${f.teamId}/logs`).get();
    expect(logs.size).toBeGreaterThan(0);
    for (const l of logs.docs) {
      const at = (l.get("createdAt") as { toMillis(): number }).toMillis();
      expect(Math.abs(at - demo)).toBeLessThan(5 * 60_000);
    }
    expect(Math.abs(team.createdAt - demo)).toBeLessThan(5 * 60_000);
  });

  it("QA2 밤 23시에 만든 다음 날 시작 일정 — 입력 마감 기본값은 지금 + 24시간 이후 · closesAt을 직접 줄 수 있다", async () => {
    const f = await makeTeam();
    const base = endOfKstDay(Date.now() + DAY) - HOUR + 60_000; // 내일 23:00 (KST)
    setServerNow(base);
    const days = Array.from({ length: 7 }, (_, i) => kstDateKey(base + (i + 1) * DAY));
    const s = await call<{ scheduleId: string }>(createScheduleRoute, {
      user: f.u.s,
      params: { teamId: f.teamId },
      body: { title: "밤에 만든 일정", days, startHour: 9, endHour: 22 },
    });
    expect(s.status).toBe(201);
    const doc1 = normalizeTimestamps((await db().doc(`teams/${f.teamId}/schedules/${s.data.scheduleId}`).get()).data()) as Record<string, number>;
    expect(doc1.closesAt).toBeGreaterThanOrEqual(base + DAY - 60_000);
    const custom = base + 3 * DAY;
    const s2 = await call<{ scheduleId: string }>(createScheduleRoute, {
      user: f.u.s,
      params: { teamId: f.teamId },
      body: { title: "마감 직접", days, startHour: 9, endHour: 22, closesAt: custom },
    });
    expect(s2.status).toBe(201);
    const doc2 = normalizeTimestamps((await db().doc(`teams/${f.teamId}/schedules/${s2.data.scheduleId}`).get()).data()) as Record<string, number>;
    expect(doc2.closesAt).toBe(custom);
    const past = await call(createScheduleRoute, { user: f.u.s, params: { teamId: f.teamId }, body: { title: "지난 마감", days, startHour: 9, endHour: 22, closesAt: base - HOUR } });
    expect(past.status).toBe(422);
  });
});
