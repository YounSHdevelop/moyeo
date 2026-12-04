// 리뷰(docs/review/fable-review.md) 치명 · 높음 시나리오의 "브라우저 직접 쓰기" 경로 회귀 테스트.
// 리뷰 검증 스크립트(probe.cjs)의 1~9번을 그대로 옮겼다 — 고친 뒤에는 전부 거부(DENIED)여야 한다.
// 근거 · 기여도에 쓰이는 쓰기는 이제 서버(Route Handler)만 하므로, 브라우저가 남은 일은
// 내 lastSeenAt(서버 시각)과 공지 읽음 표시(나만 추가)뿐이다.
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { arrayUnion, doc, serverTimestamp, setDoc, updateDoc, writeBatch } from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";
import { DAY, HOUR, U, dbAs, hasEmulator, logDoc, meetingSeed, seedTeam, setupEnv, taskSeed, ts } from "./helpers";

describe.skipIf(!hasEmulator)("규칙 회귀: 리뷰 치명 · 높음 (브라우저 직접 쓰기)", () => {
  let env: RulesTestEnvironment;
  let T: string;
  const A = U.seojun; // 공격자 (팀원)
  const V = U.doyun; // 피해자 · 대상자
  beforeAll(async () => {
    env = await setupEnv();
    T = await seedTeam(env);
    const now = Date.now();
    await env.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      const acc = { assigneeUid: V, acceptance: "accepted", assignedBy: U.minji, assignedAt: ts(now - 9 * DAY), acceptedAt: ts(now - 9 * DAY) };
      await setDoc(doc(db, `teams/${T}/tasks/kDone`), taskSeed({ ...acc, dueAt: ts(now - 5 * DAY), status: "done", completedAt: ts(now - 6 * DAY) }));
      await setDoc(doc(db, `teams/${T}/tasks/kDone2`), taskSeed({ ...acc, dueAt: ts(now - 5 * DAY), status: "done", completedAt: ts(now - 6 * DAY) }));
      for (const id of ["kOver", "kOver2", "kOver3", "kOver4"]) {
        await setDoc(doc(db, `teams/${T}/tasks/${id}`), taskSeed({ ...acc, dueAt: ts(now - 3 * DAY), status: "doing" }));
      }
      await setDoc(
        doc(db, `teams/${T}/tasks/kLockedDone`),
        taskSeed({
          ...acc,
          dueAt: ts(now - 3 * DAY),
          status: "done",
          completedAt: ts(now - HOUR),
          caseLock: "c1",
          links: [{ id: "x", url: "https://a.b", title: "t", kind: "other", addedBy: V, addedAt: ts(now) }],
        }),
      );
      await setDoc(doc(db, `teams/${T}/meetings/mLockedNotes`), meetingSeed(now - 3 * DAY, { attendance: { [V]: "absent" }, notes: "중요한 회의록", notesVersion: 3 }));
    });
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

  it("C1 지난 시각(23시간 59분 전)으로 회의를 만들고 남을 불참으로 기록 → 거부 (probe 1a · 1b)", async () => {
    const held = Date.now() - DAY + 60_000;
    const b = writeBatch(as(A));
    b.set(d(A, "meetings/mFake"), {
      ...meetingSeed(held),
      createdBy: A,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLogId: "lf1",
    });
    b.set(d(A, "logs/lf1"), logDoc("meeting.create", "meeting", "mFake", A));
    await assertFails(b.commit());

    const b2 = writeBatch(as(A));
    b2.update(d(A, "meetings/mNow"), { [`attendance.${V}`]: "absent", updatedAt: serverTimestamp(), lastLogId: "lf2" });
    b2.set(d(A, "logs/lf2"), logDoc("meeting.attendance", "meeting", "mNow", A));
    await assertFails(b2.commit());
  });

  it("C2 · C3 남의 완료 카드를 되돌리고 기록은 comment.delete로 위장 → 거부 (probe 2)", async () => {
    const b = writeBatch(as(A));
    b.update(d(A, "tasks/kDone"), { status: "doing", completedAt: null, updatedAt: serverTimestamp(), lastLogId: "l2" });
    b.set(d(A, "logs/l2"), logDoc("comment.delete", "task", "kDone", A, { targetLabel: "", data: {} }));
    await assertFails(b.commit());
  });

  it("C2 남의 완료 카드 담당을 나로 바꾸기 → 거부 (probe 3)", async () => {
    const b = writeBatch(as(A));
    b.update(d(A, "tasks/kDone2"), {
      assigneeUid: A,
      acceptance: "self",
      assignedBy: A,
      assignedAt: serverTimestamp(),
      acceptedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      lastLogId: "l3",
    });
    b.set(d(A, "logs/l3"), logDoc("task.edit", "task", "kDone2", A));
    await assertFails(b.commit());
  });

  it("H1 형식이 틀린 값(links 원소 · order NaN · decisions 원소)으로 문서를 숨기기 → 거부 (probe 4a · 4b · 4c)", async () => {
    const b = writeBatch(as(V));
    b.update(d(V, "tasks/kOver"), { links: ["junk"], updatedAt: serverTimestamp(), lastLogId: "l4" });
    b.set(d(V, "logs/l4"), logDoc("task.link_add", "task", "kOver", V));
    await assertFails(b.commit());
    await assertFails(updateDoc(d(V, "tasks/kOver2"), { order: NaN, updatedAt: serverTimestamp() }));
    await assertFails(updateDoc(d(V, "meetings/mLocked"), { decisions: [42], updatedAt: serverTimestamp() }));
  });

  it("H2 담당자가 이미 지난 자기 마감을 30일 뒤로 → 거부 (probe 5)", async () => {
    const b = writeBatch(as(V));
    b.update(d(V, "tasks/kOver3"), { dueAt: ts(Date.now() + 30 * DAY), updatedAt: serverTimestamp(), lastLogId: "l5" });
    b.set(d(V, "logs/l5"), logDoc("task.due", "task", "kOver3", V));
    await assertFails(b.commit());
  });

  it("M3 javascript: 주소 · 남의 이름으로 링크 올리기 → 거부 (probe 6)", async () => {
    const b = writeBatch(as(A));
    b.update(d(A, "tasks/kOver4"), {
      links: [{ id: "z", url: "javascript:alert(1)", title: "결과물", kind: "gdocs", addedBy: V, addedAt: ts(Date.now()) }],
      updatedAt: serverTimestamp(),
      lastLogId: "l6",
    });
    b.set(d(A, "logs/l6"), logDoc("task.link_add", "task", "kOver4", A));
    await assertFails(b.commit());
  });

  it("C3 지난 회의 메모 · 제목을 기록 없이 덮어쓰기 → 거부 (probe 7)", async () => {
    await assertFails(updateDoc(d(A, "meetings/mLockedNotes"), { notes: "", notesVersion: 4, title: "바뀐 제목", updatedAt: serverTimestamp() }));
  });

  it("C2 사건 근거 카드(대상자가 완료)를 남이 다시 미완료로 → 거부 (probe 8)", async () => {
    const b = writeBatch(as(A));
    b.update(d(A, "tasks/kLockedDone"), { status: "doing", completedAt: null, updatedAt: serverTimestamp(), lastLogId: "l8" });
    b.set(d(A, "logs/l8"), logDoc("task.status", "task", "kLockedDone", A));
    await assertFails(b.commit());
  });

  it("M9 users/{나}에 임의 큰 값 → 거부 (probe 9)", async () => {
    await assertFails(setDoc(doc(as(A), `users/${A}`), { admin: true, blob: "x".repeat(50_000) }));
  });

  it("C3 기록만 따로 쓰기 · 공지 덮어쓰기 · 일정 응답 직접 쓰기도 거부", async () => {
    await assertFails(setDoc(d(A, "logs/solo"), logDoc("task.status", "task", "kOver", A)));
    const b = writeBatch(as(A));
    b.update(doc(as(A), `teams/${T}`), { pinnedNotice: { text: "새 공지", byUid: A, at: serverTimestamp(), readBy: [A] } });
    b.set(d(A, "logs/ln"), logDoc("notice.set", "team", T, A));
    await assertFails(b.commit());
    await assertFails(updateDoc(doc(as(A), `teams/${T}`), { pinnedNotice: null }));
    await assertFails(
      setDoc(d(A, `schedules/sOpen/responses/${A}`), { uid: A, slots: ["2026-12-03T15"], none: false, updatedAt: serverTimestamp() }),
    );
  });

  it("브라우저에 남은 쓰기: 내 lastSeenAt(서버 시각) · 공지 읽음(나만 추가)은 허용", async () => {
    await assertSucceeds(updateDoc(d(A, `members/${A}`), { lastSeenAt: serverTimestamp() }));
    await assertSucceeds(updateDoc(doc(as(A), `teams/${T}`), { "pinnedNotice.readBy": arrayUnion(A) }));
  });
});
