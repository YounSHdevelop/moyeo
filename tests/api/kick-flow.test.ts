// 추방 흐름 통합 테스트 (사건 #19~#27 ↔ 투표 #15 · #17 · #18 ↔ 팀 #9 · #12).
// 실제 Route Handler만 불러서 끝까지 간다: 민지 발의 → 서준 재청 → 도윤 소명 → (시간 경과) → 투표 열기
// → 4명 찬성 → 마감 → 가결 → 도윤은 팀에 못 들어감 · /me 사건 기록에는 보임 · 맡던 미완료 일 담당 해제
// → 진행 중이던 다른 투표의 투표권자에서 빠지고 정족수 재계산. 부결(반대 1표) → 쿨다운. 대상자가 나가면 투표 취소.
//
// 시간 경과: 서버 시계(src/server/clock.ts)는 에뮬레이터에서 MOYEO_DEMO_NOW(한국 시간 "YYYY-MM-DDTHH:mm")를 읽으므로
// 테스트 안에서 이 값을 미래로 바꿔 "며칠 뒤"의 요청을 보낸다.
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { GET as myCaseRoute } from "@/app/api/me/cases/[caseId]/route";
import { GET as myCasesRoute } from "@/app/api/me/cases/route";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { PUT as defenseRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/defense/route";
import { POST as secondRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/second/route";
import { POST as openVoteRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/vote/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { POST as syncRoute } from "@/app/api/teams/[teamId]/sync/route";
import { PUT as ballotRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/ballot/route";
import { POST as closeRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/close/route";
import { DELETE as cancelRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/route";
import { POST as createVoteRoute } from "@/app/api/teams/[teamId]/votes/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { DAY, HOUR, endOfKstDay, kstParts } from "@/domain/date";
import { caseSchema, taskSchema, voteSchema } from "@/domain/schemas";
import type { Case, Task, Vote } from "@/domain/types";
import { KICK_NO, KICK_YES, quorumFor } from "@/domain/vote";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

const REASON = "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.";
type Key = "minji" | "seojun" | "haeun" | "doyun" | "me";
const NAMES: Record<Key, string> = { minji: "민지", seojun: "서준", haeun: "하은", doyun: "도윤", me: "윤서" };

/* ── 서버 시계 조작 ─────────────────────────────────────── */

const pad = (n: number) => String(n).padStart(2, "0");
/** 서버의 "지금"을 이 시각(ms)으로 (분 단위, 이후로는 실제 시간만큼 흐른다) */
function setServerNow(ms: number) {
  const p = kstParts(ms);
  process.env.MOYEO_DEMO_NOW = `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
function resetServerNow() {
  delete process.env.MOYEO_DEMO_NOW;
}

/* ── 읽기 도우미 ────────────────────────────────────────── */

async function readCase(teamId: string, caseId: string): Promise<Case> {
  const snap = await db().doc(`teams/${teamId}/cases/${caseId}`).get();
  return caseSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}
async function readVote(teamId: string, voteId: string): Promise<Vote> {
  const snap = await db().doc(`teams/${teamId}/votes/${voteId}`).get();
  return voteSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}
async function readTask(teamId: string, taskId: string): Promise<Task> {
  const snap = await db().doc(`teams/${teamId}/tasks/${taskId}`).get();
  return taskSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
}
async function logTypes(teamId: string): Promise<string[]> {
  const snap = await db().collection(`teams/${teamId}/logs`).get();
  return snap.docs.map((d) => d.get("type") as string);
}

/* ── 준비: API로 팀을 만들고 초대로 4명이 들어온 뒤, 도윤의 근거 기록을 넣는다 ── */

interface Fixture {
  teamId: string;
  inviteCode: string;
  u: Record<Key, TestUser>;
  /** 민지가 만든 진행 중 안건 투표 (투표권자 5명) */
  agendaVoteId: string;
}

let seq = 0;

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

async function makeTeam(): Promise<Fixture> {
  seq += 1;
  const keys: Key[] = ["minji", "seojun", "haeun", "doyun", "me"];
  const list = await Promise.all(keys.map((k) => newUser(k)));
  const u = Object.fromEntries(keys.map((k, i) => [k, list[i]])) as Record<Key, TestUser>;

  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: u.minji,
    body: { name: `추방 흐름 ${seq}`, course: "고급웹프로그래밍", dueAt: null, nickname: NAMES.minji },
  });
  expect(created.status).toBe(201);
  const { teamId, inviteCode } = created.data;
  for (const k of keys.slice(1)) {
    const j = await call(joinRoute, { user: u[k], params: { code: inviteCode }, body: { nickname: NAMES[k] } });
    expect(j.status).toBe(201);
  }

  // 도윤의 기록: 수락한 일 기한 지남(근거) + 2 · 3 · 4차 회의 연속 불참(근거) + 수락 대기 일 + 완료한 일
  const now = Date.now();
  const teamRef = db().collection("teams").doc(teamId);
  const batch = db().batch();
  const doyun = u.doyun.uid;
  batch.set(
    teamRef.collection("tasks").doc("k6"),
    taskDoc(
      {
        title: "자료 조사 정리",
        status: "doing",
        assigneeUid: doyun,
        acceptance: "accepted",
        assignedBy: u.minji.uid,
        assignedAt: ts(now - 10 * DAY),
        acceptedAt: ts(now - 9 * DAY),
        dueAt: ts(endOfKstDay(now - 3 * DAY)),
      },
      now,
    ),
  );
  batch.set(
    teamRef.collection("tasks").doc("k1"),
    taskDoc({ title: "발표 대본 초안", assigneeUid: doyun, acceptance: "pending", assignedBy: u.minji.uid, assignedAt: ts(now - 6 * DAY) }, now),
  );
  batch.set(
    teamRef.collection("tasks").doc("k9"),
    taskDoc(
      {
        title: "참고 문헌 목록",
        status: "done",
        assigneeUid: doyun,
        acceptance: "accepted",
        assignedBy: doyun,
        assignedAt: ts(now - 12 * DAY),
        acceptedAt: ts(now - 12 * DAY),
        completedAt: ts(now - 11 * DAY),
      },
      now,
    ),
  );
  [14, 11, 8, 5].forEach((daysAgo, i) => {
    const heldAt = now - daysAgo * DAY;
    const attendance: Record<string, string> = {};
    for (const k of keys) attendance[u[k].uid] = k === "doyun" && i > 0 ? "absent" : "present";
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
      createdBy: u.minji.uid,
      createdAt: ts(heldAt),
      updatedAt: ts(heldAt),
      lastLogId: "seed",
    });
  });
  await batch.commit();

  // 사건과 상관없는 진행 중 투표 (13일 뒤 마감) — 추방 · 탈퇴 뒤 투표권자 정리 확인용
  const v = await call<{ voteId: string }>(createVoteRoute, {
    user: u.minji,
    params: { teamId },
    body: {
      type: "agenda",
      title: "발표 순서",
      description: "",
      options: [{ label: "기획 먼저" }, { label: "시연 먼저" }],
      multiple: false,
      anonymous: false,
      allowAddOption: false,
      resultVisibility: "always",
      closesAt: now + 13 * DAY,
    },
  });
  expect(v.status).toBe(201);
  return { teamId, inviteCode, u, agendaVoteId: v.data.voteId };
}

/** 민지 발의 → 서준 재청 → 도윤 소명 → 소명 기한 뒤 민지가 투표 열기 */
async function toVoting(f: Fixture): Promise<{ caseId: string; voteId: string; c: Case; vote: Vote }> {
  const p = await call<{ caseId: string; status: string }>(proposeRoute, {
    user: f.u.minji,
    params: { teamId: f.teamId },
    body: { targetUid: f.u.doyun.uid, reason: REASON },
  });
  expect(p.status).toBe(201);
  const caseId = p.data.caseId;

  const s = await call<{ status: string }>(secondRoute, { user: f.u.seojun, params: { teamId: f.teamId, caseId } });
  expect(s.status).toBe(200);
  expect(s.data.status).toBe("defense");

  const d = await call(defenseRoute, {
    method: "PUT",
    user: f.u.doyun,
    params: { teamId: f.teamId, caseId },
    body: { body: "알바 일정이 겹쳐 연락이 늦었습니다. 자료 조사는 금요일까지 올리겠습니다." },
  });
  expect(d.status).toBe(200);

  // 소명 기간에는 투표를 열 수 없다
  const early = await call(openVoteRoute, { user: f.u.minji, params: { teamId: f.teamId, caseId } });
  expect(early.status).toBe(409);

  // 소명 기한이 지난 뒤 (검토 기간)
  const c = await readCase(f.teamId, caseId);
  expect(c.defense?.body).toContain("알바");
  setServerNow((c.defenseDueAt as number) + HOUR);
  const o = await call<{ voteId: string; closesAt: number }>(openVoteRoute, { user: f.u.minji, params: { teamId: f.teamId, caseId } });
  expect(o.status).toBe(201);
  const vote = await readVote(f.teamId, o.data.voteId);
  expect(vote.type).toBe("kick");
  expect(vote.eligibleUids.sort()).toEqual([f.u.minji.uid, f.u.seojun.uid, f.u.haeun.uid, f.u.me.uid].sort());
  return { caseId, voteId: o.data.voteId, c: await readCase(f.teamId, caseId), vote };
}

const ballot = (f: Fixture, voteId: string, who: TestUser, choice: string) =>
  call<{ autoClosed: boolean }>(ballotRoute, { method: "PUT", user: who, params: { teamId: f.teamId, voteId }, body: { optionIds: [choice] } });

describe.skipIf(!EMULATOR)("추방 흐름 (사건 ↔ 투표 ↔ 팀, Route Handler만)", () => {
  const prevRate = process.env.MOYEO_DISABLE_RATE_LIMIT;
  beforeAll(() => {
    process.env.MOYEO_DISABLE_RATE_LIMIT = "1";
  });
  afterEach(() => resetServerNow());
  afterAll(() => {
    resetServerNow();
    if (prevRate === undefined) delete process.env.MOYEO_DISABLE_RATE_LIMIT;
    else process.env.MOYEO_DISABLE_RATE_LIMIT = prevRate;
  });

  it("가결: 4명 찬성 → 마감 → 도윤 팀에서 제외 · 재가입 불가 · /me 기록 · 담당 해제 · 다른 투표 투표권자 정리", async () => {
    const f = await makeTeam();
    const { caseId, voteId, vote } = await toVoting(f);

    // 사건 화면의 [찬성] = PUT ballot { optionIds: ["yes"] }
    for (const k of ["minji", "seojun", "haeun", "me"] as const) {
      const b = await ballot(f, voteId, f.u[k], KICK_YES);
      expect(b.status).toBe(200);
      expect(b.data.autoClosed).toBe(false); // 추방 투표는 전원 투표해도 조기 마감 없음
    }
    // 대상자는 투표권이 없다
    expect((await ballot(f, voteId, f.u.doyun, KICK_NO)).error?.code).toBe("NOT_ELIGIBLE");
    // 추방 투표는 사람이 취소할 수 없다 (#18 → 403)
    const cancel = await call(cancelRoute, { method: "DELETE", user: f.u.minji, params: { teamId: f.teamId, voteId } });
    expect(cancel.status).toBe(403);
    expect(cancel.error?.code).toBe("FORBIDDEN");
    // 마감 전 마감 요청은 409
    expect((await call(closeRoute, { user: f.u.minji, params: { teamId: f.teamId, voteId } })).error?.code).toBe("VOTE_NOT_ENDED");

    // 48시간 뒤 마감 (#17)
    setServerNow(vote.closesAt + 10 * 60 * 1000);
    const closed = await call<{ status: string; result: { outcome: string } }>(closeRoute, { user: f.u.seojun, params: { teamId: f.teamId, voteId } });
    expect(closed.status).toBe(200);
    expect(closed.data.result.outcome).toBe("passed");
    // 두 번 눌러도 결과는 하나
    const again = await call<{ result: { outcome: string } }>(closeRoute, { user: f.u.haeun, params: { teamId: f.teamId, voteId } });
    expect(again.data.result.outcome).toBe("passed");

    // 사건 · 팀
    const c = await readCase(f.teamId, caseId);
    expect(c.status).toBe("passed");
    const team = (await db().doc(`teams/${f.teamId}`).get()).data() ?? {};
    expect(team.memberUids).not.toContain(f.u.doyun.uid);
    expect(team.removedUids).toContain(f.u.doyun.uid);
    expect((await db().doc(`teams/${f.teamId}/members/${f.u.doyun.uid}`).get()).get("status")).toBe("removed");
    // 추방 투표 득표수는 끝까지 공개하지 않는다
    const kv = await readVote(f.teamId, voteId);
    expect(kv.tally).toEqual({});

    // 도윤: 팀 API 접근 불가 · 같은 초대 코드로 재가입 불가
    expect((await call(syncRoute, { user: f.u.doyun, params: { teamId: f.teamId } })).status).toBe(404);
    const rejoin = await call(joinRoute, { user: f.u.doyun, params: { code: f.inviteCode }, body: { nickname: "도윤" } });
    expect(rejoin.status).toBe(403);
    expect(rejoin.error?.code).toBe("REMOVED_MEMBER");

    // 도윤: /me 사건 기록에는 보인다
    const mine = await call<{ cases: Array<{ caseId: string; status: string; member: boolean }> }>(myCasesRoute, { method: "GET", user: f.u.doyun });
    expect(mine.status).toBe(200);
    expect(mine.data.cases).toEqual(expect.arrayContaining([expect.objectContaining({ caseId, status: "passed", member: false })]));
    const one = await call<{ case: Case; voteOutcome: string }>(myCaseRoute, {
      method: "GET",
      user: f.u.doyun,
      params: { caseId },
      path: `/api/me/cases/${caseId}?teamId=${f.teamId}`,
    });
    expect(one.status).toBe(200);
    expect(one.data.voteOutcome).toBe("passed");

    // 도윤이 맡던 미완료 일은 담당 해제, 완료한 일은 이름이 남는다
    const k6 = await readTask(f.teamId, "k6");
    expect(k6.assigneeUid).toBeNull();
    expect(k6.acceptance).toBe("none");
    expect(k6.caseLock).toBeNull();
    expect((await readTask(f.teamId, "k1")).assigneeUid).toBeNull();
    expect((await readTask(f.teamId, "k9")).assigneeUid).toBe(f.u.doyun.uid);

    // 진행 중이던 안건 투표: 투표권자에서 빠지고 정족수 재계산 (4명 → 과반 3)
    const agenda = await readVote(f.teamId, f.agendaVoteId);
    expect(agenda.status).toBe("open");
    expect(agenda.eligibleUids).not.toContain(f.u.doyun.uid);
    expect(agenda.eligibleUids).toHaveLength(4);
    expect(agenda.quorum).toBe(quorumFor("agenda", 4));

    const types = await logTypes(f.teamId);
    expect(types).toEqual(expect.arrayContaining(["case.propose", "case.second", "case.defense", "case.vote_open", "case.passed", "member.removed", "vote.close"]));
  });

  it("부결: 반대 1표 → rejected, 쿨다운 = 마감 + 7일, 도윤은 팀에 남음 (팀 동기화 #12가 마감)", async () => {
    const f = await makeTeam();
    const { caseId, voteId, vote } = await toVoting(f);
    for (const k of ["minji", "seojun", "haeun"] as const) expect((await ballot(f, voteId, f.u[k], KICK_YES)).status).toBe(200);
    expect((await ballot(f, voteId, f.u.me, KICK_NO)).status).toBe(200);

    // 마감 시각이 지난 뒤 누군가 팀 화면에 들어오면(#12 동기화) 확정된다
    setServerNow(vote.closesAt + 10 * 60 * 1000);
    const sync = await call(syncRoute, { user: f.u.haeun, params: { teamId: f.teamId } });
    expect(sync.status).toBe(200);
    const v = await readVote(f.teamId, voteId);
    expect(v.status).toBe("closed");
    expect(v.result?.outcome).toBe("rejected");
    const c = await readCase(f.teamId, caseId);
    expect(c.status).toBe("rejected");
    expect(c.cooldownUntil).toBe(vote.closesAt + 7 * DAY);

    const team = (await db().doc(`teams/${f.teamId}`).get()).data() ?? {};
    expect(team.memberUids).toContain(f.u.doyun.uid);
    expect((await readVote(f.teamId, f.agendaVoteId)).eligibleUids).toContain(f.u.doyun.uid);
    expect((await readTask(f.teamId, "k1")).assigneeUid).toBe(f.u.doyun.uid);
    expect((await readTask(f.teamId, "k6")).caseLock).toBeNull(); // 근거 카드 잠금 해제

    // 쿨다운 동안 같은 사람에게 다시 경고를 올릴 수 없다
    const again = await call(proposeRoute, { user: f.u.haeun, params: { teamId: f.teamId }, body: { targetUid: f.u.doyun.uid, reason: REASON } });
    expect(again.status).toBe(409);
    expect(again.error?.code).toBe("CASE_COOLDOWN");
  });

  it("투표 중 대상자가 스스로 나가면: 추방 투표 취소 · 사건 '대상자 탈퇴로 종료' · 다른 투표 투표권자 정리 (9.1 #8)", async () => {
    const f = await makeTeam();
    const { caseId, voteId } = await toVoting(f);
    expect((await ballot(f, voteId, f.u.minji, KICK_YES)).status).toBe(200);

    const left = await call(leaveRoute, { user: f.u.doyun, params: { teamId: f.teamId }, body: {} });
    expect(left.status).toBe(200);
    expect((await readVote(f.teamId, voteId)).status).toBe("cancelled");
    expect((await readCase(f.teamId, caseId)).status).toBe("target_left");
    const agenda = await readVote(f.teamId, f.agendaVoteId);
    expect(agenda.eligibleUids).not.toContain(f.u.doyun.uid);
    expect(agenda.quorum).toBe(quorumFor("agenda", 4));
    // 보안 리뷰 H4: 나갔다가 바로 들어와 경고를 지우는 것을 막는다 — 종료 + 7일(투표 마감이 더 늦으면 그때)까지 재가입 불가
    const rejoin = await call(joinRoute, { user: f.u.doyun, params: { code: f.inviteCode }, body: { nickname: "도윤" } });
    expect(rejoin.status).toBe(403);
    expect(rejoin.error?.code).toBe("REJOIN_BLOCKED");
    const blocked = (await db().doc(`teams/${f.teamId}`).get()).get("rejoinBlockedUntil") as Record<string, number>;
    expect(blocked[f.u.doyun.uid]).toBeGreaterThanOrEqual(Date.now() + 7 * DAY - 60_000);
    // 취소된 투표 · 끝난 사건은 그대로 (동기화를 여러 번 불러도 같다)
    await call(syncRoute, { user: f.u.minji, params: { teamId: f.teamId } });
    await call(syncRoute, { user: f.u.minji, params: { teamId: f.teamId } });
    expect((await readVote(f.teamId, voteId)).status).toBe("cancelled");
    expect((await readCase(f.teamId, caseId)).status).toBe("target_left");
  });

  it("남은 투표권자 전원이 이미 투표했으면 한 명이 나갈 때 자동 마감된다 (9.1 #7)", async () => {
    const f = await makeTeam();
    const vote = await readVote(f.teamId, f.agendaVoteId);
    const [a, b] = vote.options;
    for (const k of ["minji", "seojun", "haeun", "doyun"] as const) {
      const r = await call(ballotRoute, { method: "PUT", user: f.u[k], params: { teamId: f.teamId, voteId: f.agendaVoteId }, body: { optionIds: [k === "doyun" ? b.id : a.id] } });
      expect(r.status).toBe(200);
    }
    expect((await readVote(f.teamId, f.agendaVoteId)).status).toBe("open");
    const left = await call(leaveRoute, { user: f.u.me, params: { teamId: f.teamId }, body: {} });
    expect(left.status).toBe(200);
    const after = await readVote(f.teamId, f.agendaVoteId);
    expect(after.status).toBe("closed");
    expect(after.result?.outcome).toBe("decided");
    expect(after.result?.winnerOptionIds).toEqual([a.id]);
  });
});
