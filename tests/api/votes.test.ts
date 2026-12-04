// 투표 API 테스트 (8.4 #14~#18, 9.1 #1~#10, 9.5 ② "투표하기" 표). 에뮬레이터가 없으면 건너뛴다.
// 실행: npx firebase-tools@15 emulators:exec --config firebase.votes.json --only auth,firestore --project demo-moyeo "npx vitest run tests/api/votes.test.ts"
import { beforeAll, describe, expect, it } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { PUT as ballotRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/ballot/route";
import { POST as closeRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/close/route";
import { POST as optionsRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/options/route";
import { DELETE as cancelRoute } from "@/app/api/teams/[teamId]/votes/[voteId]/route";
import { POST as createVoteRoute } from "@/app/api/teams/[teamId]/votes/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { HOUR } from "@/domain/date";
import type { Vote } from "@/domain/types";
import { onMemberLeftVotes, syncVotes } from "@/server/votes";
import { normalizeTimestamps } from "@/lib/normalize";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

// 요청 수 제한은 팀 API 테스트에서 따로 확인한다. 여기서는 투표 규칙만 본다
process.env.MOYEO_DISABLE_RATE_LIMIT = "1";

interface Team5 {
  teamId: string;
  inviteCode: string;
  users: TestUser[]; // [0]이 팀장(만든 사람)
}

const NAMES = ["민지", "서준", "하은", "도윤", "나", "지우", "현우", "수아"];

async function makeTeam(size: number): Promise<Team5> {
  const users: TestUser[] = [];
  for (let i = 0; i < size; i += 1) users.push(await newUser("v"));
  const r = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: users[0],
    body: { name: "투표 테스트팀", course: "", dueAt: null, nickname: NAMES[0] },
  });
  expect(r.status).toBe(201);
  for (let i = 1; i < size; i += 1) {
    const j = await call(joinRoute, { user: users[i], params: { code: r.data.inviteCode }, body: { nickname: NAMES[i] } });
    expect(j.status).toBe(201);
  }
  return { teamId: r.data.teamId, inviteCode: r.data.inviteCode, users };
}

type VoteBody = Record<string, unknown>;

function voteBody(over: VoteBody = {}): VoteBody {
  return {
    type: "agenda",
    title: "발표자는 누가 할까?",
    options: [{ label: "하은" }, { label: "나" }, { label: "민지" }],
    multiple: false,
    anonymous: false,
    allowAddOption: true,
    resultVisibility: "always",
    closesAt: Date.now() + 24 * HOUR,
    ...over,
  };
}

async function createVote(t: Team5, over: VoteBody = {}, by = t.users[0]) {
  const r = await call<{ voteId: string }>(createVoteRoute, { user: by, params: { teamId: t.teamId }, body: voteBody(over) });
  expect(r.status).toBe(201);
  return r.data.voteId;
}

async function readVote(teamId: string, voteId: string): Promise<Vote> {
  const snap = await db().doc(`teams/${teamId}/votes/${voteId}`).get();
  return normalizeTimestamps({ id: snap.id, ...snap.data() }) as Vote;
}

function ballot(t: Team5, voteId: string, user: TestUser, optionIds: string[] | unknown) {
  return call<{ voteId: string; optionIds: string[]; autoClosed: boolean }>(ballotRoute, {
    method: "PUT",
    user,
    params: { teamId: t.teamId, voteId },
    body: { optionIds },
  });
}

function close(t: Team5, voteId: string, user = t.users[0]) {
  return call<{ status: string; result: { outcome: string; winnerOptionIds: string[] } | null; runoffVoteId: string | null }>(closeRoute, {
    user,
    params: { teamId: t.teamId, voteId },
  });
}

/** 마감 시각을 지난 것으로 (서버 시각 기준 판정을 확인하려고 직접 바꾼다) */
async function expire(teamId: string, voteId: string) {
  await db().doc(`teams/${teamId}/votes/${voteId}`).update({ closesAt: ts(Date.now() - 1000) });
}

const optionId = (v: Vote, label: string) => {
  const o = v.options.find((x) => x.label === label);
  if (!o) throw new Error(`선택지 없음: ${label}`);
  return o.id;
};

describe.skipIf(!EMULATOR)("투표 API (에뮬레이터)", () => {
  let t: Team5;
  let outsider: TestUser;
  beforeAll(async () => {
    t = await makeTeam(5);
    outsider = await newUser("out");
  });

  describe("#14 투표 만들기", () => {
    it("201: 투표권자 = 지금 팀원, 정족수 = 과반, 득표 0, vote.create 기록", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      expect(v).toMatchObject({ type: "agenda", status: "open", round: 1, quorum: 3, votedUids: [], createdBy: t.users[0].uid });
      expect(v.eligibleUids.sort()).toEqual(t.users.map((u) => u.uid).sort());
      expect(Object.values(v.tally)).toEqual([0, 0, 0]);
      expect(new Set(v.options.map((o) => o.id)).size).toBe(3);
      const logs = await db().collection(`teams/${t.teamId}/logs`).where("targetId", "==", voteId).get();
      expect(logs.docs.map((d) => d.get("type"))).toEqual(["vote.create"]);
    });
    it("422: 추방 투표는 만들 수 없음", async () => {
      const r = await call(createVoteRoute, { user: t.users[0], params: { teamId: t.teamId }, body: voteBody({ type: "kick" }) });
      expect(r.status).toBe(422);
      expect(r.error?.code).toBe("VALIDATION_FAILED");
    });
    it("422: 마감이 1시간 미만 · 14일 초과 / 선택지 1개 / 같은 선택지 두 번 — 필드별 문구", async () => {
      const soon = await call(createVoteRoute, { user: t.users[0], params: { teamId: t.teamId }, body: voteBody({ closesAt: Date.now() + 10 * 60 * 1000 }) });
      expect(soon.status).toBe(422);
      expect(soon.error?.fields?.closesAt).toBeTruthy();
      const far = await call(createVoteRoute, { user: t.users[0], params: { teamId: t.teamId }, body: voteBody({ closesAt: Date.now() + 15 * 24 * HOUR }) });
      expect(far.error?.fields?.closesAt).toBeTruthy();
      const one = await call(createVoteRoute, { user: t.users[0], params: { teamId: t.teamId }, body: voteBody({ options: [{ label: "하나" }] }) });
      expect(one.status).toBe(422);
      expect(one.error?.fields?.options).toBeTruthy();
      const dup = await call(createVoteRoute, { user: t.users[0], params: { teamId: t.teamId }, body: voteBody({ options: [{ label: "서준" }, { label: " 서준 " }] }) });
      expect(dup.status).toBe(422);
      expect(dup.error?.fields?.["options.1.label"]).toBeTruthy();
    });
    it("422: 지도 링크가 https가 아님", async () => {
      const r = await call(createVoteRoute, {
        user: t.users[0],
        params: { teamId: t.teamId },
        body: voteBody({ type: "place", options: [{ label: "도서관", url: "javascript:alert(1)" }, { label: "카페" }] }),
      });
      expect(r.status).toBe(422);
      expect(r.error?.fields?.["options.0.url"]).toBeTruthy();
    });
    it("401 · 404: 토큰 없음 / 팀원이 아님", async () => {
      expect((await call(createVoteRoute, { params: { teamId: t.teamId }, body: voteBody() })).status).toBe(401);
      const r = await call(createVoteRoute, { user: outsider, params: { teamId: t.teamId }, body: voteBody() });
      expect(r.status).toBe(404);
      expect(r.error?.code).toBe("NOT_FOUND");
    });
    it("409 TEAM_PENDING_DELETE: 삭제 유예 중인 팀", async () => {
      const t2 = await makeTeam(2);
      await db().doc(`teams/${t2.teamId}`).update({ status: "pendingDelete", deleteAfter: ts(Date.now() + 72 * HOUR) });
      const r = await call(createVoteRoute, { user: t2.users[0], params: { teamId: t2.teamId }, body: voteBody() });
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("TEAM_PENDING_DELETE");
    });
  });

  describe("#15 투표하기", () => {
    it("200: 득표 +1, votedUids에 추가 / 표 바꾸기: 이전 -1 · 새 +1, 총합 그대로 / 같은 선택 다시 → 그대로", async () => {
      const voteId = await createVote(t);
      let v = await readVote(t.teamId, voteId);
      const [a, b] = [optionId(v, "하은"), optionId(v, "나")];
      const r1 = await ballot(t, voteId, t.users[1], [a]);
      expect(r1.status).toBe(200);
      expect(r1.data).toEqual({ voteId, optionIds: [a], autoClosed: false });
      v = await readVote(t.teamId, voteId);
      expect(v.tally[a]).toBe(1);
      expect(v.votedUids).toEqual([t.users[1].uid]);

      const r2 = await ballot(t, voteId, t.users[1], [b]);
      expect(r2.status).toBe(200);
      v = await readVote(t.teamId, voteId);
      expect(v.tally[a]).toBe(0);
      expect(v.tally[b]).toBe(1);
      expect(Object.values(v.tally).reduce((s, n) => s + n, 0)).toBe(1);
      expect(v.votedUids).toEqual([t.users[1].uid]);

      const r3 = await ballot(t, voteId, t.users[1], [b]); // 두 번 누름
      expect(r3.status).toBe(200);
      expect((await readVote(t.teamId, voteId)).tally[b]).toBe(1);
      const paper = (await db().doc(`teams/${t.teamId}/votes/${voteId}/ballots/${t.users[1].uid}`).get()).data();
      expect(paper).toMatchObject({ uid: t.users[1].uid, optionIds: [b] });
    });

    it("마지막 사람이 투표하면 autoClosed: true, status closed (결과 확정)", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const a = optionId(v, "하은");
      const b = optionId(v, "나");
      for (const u of t.users.slice(0, 4)) expect((await ballot(t, voteId, u, [u === t.users[0] ? b : a])).data.autoClosed).toBe(false);
      const last = await ballot(t, voteId, t.users[4], [a]);
      expect(last.status).toBe(200);
      expect(last.data.autoClosed).toBe(true);
      const after = await readVote(t.teamId, voteId);
      expect(after.status).toBe("closed");
      expect(after.result).toMatchObject({ outcome: "decided", winnerOptionIds: [a] });
      const logs = await db().collection(`teams/${t.teamId}/logs`).where("targetId", "==", voteId).get();
      expect(logs.docs.map((d) => d.get("type")).sort()).toEqual(["vote.close", "vote.create"]);
    });

    it("401 · 404 · 400: 토큰 없음 / 팀원이 아님 / 본문이 JSON이 아님", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const noToken = await call(ballotRoute, { method: "PUT", params: { teamId: t.teamId, voteId }, body: { optionIds: [v.options[0].id] } });
      expect(noToken.status).toBe(401);
      expect(noToken.error?.code).toBe("UNAUTHENTICATED");
      const notMember = await ballot(t, voteId, outsider, [v.options[0].id]);
      expect(notMember.status).toBe(404);
      const bad = await call(ballotRoute, { method: "PUT", user: t.users[1], params: { teamId: t.teamId, voteId }, rawBody: "{oops" });
      expect(bad.status).toBe(400);
      expect(bad.error?.code).toBe("BAD_REQUEST");
      const missing = await call(ballotRoute, { method: "PUT", user: t.users[1], params: { teamId: t.teamId, voteId: "no-such-vote" }, body: { optionIds: ["x"] } });
      expect(missing.status).toBe(404);
    });

    it("403 NOT_ELIGIBLE: 투표가 열린 뒤 들어온 팀원", async () => {
      const t2 = await makeTeam(3);
      const voteId = await createVote(t2);
      const late = await newUser("late");
      expect((await call(joinRoute, { user: late, params: { code: t2.inviteCode }, body: { nickname: "늦게" } })).status).toBe(201);
      const v = await readVote(t2.teamId, voteId);
      const r = await ballot(t2, voteId, late, [v.options[0].id]);
      expect(r.status).toBe(403);
      expect(r.error?.code).toBe("NOT_ELIGIBLE");
    });

    it("409 VOTE_CLOSED: 마감 시각 뒤(서버 시각) · 확정 뒤", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      await expire(t.teamId, voteId);
      const r = await ballot(t, voteId, t.users[1], [v.options[0].id]);
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("VOTE_CLOSED");
      await close(t, voteId);
      expect((await ballot(t, voteId, t.users[1], [v.options[0].id])).error?.code).toBe("VOTE_CLOSED");
    });

    it("422 INVALID_OPTION: 없는 선택지 / 단일 선택에 2개 / 같은 선택지 중복 / 빈 배열", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const [a, b] = v.options.map((o) => o.id);
      const ghost = await ballot(t, voteId, t.users[1], ["no-such-option"]);
      expect(ghost.status).toBe(422);
      expect(ghost.error?.code).toBe("INVALID_OPTION");
      const two = await ballot(t, voteId, t.users[1], [a, b]);
      expect(two.status).toBe(422);
      expect(two.error?.code).toBe("INVALID_OPTION");
      expect((await ballot(t, voteId, t.users[1], [a, a])).error?.code).toBe("INVALID_OPTION");
      expect((await ballot(t, voteId, t.users[1], [])).status).toBe(422);
      expect((await readVote(t.teamId, voteId)).votedUids).toEqual([]);
    });

    it("복수 선택 투표: 2개 선택은 둘 다 +1", async () => {
      const voteId = await createVote(t, { multiple: true, title: "회의 요일 정하기", options: [{ label: "화" }, { label: "금" }, { label: "토" }] });
      const v = await readVote(t.teamId, voteId);
      const r = await ballot(t, voteId, t.users[2], [optionId(v, "화"), optionId(v, "금")]);
      expect(r.status).toBe(200);
      const after = await readVote(t.teamId, voteId);
      expect(after.tally[optionId(v, "화")]).toBe(1);
      expect(after.tally[optionId(v, "금")]).toBe(1);
      expect(after.tally[optionId(v, "토")]).toBe(0);
    });

    it("동시 투표 (9.1 #1): 두 사람이 같은 순간에 → 둘 다 200, 득표 합 = 2", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const a = v.options[0].id;
      const [r1, r2] = await Promise.all([ballot(t, voteId, t.users[1], [a]), ballot(t, voteId, t.users[2], [a])]);
      expect(r1.status).toBe(200);
      expect(r2.status).toBe(200);
      const after = await readVote(t.teamId, voteId);
      expect(after.tally[a]).toBe(2);
      expect(after.votedUids.sort()).toEqual([t.users[1].uid, t.users[2].uid].sort());
    });

    it("같은 사람이 빠르게 여러 번 (9.1 #2): 1표만", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const a = v.options[0].id;
      const rs = await Promise.all([1, 2, 3].map(() => ballot(t, voteId, t.users[3], [a])));
      expect(rs.every((r) => r.status === 200)).toBe(true);
      const after = await readVote(t.teamId, voteId);
      expect(after.tally[a]).toBe(1);
      expect(after.votedUids).toEqual([t.users[3].uid]);
    });
  });

  describe("익명 · 마감 뒤 공개 (3.3 결과 공개 · 익명 보장)", () => {
    it("마감 전에는 공개 tally가 {}이고 득표는 비공개 집계에만, 마감 뒤에 공개", async () => {
      const voteId = await createVote(t, { anonymous: true, resultVisibility: "afterClose" });
      let v = await readVote(t.teamId, voteId);
      expect(v.tally).toEqual({});
      const a = optionId(v, "하은");
      await ballot(t, voteId, t.users[1], [a]);
      await ballot(t, voteId, t.users[2], [a]);
      await ballot(t, voteId, t.users[3], [optionId(v, "나")]);
      v = await readVote(t.teamId, voteId);
      expect(v.tally).toEqual({}); // 화면에 보이는 문서에는 득표수가 없다
      expect(v.votedUids).toHaveLength(3); // 참여 여부만
      const priv = (await db().doc(`teams/${t.teamId}/votes/${voteId}/private/tally`).get()).data();
      expect(priv?.[a]).toBe(2);

      await expire(t.teamId, voteId);
      const c = await close(t, voteId);
      expect(c.status).toBe(200);
      expect(c.data.result).toMatchObject({ outcome: "decided", winnerOptionIds: [a] });
      v = await readVote(t.teamId, voteId);
      expect(v.tally[a]).toBe(2);
      // 마감 뒤에도 vote 문서에는 사람별 선택이 없다 (익명 용지는 보안 규칙이 본인만 읽게 막는다 — 규칙 테스트)
      expect(Object.keys(v)).not.toContain("ballots");
    });
  });

  describe("#16 후보 추가", () => {
    it("201: 선택지가 늘고 득표 0으로 시작, vote.option_add 기록", async () => {
      const voteId = await createVote(t, { type: "place", title: "이번 주 회의 어디서 할까?", options: [{ label: "중앙도서관 스터디룸 3", note: "무료 · 예약 필요" }, { label: "정문 앞 스터디카페" }] });
      const r = await call<{ optionId: string }>(optionsRoute, {
        user: t.users[2],
        params: { teamId: t.teamId, voteId },
        body: { label: "온라인 (디스코드)", url: "https://discord.com" },
      });
      expect(r.status).toBe(201);
      const v = await readVote(t.teamId, voteId);
      expect(v.options.map((o) => o.label)).toContain("온라인 (디스코드)");
      expect(v.tally[r.data.optionId]).toBe(0);
      expect(v.options.find((o) => o.id === r.data.optionId)?.addedBy).toBe(t.users[2].uid);
    });
    it("403: 후보 추가가 꺼진 투표 / 409: 마감 뒤 / 422: 같은 이름", async () => {
      const off = await createVote(t, { allowAddOption: false });
      expect((await call(optionsRoute, { user: t.users[1], params: { teamId: t.teamId, voteId: off }, body: { label: "도윤" } })).status).toBe(403);

      const on = await createVote(t);
      const dup = await call(optionsRoute, { user: t.users[1], params: { teamId: t.teamId, voteId: on }, body: { label: "하은" } });
      expect(dup.status).toBe(422);
      expect(dup.error?.fields?.label).toBeTruthy();
      await expire(t.teamId, on);
      const late = await call(optionsRoute, { user: t.users[1], params: { teamId: t.teamId, voteId: on }, body: { label: "도윤" } });
      expect(late.status).toBe(409);
      expect(late.error?.code).toBe("VOTE_CLOSED");
    });
  });

  describe("#17 마감 · 결과 확정", () => {
    it("409 VOTE_NOT_ENDED: 마감 전, 전원 투표도 아님", async () => {
      const voteId = await createVote(t);
      const r = await close(t, voteId);
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("VOTE_NOT_ENDED");
    });

    it("최다 득표 → decided, 다시 불러도 같은 결과 (멱등, 9.1 #5)", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const a = optionId(v, "하은");
      await ballot(t, voteId, t.users[0], [a]);
      await ballot(t, voteId, t.users[1], [a]);
      await ballot(t, voteId, t.users[2], [optionId(v, "나")]);
      await expire(t.teamId, voteId);
      const [c1, c2] = await Promise.all([close(t, voteId), close(t, voteId, t.users[3])]);
      expect(c1.status).toBe(200);
      expect(c2.status).toBe(200);
      expect(c1.data.result?.outcome).toBe("decided");
      expect(c2.data).toEqual(c1.data);
      const logs = await db().collection(`teams/${t.teamId}/logs`).where("targetId", "==", voteId).where("type", "==", "vote.close").get();
      expect(logs.size).toBe(1);
    });

    it("동점 → 결선 투표 자동 생성(동점 후보만, 24시간) → 결선도 동점이면 추첨 (9.1 #10)", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      const [ha, na] = [optionId(v, "하은"), optionId(v, "나")];
      await ballot(t, voteId, t.users[0], [ha]);
      await ballot(t, voteId, t.users[1], [ha]);
      await ballot(t, voteId, t.users[2], [na]);
      await ballot(t, voteId, t.users[4], [na]);
      await expire(t.teamId, voteId);
      const c = await close(t, voteId);
      expect(c.status).toBe(200);
      expect(c.data.status).toBe("closed");
      expect(c.data.result?.outcome).toBe("tie_runoff");
      expect(c.data.runoffVoteId).toBeTruthy();

      const runoffId = c.data.runoffVoteId as string;
      const r = await readVote(t.teamId, runoffId);
      expect(r).toMatchObject({ round: 2, parentVoteId: voteId, status: "open", multiple: false, allowAddOption: false, quorum: v.quorum });
      expect(r.options.map((o) => o.label).sort()).toEqual(["나", "하은"]);
      expect(r.eligibleUids.sort()).toEqual(v.eligibleUids.sort());
      expect(r.closesAt - r.createdAt).toBe(24 * HOUR);
      expect((await readVote(t.teamId, voteId)).runoffVoteId).toBe(runoffId);

      // 결선도 2 : 2
      await ballot(t, runoffId, t.users[0], [ha]);
      await ballot(t, runoffId, t.users[1], [ha]);
      await ballot(t, runoffId, t.users[2], [na]);
      await ballot(t, runoffId, t.users[4], [na]);
      await expire(t.teamId, runoffId);
      const c2 = await close(t, runoffId);
      expect(c2.data.result?.outcome).toBe("draw");
      expect(c2.data.result?.winnerOptionIds).toHaveLength(1);
      expect([ha, na]).toContain(c2.data.result?.winnerOptionIds[0]);
      expect(c2.data.runoffVoteId).toBeNull(); // 결선은 한 번뿐
      const log = await db().collection(`teams/${t.teamId}/logs`).where("targetId", "==", runoffId).where("type", "==", "vote.close").get();
      expect(log.docs[0].get("data")).toMatchObject({ outcome: "draw", drawn: true });
    });

    it("정족수 미달 → void_quorum (무효), 0표 → void_empty", async () => {
      const voteId = await createVote(t);
      const v = await readVote(t.teamId, voteId);
      await ballot(t, voteId, t.users[1], [v.options[0].id]);
      await ballot(t, voteId, t.users[2], [v.options[0].id]);
      await expire(t.teamId, voteId);
      const c = await close(t, voteId);
      expect(c.data.status).toBe("void");
      expect(c.data.result?.outcome).toBe("void_quorum");
      expect(c.data.result?.winnerOptionIds).toEqual([]);

      const empty = await createVote(t);
      await expire(t.teamId, empty);
      expect((await close(t, empty)).data.result?.outcome).toBe("void_empty");
    });

    it("404: 팀원이 아닌 사람", async () => {
      const voteId = await createVote(t);
      expect((await close(t, voteId, outsider)).status).toBe(404);
    });
  });

  describe("#18 취소", () => {
    it("만든 사람이 아무도 투표하기 전에 → cancelled, 다시 불러도 cancelled", async () => {
      const voteId = await createVote(t);
      const r = await call(cancelRoute, { method: "DELETE", user: t.users[0], params: { teamId: t.teamId, voteId } });
      expect(r.status).toBe(200);
      expect(r.data).toEqual({ status: "cancelled" });
      expect((await readVote(t.teamId, voteId)).status).toBe("cancelled");
      expect((await call(cancelRoute, { method: "DELETE", user: t.users[0], params: { teamId: t.teamId, voteId } })).status).toBe(200);
      const v = await readVote(t.teamId, voteId);
      expect((await ballot(t, voteId, t.users[1], [v.options[0].id])).error?.code).toBe("VOTE_CLOSED");
    });
    it("403: 만든 사람이 아님 / 409 VOTE_HAS_BALLOTS: 표가 들어온 뒤", async () => {
      const voteId = await createVote(t);
      const other = await call(cancelRoute, { method: "DELETE", user: t.users[1], params: { teamId: t.teamId, voteId } });
      expect(other.status).toBe(403);
      const v = await readVote(t.teamId, voteId);
      await ballot(t, voteId, t.users[1], [v.options[0].id]);
      const r = await call(cancelRoute, { method: "DELETE", user: t.users[0], params: { teamId: t.teamId, voteId } });
      expect(r.status).toBe(409);
      expect(r.error?.code).toBe("VOTE_HAS_BALLOTS");
    });
  });

  describe("syncVotes · onMemberLeftVotes (병합 때 teams.ts에 연결)", () => {
    it("syncVotes: 마감 지난 open 투표만 확정, 여러 번 불러도 같은 결과", async () => {
      const t2 = await makeTeam(3);
      const past = await createVote(t2);
      const future = await createVote(t2);
      const v = await readVote(t2.teamId, past);
      await ballot(t2, past, t2.users[0], [v.options[0].id]);
      await ballot(t2, past, t2.users[1], [v.options[0].id]);
      await expire(t2.teamId, past);
      const s1 = await syncVotes(t2.teamId);
      expect(s1).toEqual({ closed: [past], failed: [] });
      const s2 = await syncVotes(t2.teamId);
      expect(s2).toEqual({ closed: [], failed: [] });
      expect((await readVote(t2.teamId, past)).result?.outcome).toBe("decided");
      expect((await readVote(t2.teamId, future)).status).toBe("open");
    });

    it("탈퇴 (9.1 #6): 투표권자에서 빠지고 정족수 재계산, 이미 던진 표는 유지, 남은 전원이 투표했으면 자동 마감", async () => {
      const t2 = await makeTeam(5);
      const keep = await createVote(t2);
      const auto = await createVote(t2);
      const vk = await readVote(t2.teamId, keep);
      const va = await readVote(t2.teamId, auto);
      // keep: 떠날 사람(4번)이 이미 투표함 / auto: 4번 빼고 모두 투표함
      await ballot(t2, keep, t2.users[4], [vk.options[0].id]);
      for (const u of t2.users.slice(0, 4)) await ballot(t2, auto, u, [va.options[1].id]);

      const left = await call(leaveRoute, { user: t2.users[4], params: { teamId: t2.teamId }, body: {} });
      expect(left.status).toBe(200);
      const res = await onMemberLeftVotes(t2.teamId, t2.users[4].uid);
      expect(res.updated.sort()).toEqual([keep, auto].sort());
      expect(res.closed).toEqual([auto]);

      const k = await readVote(t2.teamId, keep);
      expect(k.eligibleUids).not.toContain(t2.users[4].uid);
      expect(k.eligibleUids).toHaveLength(4);
      expect(k.quorum).toBe(3);
      expect(k.votedUids).toContain(t2.users[4].uid); // 던진 표는 유지
      expect(k.tally[vk.options[0].id]).toBe(1);
      expect(k.status).toBe("open");

      const a = await readVote(t2.teamId, auto);
      expect(a.status).toBe("closed");
      expect(a.result).toMatchObject({ outcome: "decided", winnerOptionIds: [va.options[1].id] });
      // 다시 불러도 바뀌는 것이 없다
      expect(await onMemberLeftVotes(t2.teamId, t2.users[4].uid)).toEqual({ updated: [], closed: [] });
    });
  });
});
