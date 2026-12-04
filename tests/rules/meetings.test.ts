// 일정 · 가능한 시간 · 회의 규칙: 기록 묶음, 자기 응답만, 참석 잠금(⑧), 메모 버전
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  Timestamp,
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";
import { DAY, DAYS, HOUR, U, dbAs, hasEmulator, logDoc, seedTeam, setupEnv } from "./helpers";

describe.skipIf(!hasEmulator)("규칙: 일정 · 회의", () => {
  let env: RulesTestEnvironment;
  let T: string;
  let n = 0;
  beforeAll(async () => {
    env = await setupEnv();
    T = await seedTeam(env);
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  const nextId = (p: string) => `${p}-${(n += 1)}`;
  const ts = (ms: number) => Timestamp.fromMillis(ms);

  /* ── 일정 ── */

  function createSchedule(by: string, over: DocumentData = {}, withLog = true) {
    const db = dbAs(env, by);
    const sid = nextId("s");
    const logId = nextId("log");
    const b = writeBatch(db);
    b.set(doc(db, `teams/${T}/schedules/${sid}`), {
      title: "12월 첫째 주 회의 잡기",
      days: DAYS,
      startHour: 9,
      endHour: 21,
      closesAt: ts(Date.now() + 3 * DAY),
      status: "open",
      confirmed: null,
      placeVoteId: null,
      createdBy: by,
      createdAt: serverTimestamp(),
      lastLogId: logId,
      ...over,
    });
    if (withLog) b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("schedule.create", "schedule", sid, by));
    return b.commit();
  }

  function newMeeting(by: string, heldAtMs: number, logId: string, over: DocumentData = {}): DocumentData {
    return {
      title: "5차 회의",
      heldAt: ts(heldAtMs),
      endAt: null,
      place: "중앙도서관",
      attendance: {},
      attendanceLockAt: ts(heldAtMs + DAY),
      notes: "",
      notesVersion: 0,
      decisions: [],
      scheduleId: null,
      createdBy: by,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLogId: logId,
      ...over,
    };
  }

  /** 일정 확정 묶음: 일정 update + 회의 create + 기록 2개 */
  function confirm(by: string, sid: string, opts: { withMeeting?: boolean; byUid?: string; date?: string } = {}) {
    const db = dbAs(env, by);
    const mid = nextId("m");
    const logS = nextId("log");
    const logM = nextId("log");
    const b = writeBatch(db);
    b.update(doc(db, `teams/${T}/schedules/${sid}`), {
      status: "confirmed",
      confirmed: { date: opts.date ?? DAYS[3], startHour: 15, endHour: 17, meetingId: mid, byUid: opts.byUid ?? by, at: serverTimestamp() },
      lastLogId: logS,
    });
    b.set(doc(db, `teams/${T}/logs/${logS}`), logDoc("schedule.confirm", "schedule", sid, by));
    if (opts.withMeeting !== false) {
      b.set(doc(db, `teams/${T}/meetings/${mid}`), newMeeting(by, Date.now() + 5 * DAY, logM, { scheduleId: sid }));
      b.set(doc(db, `teams/${T}/logs/${logM}`), logDoc("meeting.create", "meeting", mid, by));
    }
    return b.commit();
  }

  describe("일정 만들기 · 확정", () => {
    it("schedule.create 기록과 함께면 허용, 없으면 거부", async () => {
      await assertSucceeds(createSchedule(U.me));
      await assertSucceeds(updateDoc(doc(dbAs(env, U.me), `teams/${T}/schedules/sOpen`), { placeVoteId: "v1" }));
      await assertFails(updateDoc(doc(dbAs(env, U.me), `teams/${T}/schedules/sOpen`), { placeVoteId: "v2" }));
      await assertFails(createSchedule(U.me, {}, false));
      await assertFails(createSchedule(U.me, { days: DAYS.slice(0, 6) }));
      await assertFails(createSchedule(U.me, { status: "confirmed" }));
      await assertFails(createSchedule(U.outsider));
    });

    it("확정: 회의 문서와 기록이 같은 묶음이면 허용", async () => {
      await assertFails(confirm(U.me, "sOpen", { withMeeting: false }));
      await assertFails(confirm(U.me, "sOpen", { byUid: U.minji }));
      await assertFails(confirm(U.me, "sOpen", { date: "2027-01-01" }));
      await assertSucceeds(confirm(U.me, "sOpen"));
    });

    it("이미 확정된 일정은 다시 못 바꾼다", async () => {
      await assertFails(confirm(U.me, "sDone"));
      await assertFails(updateDoc(doc(dbAs(env, U.me), `teams/${T}/schedules/sDone`), { placeVoteId: "v1" }));
    });
  });

  describe("가능한 시간: 자기 응답만", () => {
    const resp = (uid: string, over: DocumentData = {}) => ({
      uid, slots: ["2026-12-03T15", "2026-12-03T16"], none: false, updatedAt: serverTimestamp(), ...over,
    });

    it("내 응답 쓰기 허용, 남의 응답 · 200칸 초과 · 확정된 일정은 거부", async () => {
      const s = await seedTeam(env);
      const ref = (by: string, uid: string, sid = "sOpen") => doc(dbAs(env, by), `teams/${s}/schedules/${sid}/responses/${uid}`);
      await assertSucceeds(setDoc(ref(U.me, U.me), resp(U.me)));
      await assertSucceeds(setDoc(ref(U.me, U.me), resp(U.me, { slots: [], none: true })));
      await assertFails(setDoc(ref(U.me, U.seojun), resp(U.seojun)));
      await assertFails(setDoc(ref(U.me, U.me), resp(U.seojun)));
      await assertFails(setDoc(ref(U.me, U.me), resp(U.me, { slots: Array.from({ length: 201 }, (_, i) => `s${i}`) })));
      await assertFails(setDoc(ref(U.me, U.me), resp(U.me, { none: true })));
      await assertFails(setDoc(ref(U.me, U.me, "sDone"), resp(U.me)));
      await assertFails(setDoc(ref(U.outsider, U.outsider), resp(U.outsider)));
    });
  });

  /* ── 회의 ── */

  function createMeeting(by: string, heldAtMs: number, over: DocumentData = {}, withLog = true) {
    const db = dbAs(env, by);
    const mid = nextId("m");
    const logId = nextId("log");
    const b = writeBatch(db);
    b.set(doc(db, `teams/${T}/meetings/${mid}`), newMeeting(by, heldAtMs, logId, over));
    if (withLog) b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("meeting.create", "meeting", mid, by));
    return b.commit();
  }

  function changeMeeting(by: string, mid: string, patch: DocumentData, type: string | null) {
    const db = dbAs(env, by);
    const logId = nextId("log");
    const b = writeBatch(db);
    b.update(doc(db, `teams/${T}/meetings/${mid}`), { ...patch, updatedAt: serverTimestamp(), ...(type ? { lastLogId: logId } : {}) });
    if (type) b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc(type, "meeting", mid, by));
    return b.commit();
  }

  describe("회의 만들기", () => {
    it("meeting.create 기록과 함께, 잠금 = 시작 + 24시간", async () => {
      const at = Date.now() + 3 * DAY;
      await assertSucceeds(createMeeting(U.me, at));
      await assertFails(createMeeting(U.me, at, {}, false));
      await assertFails(createMeeting(U.me, at, { attendanceLockAt: ts(at + 48 * HOUR) }));
      await assertFails(createMeeting(U.me, at, { attendance: { [U.me]: "present" } }));
      await assertFails(createMeeting(U.me, at, { notesVersion: 3 }));
    });
  });

  describe("⑧ 참석 기록", () => {
    it("시작 뒤 ~ 잠금 전, meeting.attendance 기록과 함께면 허용", async () => {
      await assertSucceeds(changeMeeting(U.me, "mNow", { attendance: { [U.me]: "present", [U.doyun]: "absent" } }, "meeting.attendance"));
    });

    it("기록 없이 · 다른 종류 기록 · 팀원 아닌 사람 · 잘못된 값은 거부", async () => {
      await assertFails(changeMeeting(U.me, "mNow", { attendance: { [U.me]: "absent" } }, null));
      await assertFails(changeMeeting(U.me, "mNow", { attendance: { [U.me]: "absent" } }, "meeting.edit"));
      await assertFails(changeMeeting(U.me, "mNow", { attendance: { [U.outsider]: "present" } }, "meeting.attendance"));
      await assertFails(changeMeeting(U.me, "mNow", { attendance: { [U.me]: "late" } }, "meeting.attendance"));
      await assertFails(changeMeeting(U.outsider, "mNow", { attendance: { [U.me]: "present" } }, "meeting.attendance"));
    });

    it("잠긴 회의 · 아직 시작 안 한 회의의 참석 기록은 거부", async () => {
      await assertFails(changeMeeting(U.doyun, "mLocked", { attendance: { [U.doyun]: "present" } }, "meeting.attendance"));
      await assertFails(changeMeeting(U.me, "mFuture", { attendance: { [U.me]: "present" } }, "meeting.attendance"));
    });

    it("잠금 시각 · 만든 사람은 못 바꾼다", async () => {
      await assertFails(changeMeeting(U.me, "mLocked", { attendanceLockAt: ts(Date.now() + DAY) }, "meeting.edit"));
      await assertFails(changeMeeting(U.me, "mNow", { createdBy: U.me }, null));
    });
  });

  describe("회의 시각 · 메모", () => {
    it("시작 전 회의는 시각을 미래로 옮길 수 있다 (잠금도 함께, meeting.edit 기록)", async () => {
      const at = Date.now() + 4 * DAY;
      await assertSucceeds(changeMeeting(U.me, "mFuture", { heldAt: ts(at), attendanceLockAt: ts(at + DAY) }, "meeting.edit"));
      await assertFails(changeMeeting(U.me, "mFuture", { heldAt: ts(at + HOUR), attendanceLockAt: ts(at + HOUR + DAY) }, null));
      await assertFails(changeMeeting(U.me, "mFuture", { heldAt: ts(at + HOUR) }, "meeting.edit"));
      await assertFails(changeMeeting(U.me, "mFuture", { heldAt: ts(Date.now() - HOUR), attendanceLockAt: ts(Date.now() - HOUR + DAY) }, "meeting.edit"));
    });

    it("이미 시작한 회의 시각은 못 바꾼다", async () => {
      const at = Date.now() + DAY;
      await assertFails(changeMeeting(U.me, "mNow", { heldAt: ts(at), attendanceLockAt: ts(at + DAY) }, "meeting.edit"));
    });

    it("메모는 읽은 버전 + 1로만 (남이 먼저 저장했으면 거부)", async () => {
      await assertSucceeds(changeMeeting(U.me, "mNow", { notes: "첫 메모", notesVersion: 1 }, null));
      await assertFails(changeMeeting(U.minji, "mNow", { notes: "늦게 저장", notesVersion: 1 }, null));
      await assertFails(changeMeeting(U.minji, "mNow", { notes: "버전 안 올림" }, null));
      await assertSucceeds(changeMeeting(U.minji, "mNow", { notes: "최신 위에 저장", notesVersion: 2 }, null));
      await assertFails(changeMeeting(U.minji, "mNow", { notes: "가".repeat(5001), notesVersion: 3 }, null));
    });

    it("결정 사항은 기록 없이 수정 가능, 실제 삭제는 불가", async () => {
      const decision = { id: "d1", text: "시연 영상 녹화", assigneeUid: null, dueAt: null, taskId: null };
      await assertSucceeds(changeMeeting(U.me, "mNow", { decisions: [decision] }, null));
      const db = dbAs(env, U.me);
      await assertFails(deleteDoc(doc(db, `teams/${T}/meetings/mNow`)));
    });
  });
});
