// taskService · meetingService가 만드는 쓰기가 실제 보안 규칙(firestore.rules)을 통과하는지 — 서비스 함수를 그대로 호출한다.
// 실행(역할분담 담당 포트): npx -y firebase-tools@15 emulators:exec --config firebase.tasks.json --project demo-moyeo-rules --only firestore "npx vitest run tests/rules/taskService.test.ts"
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, getDoc, type Firestore } from "firebase/firestore";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { normalizeTimestamps } from "../../src/lib/normalize";
import { meetingSchema, taskSchema } from "../../src/domain/schemas";
import type { Meeting, Task } from "../../src/domain/types";
import * as tasksSvc from "../../src/services/taskService";
import * as meetSvc from "../../src/services/meetingService";
import { DAY, HOUR, MEMBERS, U, dbAs, hasEmulator, seedTeam, setupEnv } from "./helpers";

describe.skipIf(!hasEmulator)("서비스 쓰기 ↔ 보안 규칙: 할 일", () => {
  let env: RulesTestEnvironment;
  let T: string;
  beforeAll(async () => {
    env = await setupEnv();
    T = await seedTeam(env);
  });
  afterAll(async () => {
    await env?.cleanup();
  });

  const as = (uid: string) => ({ db: dbAs(env, uid), actor: { teamId: T, uid } });

  async function readTask(id: string): Promise<Task> {
    let out: Task | null = null;
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const snap = await getDoc(doc(db, `teams/${T}/tasks/${id}`));
      out = taskSchema.parse(normalizeTimestamps({ id: snap.id, ...snap.data() }));
    });
    return out as unknown as Task;
  }

  it("만들기: 담당 없음 · 나(self) · 남(pending) 모두 규칙 통과, 기록과 lastLogId가 맞다", async () => {
    const me = as(U.me);
    const a = tasksSvc.createTask(me.db, me.actor, { title: "자료 조사", assigneeUid: null, dueAt: null, order: 1 });
    await assertSucceeds(a.committed);
    const b = tasksSvc.createTask(me.db, me.actor, { title: "발표 자료", assigneeUid: U.me, dueAt: Date.now() + DAY, order: 2 });
    await assertSucceeds(b.committed);
    const c = tasksSvc.createTask(me.db, me.actor, { title: "발표 대본", assigneeUid: U.doyun, dueAt: Date.now() + 2 * DAY, order: 3, description: "5분" });
    await assertSucceeds(c.committed);

    const tc = await readTask(c.id);
    expect(tc).toMatchObject({ acceptance: "pending", assigneeUid: U.doyun, assignedBy: U.me, acceptedAt: null, commentCount: 0, archived: false });
    const tb = await readTask(b.id);
    expect(tb.acceptance).toBe("self");
    expect(tb.acceptedAt).not.toBeNull();
  });

  it("상태 이동(기록) · 완료(completedAt) · 되돌리기 · 같은 열 순서만(기록 없음)", async () => {
    const me = as(U.me);
    const { id, committed } = tasksSvc.createTask(me.db, me.actor, { title: "이동", assigneeUid: U.me, dueAt: null, order: 1 });
    await committed;
    let t = await readTask(id);
    await assertSucceeds(tasksSvc.moveTask(me.db, me.actor, t, "doing", 10));
    t = await readTask(id);
    await assertSucceeds(tasksSvc.moveTask(me.db, me.actor, t, "done", 10));
    t = await readTask(id);
    expect(t.completedAt).not.toBeNull();
    await assertSucceeds(tasksSvc.moveTask(me.db, me.actor, t, "doing", 5));
    t = await readTask(id);
    expect(t.completedAt).toBeNull();
    const before = t.lastLogId;
    await assertSucceeds(tasksSvc.moveTask(me.db, me.actor, t, "doing", 7));
    t = await readTask(id);
    expect(t.order).toBe(7);
    expect(t.lastLogId).toBe(before);
  });

  it("배정 → 담당자만 수락, 거절하면 담당 없음", async () => {
    const minji = as(U.minji);
    const doyun = as(U.doyun);
    const haeun = as(U.haeun);
    const { id, committed } = tasksSvc.createTask(minji.db, minji.actor, { title: "배정", assigneeUid: null, dueAt: null, order: 1 });
    await committed;
    let t = await readTask(id);
    await assertSucceeds(tasksSvc.assignTask(minji.db, minji.actor, t, U.doyun));
    t = await readTask(id);
    expect(t.acceptance).toBe("pending");
    await assertFails(tasksSvc.acceptTask(haeun.db, haeun.actor, t));
    await assertSucceeds(tasksSvc.acceptTask(doyun.db, doyun.actor, t));
    t = await readTask(id);
    expect(t.acceptance).toBe("accepted");

    await assertSucceeds(tasksSvc.assignTask(minji.db, minji.actor, t, U.haeun));
    t = await readTask(id);
    await assertSucceeds(tasksSvc.declineTask(haeun.db, haeun.actor, t, "일정이 맞지 않아요"));
    t = await readTask(id);
    expect(t).toMatchObject({ assigneeUid: null, acceptance: "none" });
  });

  it("마감: 남의 수락된 카드는 늦추기만, 담당자 본인은 앞당기기 가능", async () => {
    const minji = as(U.minji);
    const doyun = as(U.doyun);
    const t = await readTask("kAccepted");
    await assertFails(tasksSvc.setDue(minji.db, minji.actor, t, (t.dueAt as number) - DAY));
    await assertSucceeds(tasksSvc.setDue(minji.db, minji.actor, t, (t.dueAt as number) + DAY));
    const t2 = await readTask("kAccepted");
    await assertSucceeds(tasksSvc.setDue(doyun.db, doyun.actor, t2, (t2.dueAt as number) - 2 * DAY));
  });

  it("제목 · 설명 고치기, 링크 추가 · 지우기", async () => {
    const me = as(U.me);
    let t = await readTask("kSelf");
    await assertSucceeds(tasksSvc.editTask(me.db, me.actor, t, { title: "고친 제목", description: "설명" }));
    t = await readTask("kSelf");
    expect(t.title).toBe("고친 제목");
    await assertSucceeds(tasksSvc.addLink(me.db, me.actor, t, { url: "https://docs.google.com/presentation/d/x", title: "슬라이드" }));
    t = await readTask("kSelf");
    expect(t.links).toHaveLength(1);
    expect(t.links[0].kind).toBe("gslides");
    await assertSucceeds(tasksSvc.removeLink(me.db, me.actor, t, t.links[0].id));
    t = await readTask("kSelf");
    expect(t.links).toHaveLength(0);
  });

  it("보관 · 복구는 만든 사람 · 담당자만", async () => {
    const haeun = as(U.haeun);
    const doyun = as(U.doyun);
    const minji = as(U.minji);
    const t = await readTask("kPending");
    await assertFails(tasksSvc.archiveTask(haeun.db, haeun.actor, t));
    await assertSucceeds(tasksSvc.archiveTask(doyun.db, doyun.actor, t));
    await assertSucceeds(tasksSvc.restoreTask(minji.db, minji.actor, await readTask("kPending")));
  });

  it("사건 근거 카드: 보관 · 담당 바꾸기 거부, 링크를 올린 뒤에는 완료 가능", async () => {
    const minji = as(U.minji);
    const doyun = as(U.doyun);
    let t = await readTask("kLocked");
    await assertFails(tasksSvc.archiveTask(doyun.db, doyun.actor, t));
    await assertFails(tasksSvc.assignTask(minji.db, minji.actor, t, U.minji));
    await assertFails(tasksSvc.moveTask(doyun.db, doyun.actor, t, "done", 1));
    await assertSucceeds(tasksSvc.addLink(doyun.db, doyun.actor, t, { url: "https://github.com/x/y", title: "결과물" }));
    t = await readTask("kLocked");
    await assertSucceeds(tasksSvc.moveTask(doyun.db, doyun.actor, t, "done", 1));
  });

  it("의견: 추가(commentCount +1) · 내 의견만 고치기 · 지우기(자리 표시)", async () => {
    const me = as(U.me);
    const minji = as(U.minji);
    const t = await readTask("kOpen");
    const { id, committed } = tasksSvc.addComment(me.db, me.actor, t, "좋아요");
    await assertSucceeds(committed);
    expect((await readTask("kOpen")).commentCount).toBe(t.commentCount + 1);
    await assertFails(tasksSvc.editComment(minji.db, minji.actor, "kOpen", id, "남의 글"));
    await assertSucceeds(tasksSvc.editComment(me.db, me.actor, "kOpen", id, "고친 의견"));
    await assertSucceeds(tasksSvc.deleteComment(me.db, me.actor, await readTask("kOpen"), id));
    await assertFails(tasksSvc.deleteComment(minji.db, minji.actor, await readTask("kOpen"), "c-minji-none"));
  });

  it("팀원이 아니면 만들 수 없다", async () => {
    const out = as(U.outsider);
    await assertFails(tasksSvc.createTask(out.db, out.actor, { title: "x", assigneeUid: null, dueAt: null, order: 1 }).committed);
  });
});

describe.skipIf(!hasEmulator)("서비스 쓰기 ↔ 보안 규칙: 회의", () => {
  let env: RulesTestEnvironment;
  let T: string;
  beforeAll(async () => {
    env = await setupEnv();
    T = await seedTeam(env);
  });
  afterAll(async () => {
    await env?.cleanup();
  });

  const as = (uid: string) => ({ db: dbAs(env, uid), actor: { teamId: T, uid } });

  async function read(path: string): Promise<Record<string, unknown>> {
    let out: Record<string, unknown> = {};
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore() as unknown as Firestore;
      const snap = await getDoc(doc(db, `teams/${T}/${path}`));
      out = normalizeTimestamps({ id: snap.id, ...snap.data() }) as Record<string, unknown>;
    });
    return out;
  }
  const readMeeting = async (id: string): Promise<Meeting> => meetingSchema.parse(await read(`meetings/${id}`));

  it("만들기: 잠금 = 시작 + 24시간, meeting.create 기록", async () => {
    const me = as(U.me);
    const heldAt = Date.now() + 3 * DAY;
    const { id, committed } = meetSvc.createMeeting(me.db, me.actor, { title: "5차 회의", heldAt, endAt: heldAt + 2 * HOUR, place: "중앙도서관" });
    await assertSucceeds(committed);
    const m = await readMeeting(id);
    expect(m.attendanceLockAt - m.heldAt).toBe(24 * HOUR);
    const log = await read(`logs/${m.lastLogId}`);
    expect(log).toMatchObject({ type: "meeting.create", actorUid: U.me, targetId: id });
  });

  it("일정 확정과 같은 형식(buildMeetingCreate)도 통과", async () => {
    const me = as(U.me);
    const { writeBatch } = await import("firebase/firestore");
    const w = meetSvc.buildMeetingCreate(me.db, me.actor, { title: "6차 회의", heldAt: Date.now() + 5 * DAY, endAt: null, place: "", scheduleId: null });
    const b = writeBatch(me.db);
    meetSvc.applyMeetingCreate(b, w);
    await assertSucceeds(b.commit());
  });

  it("참석: 시작 ~ 잠금 사이만 (진행 중 회의 허용, 잠긴 · 예정 회의 거부)", async () => {
    const me = as(U.me);
    await assertSucceeds(meetSvc.setAttendance(me.db, me.actor, await readMeeting("mNow"), U.doyun, "absent"));
    await assertSucceeds(meetSvc.setAttendance(me.db, me.actor, await readMeeting("mNow"), U.me, "present"));
    expect((await readMeeting("mNow")).attendance).toMatchObject({ [U.doyun]: "absent", [U.me]: "present" });
    await assertFails(meetSvc.setAttendance(me.db, me.actor, await readMeeting("mLocked"), U.doyun, "present"));
    await assertFails(meetSvc.setAttendance(me.db, me.actor, await readMeeting("mFuture"), U.me, "present"));
  });

  it("시각 변경은 시작 전에만 (잠금 시각을 함께 맞춘다)", async () => {
    const me = as(U.me);
    const f = await readMeeting("mFuture");
    await assertSucceeds(meetSvc.editMeeting(me.db, me.actor, f, { title: f.title, place: "정문 앞 카페", heldAt: f.heldAt + HOUR, endAt: null }));
    const n = await readMeeting("mNow");
    await assertFails(meetSvc.editMeeting(me.db, me.actor, n, { title: n.title, place: n.place, heldAt: n.heldAt + HOUR, endAt: n.endAt }));
    await assertSucceeds(meetSvc.editMeeting(me.db, me.actor, n, { title: "제목만", place: n.place, heldAt: n.heldAt, endAt: n.endAt }));
  });

  it("메모: 읽은 버전 + 1로 저장, 남이 먼저 저장했으면 NotesConflictError(누가)", async () => {
    const minji = as(U.minji);
    const seojun = as(U.seojun);
    const m = await readMeeting("mLocked"); // 잠긴 회의도 메모는 고칠 수 있다
    const v = await meetSvc.saveNotes(minji.db, minji.actor, m, "민지 메모", m.notesVersion);
    expect(v).toBe(m.notesVersion + 1);
    // 서준은 예전 버전을 읽은 채로 저장 → 덮어쓰지 않고 충돌
    const err = await meetSvc.saveNotes(seojun.db, seojun.actor, m, "서준 메모", m.notesVersion).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(meetSvc.NotesConflictError);
    expect((err as InstanceType<typeof meetSvc.NotesConflictError>).byUid).toBe(U.minji);
    expect((await readMeeting("mLocked")).notes).toBe("민지 메모");
  });

  it("결정 사항 → 할 일: 카드 + 기록 + 연결을 한 번에, 두 번째는 ALREADY_LINKED", async () => {
    const minji = as(U.minji);
    const me = as(U.me);
    const decisionId = await meetSvc.addDecision(minji.db, minji.actor, "mLocked", { text: "시연 영상 녹화", assigneeUid: U.doyun, dueAt: Date.now() + 5 * DAY });
    const taskId = await meetSvc.decisionToTask(minji.db, minji.actor, "mLocked", decisionId, { order: 1, memberUids: MEMBERS });
    const task = taskSchema.parse(await read(`tasks/${taskId}`));
    expect(task).toMatchObject({ title: "시연 영상 녹화", assigneeUid: U.doyun, acceptance: "pending", sourceMeetingId: "mLocked" });
    expect((await readMeeting("mLocked")).decisions.find((d) => d.id === decisionId)?.taskId).toBe(taskId);
    const again = await meetSvc.decisionToTask(me.db, me.actor, "mLocked", decisionId, { order: 1, memberUids: MEMBERS }).catch((e: unknown) => e);
    expect(again).toBeInstanceOf(meetSvc.DecisionError);
    // 연결된 줄은 지울 수 없다
    const del = await meetSvc.updateDecision(me.db, me.actor, "mLocked", decisionId, null).catch((e: unknown) => e);
    expect(del).toBeInstanceOf(meetSvc.DecisionError);
  });

  it("결정 사항의 담당자가 팀을 나갔으면 담당 없음으로, 내 것이면 self", async () => {
    const me = as(U.me);
    const d1 = await meetSvc.addDecision(me.db, me.actor, "mNow", { text: "나간 사람 일", assigneeUid: "u-left", dueAt: null });
    const t1 = await meetSvc.decisionToTask(me.db, me.actor, "mNow", d1, { order: 1, memberUids: MEMBERS });
    expect(taskSchema.parse(await read(`tasks/${t1}`))).toMatchObject({ assigneeUid: null, acceptance: "none" });
    const d2 = await meetSvc.addDecision(me.db, me.actor, "mNow", { text: "내 일", assigneeUid: U.me, dueAt: null });
    const t2 = await meetSvc.decisionToTask(me.db, me.actor, "mNow", d2, { order: 1, memberUids: MEMBERS });
    expect(taskSchema.parse(await read(`tasks/${t2}`)).acceptance).toBe("self");
  });

  it("팀원이 아니면 결정 사항을 고칠 수 없다", async () => {
    const out = as(U.outsider);
    await assertFails(meetSvc.addDecision(out.db, out.actor, "mNow", { text: "x", assigneeUid: null, dueAt: null }));
  });
});
