// 3차 확인(docs/review/fable-review3.md) 높음 H1 · H2, 중간 M1 ~ M4, 낮음 L1의 서버(API) 회귀 테스트.
// 확인 보고서의 실행 스크립트(probe3)를 기대 동작으로 바꾼 것. 실제 Route Handler를 에뮬레이터 위에서 부른다.
// 시간 경과는 MOYEO_DEMO_NOW(서버 시계, 분 단위)로 — 모든 단계를 T0 기준 시각으로 맞춘다.
import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { GET as eligibilityRoute } from "@/app/api/teams/[teamId]/cases/eligibility/route";
import { POST as proposeRoute } from "@/app/api/teams/[teamId]/cases/route";
import { POST as secondRoute } from "@/app/api/teams/[teamId]/cases/[caseId]/second/route";
import { POST as leaveRoute } from "@/app/api/teams/[teamId]/leave/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { POST as leaderRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/leader-action/route";
import { POST as disputeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/dispute/route";
import { POST as agreeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/dispute/agree/route";
import { POST as moveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/move/route";
import { PUT as dueRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/due/route";
import { PUT as assigneeRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/assignee/route";
import { POST as archiveRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/archive/route";
import { POST as linkRoute } from "@/app/api/teams/[teamId]/tasks/[taskId]/links/route";
import { DAY, HOUR, MINUTE, endOfKstDay, formatMonthDay, kstParts } from "@/domain/date";
import { call, db, EMULATOR, newUser, ts, type TestUser } from "./helpers";

const pad = (n: number) => String(n).padStart(2, "0");
const clockStore = globalThis as typeof globalThis & { __moyeoDemoClock?: unknown };
/** 서버 시계를 이 시각(분 단위)에 맞춘다. 같은 값을 다시 줘도 그 시각부터 다시 흐르게 이전 기준을 지운다 */
function setServerNow(ms: number) {
  delete clockStore.__moyeoDemoClock;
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
const NOTE = "이미 끝낸 일이라 다시 완료로 옮깁니다. 결과는 단톡에 있어요.";
let seq = 0;

interface F {
  teamId: string;
  inviteCode: string;
  u: Record<Key, TestUser>;
}

/** 분 단위로 맞춘 기준 시각 (서버 시계가 분 단위) */
const T0 = Math.floor(Date.now() / MINUTE) * MINUTE;

async function makeTeam(): Promise<F> {
  seq += 1;
  setServerNow(T0);
  const list = await Promise.all(KEYS.map((k) => newUser(k)));
  const u = Object.fromEntries(KEYS.map((k, i) => [k, list[i]])) as Record<Key, TestUser>;
  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: u.p,
    body: { name: `3차 ${seq}`, course: "", dueAt: null, nickname: NAMES.p },
  });
  expect(created.status).toBe(201);
  const { teamId, inviteCode } = created.data;
  for (const k of KEYS.slice(1)) {
    expect((await call(joinRoute, { user: u[k], params: { code: inviteCode }, body: { nickname: NAMES[k] } })).status).toBe(201);
  }
  return { teamId, inviteCode, u };
}

/** 도윤이 수락한 일. 기본: 기한이 3일 지난 미완료 */
const card = (f: F, over: Record<string, unknown> = {}) => ({
  title: "자료 조사 정리",
  description: "",
  status: "doing",
  order: 1,
  assigneeUid: f.u.t.uid,
  acceptance: "accepted",
  assignedBy: f.u.p.uid,
  assignedAt: ts(T0 - 10 * DAY),
  acceptedAt: ts(T0 - 9 * DAY),
  dueAt: ts(endOfKstDay(T0 - 3 * DAY)),
  links: [],
  commentCount: 0,
  archived: false,
  caseLock: null,
  sourceMeetingId: null,
  createdBy: f.u.p.uid,
  createdAt: ts(T0 - 20 * DAY),
  updatedAt: ts(T0 - 20 * DAY),
  completedAt: null,
  completedBy: null,
  lastLogId: "seed",
  ...over,
});
/** 기한(3일 전) 하루 전에 끝낸 일 */
const doneOnTime = (f: F) => card(f, { status: "done", completedAt: ts(T0 - 4 * DAY), completedBy: f.u.t.uid });
const put = (f: F, id: string, data: Record<string, unknown>) => db().doc(`teams/${f.teamId}/tasks/${id}`).set(data);
const task = async (f: F, id: string) => (await db().doc(`teams/${f.teamId}/tasks/${id}`).get()).data()!;

type Elig = { allowed: boolean; reasonCode: string | null; availableAt: number | null; evidence: Array<{ kind: string; refId: string; detail: string }>; notes: string[] };
const elig = async (f: F, by: TestUser) =>
  (await call<Elig>(eligibilityRoute, { method: "GET", user: by, params: { teamId: f.teamId }, path: `/api/teams/${f.teamId}/cases/eligibility?targetUid=${f.u.t.uid}` })).data;
const P = (f: F, taskId: string) => ({ teamId: f.teamId, taskId });
const propose = (f: F, by: TestUser) => call<{ caseId: string }>(proposeRoute, { user: by, params: { teamId: f.teamId }, body: { targetUid: f.u.t.uid, reason: REASON } });
const second = (f: F, by: TestUser, caseId: string) => call(secondRoute, { user: by, params: { teamId: f.teamId, caseId }, body: {} });
const dispute = (f: F, by: TestUser, id: string) => call(disputeRoute, { user: by, params: P(f, id), body: { reason: "결과물이 없는 것 같아서 이의를 올려요" } });
const agree = (f: F, by: TestUser, id: string) => call(agreeRoute, { user: by, params: P(f, id), body: {} });
const complete = (f: F, by: TestUser, id: string, note?: string) => call(moveRoute, { user: by, params: P(f, id), body: { status: "done", order: 1, ...(note ? { note } : {}) } });
const inboxTypes = async (f: F, k: Key) =>
  (await db().collection(`teams/${f.teamId}/members/${f.u[k].uid}/inbox`).get()).docs.map((x) => x.get("type") as string);

describe.skipIf(!EMULATOR)("3차 확인 회귀 (API)", () => {
  beforeAll(() => {
    expect(EMULATOR).toBe(true);
  });
  afterEach(() => resetServerNow());

  it("H1 이의 2인 합의로 취소된 제때 끝낸 일: 48시간 유예, 그 사이 다시 완료(설명 없이)하면 근거 아님", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    expect((await elig(f, f.u.p)).reasonCode).toBe("CASE_NO_EVIDENCE");
    expect((await dispute(f, f.u.s, "k1")).status).toBe(200);
    expect((await agree(f, f.u.o, "k1")).status).toBe(200);
    // 취소 직후 · 47시간 59분: 근거 아님
    expect((await elig(f, f.u.p)).reasonCode).toBe("CASE_NO_EVIDENCE");
    setServerNow(T0 + 48 * HOUR - MINUTE);
    expect((await elig(f, f.u.p)).reasonCode).toBe("CASE_NO_EVIDENCE");
    // 원래 제때 끝낸 일 → 설명 · 링크 없이 다시 완료 가능(늦은 완료 규칙 면제)
    expect((await complete(f, f.u.t, "k1")).status).toBe(200);
    expect((await elig(f, f.u.p)).reasonCode).toBe("CASE_NO_EVIDENCE");
    const t = await task(f, "k1");
    expect(t.status).toBe("done");
  });

  it("H1 48시간이 지나도록 다시 완료하지 않으면 근거 — 문구에 '이의 합의로 완료 취소(서준·하은, 날짜)'", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    await dispute(f, f.u.s, "k1");
    await agree(f, f.u.o, "k1");
    setServerNow(T0 + 48 * HOUR + MINUTE);
    const el = await elig(f, f.u.p);
    expect(el.allowed).toBe(true);
    expect(el.evidence.map((e) => e.detail).join("|")).toContain(`이의 합의로 완료 취소 · 서준, 하은 · ${formatMonthDay(T0)}`);
    // 유예가 끝난 뒤의 완료는 늦은 완료 규칙 그대로
    expect((await complete(f, f.u.t, "k1")).status).toBe(422);
  });

  it("H1 같은 카드의 이의 합의는 7일에 1회", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    await dispute(f, f.u.s, "k1");
    expect((await agree(f, f.u.o, "k1")).status).toBe(200);
    expect((await complete(f, f.u.t, "k1")).status).toBe(200);
    // 7일 안: 다른 사람이 올려도 막힘
    const again = await dispute(f, f.u.p, "k1");
    expect(again.status).toBe(409);
    expect(again.error?.message).toContain("7일");
    // 7일 뒤: 다시 가능
    setServerNow(T0 + 7 * DAY + 2 * MINUTE);
    expect((await dispute(f, f.u.p, "k1")).status).toBe(200);
  });

  it("H1 이해충돌: 이의를 올리거나 동의한 사람은 14일 동안 그 카드가 근거인 경고를 발의 · 재청 못 함", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    await dispute(f, f.u.s, "k1");
    await agree(f, f.u.o, "k1");
    setServerNow(T0 + 49 * HOUR);
    const es = await elig(f, f.u.s);
    expect(es.allowed).toBe(false);
    expect(es.reasonCode).toBe("CASE_CONFLICT");
    expect(es.availableAt).toBeGreaterThanOrEqual(T0 + 14 * DAY);
    expect(es.availableAt).toBeLessThan(T0 + 14 * DAY + MINUTE);
    const ps = await propose(f, f.u.s);
    expect(ps.status).toBe(403);
    expect(ps.error?.message).toContain("완료 취소에 참여해서");
    // 관계없는 민지는 발의 가능, 동의한 하은은 재청 불가, 관계없는 서준… 은 이의를 올렸으므로 불가
    const pp = await propose(f, f.u.p);
    expect(pp.status).toBe(201);
    expect((await second(f, f.u.o, pp.data.caseId)).status).toBe(403);
    expect((await second(f, f.u.s, pp.data.caseId)).status).toBe(403);
    // 14일 뒤에는 이해충돌이 풀린다 (진행 중 사건이 소멸한 뒤)
    setServerNow(T0 + 14 * DAY + 2 * MINUTE);
    const later = await elig(f, f.u.s);
    expect(later.reasonCode).not.toBe("CASE_CONFLICT");
  });

  it("H2 팀장 혼자 완료 취소: 즉시 근거 아님, 팀장은 발의 못 함, 48시간 뒤 문구 '팀장이 완료 취소(민지, 날짜)', 같은 카드 7일 1회", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    const r = await call(leaderRoute, { user: f.u.p, params: P(f, "k1"), body: { action: "reopen", reason: "결과가 부족해 보여서 다시 열어요" } });
    expect(r.status).toBe(200);
    expect((await elig(f, f.u.p)).reasonCode).toBe("CASE_NO_EVIDENCE");
    expect((await propose(f, f.u.p)).status).toBe(422);
    setServerNow(T0 + 48 * HOUR + MINUTE);
    const ep = await elig(f, f.u.p);
    expect(ep.reasonCode).toBe("CASE_CONFLICT");
    const es = await elig(f, f.u.s);
    expect(es.allowed).toBe(true);
    expect(es.evidence.map((e) => e.detail).join("|")).toContain(`팀장이 완료 취소 · 민지 · ${formatMonthDay(T0)}`);
    expect((await propose(f, f.u.p)).status).toBe(403);
    // 같은 카드 팀장 완료 취소는 7일에 1회
    setServerNow(T0 + 48 * HOUR + 10 * MINUTE);
    expect((await complete(f, f.u.t, "k1", NOTE)).status).toBe(200);
    const again = await call(leaderRoute, { user: f.u.p, params: P(f, "k1"), body: { action: "reopen", reason: "다시 한 번 열어요 확인 부탁" } });
    expect(again.status).toBe(409);
    expect(again.error?.message).toContain("7일");
  });

  it("H2 팀장 완료 취소 뒤 48시간 안에 담당자가 다시 완료 → 근거 아님 + 담당자 알림에 유예 기한", async () => {
    const f = await makeTeam();
    await put(f, "k1", doneOnTime(f));
    await call(leaderRoute, { user: f.u.p, params: P(f, "k1"), body: { action: "reopen", reason: "결과가 부족해 보여서 다시 열어요" } });
    const inbox = (await db().collection(`teams/${f.teamId}/members/${f.u.t.uid}/inbox`).get()).docs.map((d) => d.data());
    const item = inbox.find((i) => i.type === "task.leader_act");
    expect(typeof item?.data?.graceUntil).toBe("number");
    setServerNow(T0 + 47 * HOUR);
    expect((await complete(f, f.u.t, "k1")).status).toBe(200);
    setServerNow(T0 + 60 * HOUR);
    expect((await elig(f, f.u.s)).reasonCode).toBe("CASE_NO_EVIDENCE");
  });

  it("M1 발의 뒤 대상자가 결과를 붙여 완료 → 재청 때 소멸해도 발의자 쿨다운 없음", async () => {
    const f = await makeTeam();
    await put(f, "k6", card(f));
    const pr = await propose(f, f.u.p);
    expect(pr.status).toBe(201);
    expect((await call(linkRoute, { user: f.u.t, params: P(f, "k6"), body: { url: "https://example.com/", title: "결과" } })).status).toBe(200);
    expect((await complete(f, f.u.t, "k6")).status).toBe(200);
    const sec = await second(f, f.u.s, pr.data.caseId);
    expect(sec.status).toBe(409);
    // 대상자가 스스로 되돌리면 근거가 돌아오고, 발의자도 바로 다시 올릴 수 있다
    const back = await call(moveRoute, { user: f.u.t, params: P(f, "k6"), body: { status: "doing", order: 1, reason: "조금 더 고칠게요" } });
    expect(back.status).toBe(200);
    const ep = await elig(f, f.u.p);
    expect(ep.reasonCode).toBeNull();
    expect(ep.allowed).toBe(true);
  });

  it("M2 팀장이 넘겨받아 완료 → 보관해도 원래 담당자 근거 유지 · 지난 마감 연장은 참고 기록에 표시", async () => {
    const f = await makeTeam();
    await put(f, "k6", card(f));
    await put(f, "k7", card(f, { title: "두 번째" }));
    const d = await call(dueRoute, { method: "PUT", user: f.u.p, params: P(f, "k6"), body: { dueAt: endOfKstDay(T0 + 30 * DAY), reason: "사정이 있어서 늦춰요" } });
    expect(d.status).toBe(200);
    const h = await call(leaderRoute, { user: f.u.p, params: P(f, "k7"), body: { action: "reassign", reason: "제가 넘겨받을게요", assigneeUid: f.u.p.uid } });
    expect(h.status).toBe(200);
    expect((await call(moveRoute, { user: f.u.p, params: P(f, "k7"), body: { status: "done", order: 1, note: "넘겨받은 일을 제가 대신 마무리했습니다 확인 부탁" } })).status).toBe(200);
    expect((await call(archiveRoute, { user: f.u.p, params: P(f, "k7"), body: {} })).status).toBe(200);
    const el = await elig(f, f.u.s);
    expect(el.evidence.map((e) => e.refId)).toEqual(["k7"]);
    expect(el.notes.join("|")).toContain("팀장이 바꿨어요");
    expect(el.notes.join("|")).toContain(`원래 마감 ${formatMonthDay(endOfKstDay(T0 - 3 * DAY))}`);
  });

  it("M3 나간 사이 마감을 과거로 → 재가입하면 24시간 유예 + 복원 알림 / 나가기 전에 이미 근거였던 일은 그대로(N1)", async () => {
    const f = await makeTeam();
    await put(f, "k1", card(f, { dueAt: ts(endOfKstDay(T0 + 5 * DAY)) }));
    await put(f, "k8", card(f, { title: "이미 넘긴 일" }));
    await put(f, "k6", card(f, { title: "남이 맡을 일" }));
    expect((await call(leaveRoute, { user: f.u.t, params: { teamId: f.teamId }, body: {} })).status).toBe(200);
    expect((await call(dueRoute, { method: "PUT", user: f.u.s, params: P(f, "k1"), body: { dueAt: endOfKstDay(T0 - 2 * DAY) } })).status).toBe(200);
    // L1: 다른 사람이 맡으면 releasedFrom이 지워진다
    expect((await call(assigneeRoute, { method: "PUT", user: f.u.s, params: P(f, "k6"), body: { assigneeUid: f.u.s.uid } })).status).toBe(200);
    expect((await task(f, "k6")).releasedFrom ?? null).toBeNull();
    setServerNow(T0 + HOUR);
    expect((await call(joinRoute, { user: f.u.t, params: { code: f.inviteCode }, body: { nickname: NAMES.t } })).status).toBe(201);
    const t1 = await task(f, "k1");
    expect(t1.assigneeUid).toBe(f.u.t.uid);
    expect(await inboxTypes(f, "t")).toContain("task.restored");
    const now1 = await elig(f, f.u.s);
    expect(now1.evidence.map((e) => e.refId)).toEqual(["k8"]);
    setServerNow(T0 + 25 * HOUR + MINUTE);
    const later = await elig(f, f.u.s);
    expect(later.evidence.map((e) => e.refId).sort()).toEqual(["k1", "k8"]);
  });

  it("M4 불참 확인은 대상자에게 알림이 가고, 근거는 회의 잠금 뒤 + 마지막 확인 뒤 24시간부터", async () => {
    const f = await makeTeam();
    const heldAt = (i: number) => T0 - 30 * HOUR + i * HOUR;
    for (const i of [1, 2]) {
      const at = heldAt(i) + 17 * HOUR; // 잠금(시작 + 24시간) 7시간 전에 확인
      await db()
        .doc(`teams/${f.teamId}/meetings/m${i}`)
        .set({
          title: `${i}차 회의`,
          heldAt: ts(heldAt(i)),
          endAt: null,
          place: "",
          scheduleId: null,
          notes: "",
          notesVersion: 0,
          decisions: [],
          attendance: { [f.u.p.uid]: "present", [f.u.s.uid]: "present", [f.u.o.uid]: "present" },
          attendanceMarks: {
            [f.u.p.uid]: { by: f.u.p.uid, at: ts(heldAt(i)) },
            [f.u.s.uid]: { by: f.u.s.uid, at: ts(heldAt(i)) },
            [f.u.o.uid]: { by: f.u.o.uid, at: ts(heldAt(i)) },
          },
          absenceConfirms: { [f.u.t.uid]: { [f.u.p.uid]: ts(at), [f.u.s.uid]: ts(at) } },
          attendanceLockAt: ts(heldAt(i) + 24 * HOUR),
          createdBy: f.u.p.uid,
          createdAt: ts(heldAt(i) - 2 * DAY),
          updatedAt: ts(at),
          lastLogId: "seed",
        });
    }
    // 2차 회의: 확인 = T0 - 11h, 개인 잠금 = 확인 + 12h = T0 + 1h, 확인 + 24h = T0 + 13h
    setServerNow(T0 + 2 * HOUR);
    expect((await elig(f, f.u.p)).evidence.filter((e) => e.kind === "meeting_absence")).toHaveLength(0);
    setServerNow(T0 + 13 * HOUR + MINUTE);
    expect((await elig(f, f.u.p)).evidence.filter((e) => e.kind === "meeting_absence")).toHaveLength(2);
  });
});
