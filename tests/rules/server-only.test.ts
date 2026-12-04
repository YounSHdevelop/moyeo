// 보안 리뷰 뒤: 예전에 규칙이 "형식이 맞으면" 허용하던 브라우저 쓰기가 이제 전부 거부되는지.
// (예전 tests/rules/tasks · meetings · taskService 테스트의 "허용" 묶음을 그대로 보내 본다.
//  같은 기능의 권한 판정은 서버가 하며 tests/api/tasks.test.ts · meetings.test.ts가 확인한다.)
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { arrayUnion, doc, getDoc, getDocs, collection, serverTimestamp, setDoc, updateDoc, writeBatch, type DocumentData } from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";
import { DAY, DAYS, HOUR, U, dbAs, hasEmulator, logDoc, seedTeam, setupEnv, ts } from "./helpers";

describe.skipIf(!hasEmulator)("규칙: 근거 · 기여도 쓰기는 서버만", () => {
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
  const cache = new Map<string, ReturnType<typeof dbAs>>();
  const as = (u: string) => {
    let db = cache.get(u);
    if (!db) {
      db = dbAs(env, u);
      cache.set(u, db);
    }
    return db;
  };
  const d = (u: string, p: string) => doc(as(u), `teams/${T}/${p}`);
  const nextId = (p: string) => `${p}-${(n += 1)}`;

  /** 예전 규칙에서 통과하던 "변경 + 같은 묶음 기록" */
  function withLog(by: string, path: string, data: DocumentData, type: string, targetType: string, targetId: string, mode: "set" | "update") {
    const db = as(by);
    const logId = nextId("log");
    const b = writeBatch(db);
    const ref = doc(db, `teams/${T}/${path}`);
    if (mode === "set") b.set(ref, { ...data, lastLogId: logId });
    else b.update(ref, { ...data, lastLogId: logId });
    b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc(type, targetType, targetId, by));
    return b.commit();
  }

  const newTask = (by: string): DocumentData => ({
    title: "자료 조사", description: "", status: "todo", order: 1, assigneeUid: null, acceptance: "none",
    assignedBy: null, assignedAt: null, acceptedAt: null, dueAt: null, links: [], commentCount: 0, archived: false,
    caseLock: null, sourceMeetingId: null, createdBy: by, createdAt: serverTimestamp(), updatedAt: serverTimestamp(), completedAt: null,
  });
  const newMeeting = (by: string, heldAt: number): DocumentData => ({
    title: "5차 회의", heldAt: ts(heldAt), endAt: null, place: "", attendance: {}, attendanceLockAt: ts(heldAt + DAY),
    notes: "", notesVersion: 0, decisions: [], scheduleId: null, createdBy: by, createdAt: serverTimestamp(), updatedAt: serverTimestamp(),
  });

  it("할 일: 만들기 · 상태 · 순서만 · 수락 · 마감 · 보관 · 링크 전부 거부", async () => {
    await assertFails(withLog(U.me, `tasks/${nextId("k")}`, newTask(U.me), "task.create", "task", "x", "set"));
    await assertFails(withLog(U.me, "tasks/kSelf", { status: "doing", updatedAt: serverTimestamp() }, "task.status", "task", "kSelf", "update"));
    await assertFails(updateDoc(d(U.me, "tasks/kSelf"), { order: 5, updatedAt: serverTimestamp() }));
    await assertFails(withLog(U.doyun, "tasks/kPending", { acceptance: "accepted", acceptedAt: serverTimestamp(), updatedAt: serverTimestamp() }, "task.accept", "task", "kPending", "update"));
    await assertFails(withLog(U.minji, "tasks/kAccepted", { dueAt: ts(Date.now() + 9 * DAY), updatedAt: serverTimestamp() }, "task.due", "task", "kAccepted", "update"));
    await assertFails(withLog(U.minji, "tasks/kOpen", { archived: true, updatedAt: serverTimestamp() }, "task.archive", "task", "kOpen", "update"));
    await assertFails(
      withLog(U.me, "tasks/kSelf", { links: [{ id: "l1", url: "https://a.b", title: "t", kind: "other", addedBy: U.me, addedAt: ts(Date.now()) }], updatedAt: serverTimestamp() }, "task.link_add", "task", "kSelf", "update"),
    );
  });

  it("의견: 추가 · 고치기 · 지우기 전부 거부", async () => {
    const db = as(U.me);
    const logId = nextId("log");
    const b = writeBatch(db);
    b.set(doc(db, `teams/${T}/tasks/kOpen/comments/${nextId("c")}`), { authorUid: U.me, body: "의견", createdAt: serverTimestamp(), editedAt: null, deleted: false });
    b.update(doc(db, `teams/${T}/tasks/kOpen`), { commentCount: 2, updatedAt: serverTimestamp(), lastLogId: logId });
    b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("comment.add", "task", "kOpen", U.me));
    await assertFails(b.commit());
    await assertFails(updateDoc(d(U.minji, "tasks/kOpen/comments/c-minji"), { body: "고침", editedAt: serverTimestamp() }));
    await assertSucceeds(getDocs(collection(as(U.me), `teams/${T}/tasks/kOpen/comments`)));
  });

  it("회의: 만들기 · 참석 · 시각 · 메모 · 결정 사항 전부 거부", async () => {
    await assertFails(withLog(U.me, `meetings/${nextId("m")}`, newMeeting(U.me, Date.now() + 2 * DAY), "meeting.create", "meeting", "x", "set"));
    await assertFails(withLog(U.me, "meetings/mNow", { [`attendance.${U.me}`]: "present", updatedAt: serverTimestamp() }, "meeting.attendance", "meeting", "mNow", "update"));
    await assertFails(withLog(U.me, "meetings/mFuture", { heldAt: ts(Date.now() + 3 * DAY), attendanceLockAt: ts(Date.now() + 4 * DAY), updatedAt: serverTimestamp() }, "meeting.edit", "meeting", "mFuture", "update"));
    await assertFails(updateDoc(d(U.me, "meetings/mNow"), { notes: "메모", notesVersion: 1, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(d(U.me, "meetings/mNow"), { decisions: [{ id: "d1", text: "결정", assigneeUid: null, dueAt: null, taskId: null }], updatedAt: serverTimestamp() }));
    await assertSucceeds(getDoc(d(U.me, "meetings/mNow")));
    await assertSucceeds(getDocs(collection(as(U.me), `teams/${T}/meetings/mNow/noteVersions`)));
    await assertFails(getDocs(collection(as(U.outsider), `teams/${T}/meetings/mNow/noteVersions`)));
  });

  it("일정: 만들기 · 내 가능한 시간 · 확정 · 장소 투표 연결 전부 거부", async () => {
    await assertFails(
      withLog(U.me, `schedules/${nextId("s")}`, {
        title: "회의 잡기", days: DAYS, startHour: 9, endHour: 21, closesAt: ts(Date.now() + 3 * DAY), status: "open",
        confirmed: null, placeVoteId: null, createdBy: U.me, createdAt: serverTimestamp(),
      }, "schedule.create", "schedule", "x", "set"),
    );
    await assertFails(setDoc(d(U.me, `schedules/sOpen/responses/${U.me}`), { uid: U.me, slots: [], none: true, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(d(U.me, "schedules/sOpen"), { placeVoteId: "vNamed" }));
    await assertSucceeds(getDocs(collection(as(U.me), `teams/${T}/schedules/sOpen/responses`)));
  });

  it("남은 브라우저 쓰기: 내 lastSeenAt · 공지 읽음(나만)", async () => {
    await assertSucceeds(updateDoc(d(U.haeun, `members/${U.haeun}`), { lastSeenAt: serverTimestamp() }));
    await assertFails(updateDoc(d(U.haeun, `members/${U.haeun}`), { lastSeenAt: ts(Date.now() + HOUR) }));
    await assertSucceeds(updateDoc(doc(as(U.haeun), `teams/${T}`), { "pinnedNotice.readBy": arrayUnion(U.haeun) }));
    await assertFails(updateDoc(doc(as(U.haeun), `teams/${T}`), { "pinnedNotice.readBy": arrayUnion(U.seojun) }));
  });
});
