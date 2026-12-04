// 할 일 · 의견 규칙: 기록 묶음(⑥), 수락, 마감(⑦), 사건 근거 카드 잠금
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type DocumentData,
} from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";
import { DAY, U, dbAs, hasEmulator, logDoc, seedTeam, setupEnv, ts } from "./helpers";

describe.skipIf(!hasEmulator)("규칙: 할 일 · 의견", () => {
  let env: RulesTestEnvironment;
  let T: string;
  let n = 0;
  beforeAll(async () => {
    env = await setupEnv();
  });
  afterAll(async () => {
    await env?.cleanup();
  });
  // 테스트마다 새 팀 (같은 카드를 여러 테스트가 바꾸므로)
  const fresh = async () => {
    T = await seedTeam(env);
  };
  const nextId = (p: string) => `${p}-${(n += 1)}`;

  /** 브라우저가 보낼 새 할 일 (담당 없음) */
  function newTask(by: string, logId: string, over: DocumentData = {}): DocumentData {
    return {
      title: "자료 조사",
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
      createdBy: by,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
      completedAt: null,
      lastLogId: logId,
      ...over,
    };
  }

  /** 할 일 만들기 묶음: tasks/{id} + logs/{logId} */
  function createTask(by: string, over: DocumentData = {}, logOver: DocumentData = {}, withLog = true) {
    const db = dbAs(env, by);
    const taskId = nextId("k");
    const logId = nextId("log");
    const b = writeBatch(db);
    b.set(doc(db, `teams/${T}/tasks/${taskId}`), newTask(by, logId, over));
    if (withLog) b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("task.create", "task", taskId, by, logOver));
    return b.commit();
  }

  /** 할 일 변경 묶음: 카드 update(+lastLogId, updatedAt) + 기록 */
  function changeTask(by: string, taskId: string, patch: DocumentData, type = "task.edit", withLog = true) {
    const db = dbAs(env, by);
    const logId = nextId("log");
    const b = writeBatch(db);
    b.update(doc(db, `teams/${T}/tasks/${taskId}`), {
      ...patch,
      updatedAt: serverTimestamp(),
      ...(withLog ? { lastLogId: logId } : {}),
    });
    if (withLog) b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc(type, "task", taskId, by));
    return b.commit();
  }

  describe("⑥ 만들기는 task.create 기록과 한 묶음", () => {
    beforeAll(fresh);

    it("기록과 함께면 허용", async () => {
      await assertSucceeds(createTask(U.me));
    });

    it("기록 없이 · 다른 종류 기록 · 다른 카드를 가리키는 기록이면 거부", async () => {
      await assertFails(createTask(U.me, {}, {}, false));
      await assertFails(createTask(U.me, {}, { type: "task.edit" }));
      await assertFails(createTask(U.me, {}, { targetId: "kOpen" }));
      await assertFails(createTask(U.me, {}, { actorUid: U.minji }));
    });

    it("이미 있는 기록 ID를 다시 걸면 거부", async () => {
      const db = dbAs(env, U.me);
      await assertFails(setDoc(doc(db, `teams/${T}/tasks/kReuse`), newTask(U.me, "l0")));
    });

    it("팀원이 아니거나 남을 만든 사람으로 적거나 사건 잠금을 걸면 거부", async () => {
      await assertFails(createTask(U.outsider));
      await assertFails(createTask(U.me, { createdBy: U.minji }));
      await assertFails(createTask(U.me, { caseLock: "c1" }));
      await assertFails(createTask(U.me, { title: "" }));
      await assertFails(createTask(U.me, { title: "가".repeat(61) }));
      await assertFails(createTask(U.me, { createdAt: ts(Date.now()) }));
      await assertFails(createTask(U.me, { unknownField: true }));
    });

    it("담당 배정: 나 → self, 남 → pending, 남에게 accepted로 만들기 · 팀원 아닌 담당은 거부", async () => {
      await assertSucceeds(createTask(U.me, { assigneeUid: U.me, acceptance: "self", assignedBy: U.me, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() }));
      await assertSucceeds(createTask(U.me, { assigneeUid: U.doyun, acceptance: "pending", assignedBy: U.me, assignedAt: serverTimestamp() }));
      await assertFails(createTask(U.me, { assigneeUid: U.doyun, acceptance: "accepted", assignedBy: U.me, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() }));
      await assertFails(createTask(U.me, { assigneeUid: U.outsider, acceptance: "pending", assignedBy: U.me, assignedAt: serverTimestamp() }));
      await assertFails(createTask(U.me, { assigneeUid: U.doyun, acceptance: "none" }));
    });

    it("삭제 예정 팀에서는 만들 수 없다", async () => {
      const keep = T;
      T = await seedTeam(env, { status: "pendingDelete" });
      await assertFails(createTask(U.me));
      T = keep;
    });
  });

  describe("⑥ 수정은 새 기록과 한 묶음", () => {
    beforeAll(fresh);

    it("상태 이동 + task.status 기록 허용, 기록 없이 거부", async () => {
      await assertSucceeds(changeTask(U.me, "kOpen", { status: "doing" }, "task.status"));
      await assertFails(changeTask(U.me, "kOpen", { status: "todo" }, "task.status", false));
      await assertFails(changeTask(U.me, "kOpen", { title: "제목" }, "task.create"));
    });

    it("열 안 순서만 바꾸는 것은 기록 없이 허용", async () => {
      await assertSucceeds(updateDoc(doc(dbAs(env, U.me), `teams/${T}/tasks/kOpen`), { order: 0.5, updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(doc(dbAs(env, U.me), `teams/${T}/tasks/kOpen`), { order: 0.25, updatedAt: ts(Date.now()) }));
    });

    it("lastLogId만 바꾸고 기록을 안 쓰면 거부 · 이미 있는 기록을 가리켜도 거부", async () => {
      await assertFails(updateDoc(doc(dbAs(env, U.me), `teams/${T}/tasks/kOpen`), { title: "x", updatedAt: serverTimestamp(), lastLogId: "nope" }));
      await assertFails(updateDoc(doc(dbAs(env, U.me), `teams/${T}/tasks/kOpen`), { title: "x", updatedAt: serverTimestamp(), lastLogId: "l0" }));
    });

    it("완료로 옮기면 completedAt = 서버 시각, 되돌리면 지움", async () => {
      await assertFails(changeTask(U.me, "kSelf", { status: "done" }, "task.status"));
      await assertFails(changeTask(U.me, "kSelf", { status: "done", completedAt: ts(Date.now()) }, "task.status"));
      await assertSucceeds(changeTask(U.me, "kSelf", { status: "done", completedAt: serverTimestamp() }, "task.status"));
      await assertFails(changeTask(U.me, "kSelf", { status: "doing" }, "task.status"));
      await assertSucceeds(changeTask(U.me, "kSelf", { status: "doing", completedAt: null }, "task.status"));
    });

    it("만든 사람 · 만든 시각 · 사건 잠금은 못 바꾼다, 실제 삭제도 불가", async () => {
      await assertFails(changeTask(U.me, "kOpen", { createdBy: U.me }));
      await assertFails(changeTask(U.me, "kOpen", { caseLock: "c9" }));
      await assertFails(changeTask(U.minji, "kLocked", { caseLock: null }));
      await assertFails(deleteDoc(doc(dbAs(env, U.minji), `teams/${T}/tasks/kOpen`)));
    });

    it("팀원이 아니면 수정 불가", async () => {
      await assertFails(changeTask(U.outsider, "kOpen", { title: "x" }));
    });
  });

  describe("C3 담당 배정 · 수락", () => {
    beforeAll(fresh);

    it("수락은 담당자 본인만, acceptedAt = 서버 시각", async () => {
      await assertFails(changeTask(U.minji, "kPending", { acceptance: "accepted", acceptedAt: serverTimestamp() }, "task.accept"));
      await assertFails(changeTask(U.doyun, "kPending", { acceptance: "accepted", acceptedAt: ts(Date.now()) }, "task.accept"));
      await assertSucceeds(changeTask(U.doyun, "kPending", { acceptance: "accepted", acceptedAt: serverTimestamp() }, "task.accept"));
    });

    it("수락 상태를 아무나 되돌리거나 바꾸지 못한다", async () => {
      await assertFails(changeTask(U.minji, "kAccepted", { acceptance: "pending", acceptedAt: null }));
    });

    it("거절: 담당자가 담당 없음으로", async () => {
      await fresh();
      await assertSucceeds(changeTask(U.doyun, "kPending", { assigneeUid: null, acceptance: "none", assignedBy: null, assignedAt: null, acceptedAt: null }, "task.decline"));
    });

    it("남에게 다시 배정하면 pending, 나에게면 self", async () => {
      await assertSucceeds(changeTask(U.minji, "kOpen", { assigneeUid: U.haeun, acceptance: "pending", assignedBy: U.minji, assignedAt: serverTimestamp(), acceptedAt: null }, "task.assign"));
      await assertFails(changeTask(U.minji, "kOpen", { assigneeUid: U.seojun, acceptance: "accepted", assignedBy: U.minji, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() }, "task.assign"));
      await assertSucceeds(changeTask(U.seojun, "kOpen", { assigneeUid: U.seojun, acceptance: "self", assignedBy: U.seojun, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() }, "task.assign"));
    });
  });

  describe("⑦ 남의 카드 마감은 늦추기만", () => {
    beforeAll(fresh);

    it("담당자가 아닌 사람이 수락된 카드 마감을 앞당기면 거부, 늦추면 허용", async () => {
      await assertFails(changeTask(U.minji, "kAccepted", { dueAt: ts(Date.now() - DAY) }, "task.due"));
      await assertSucceeds(changeTask(U.minji, "kAccepted", { dueAt: ts(Date.now() + 10 * DAY) }, "task.due"));
    });

    it("스스로 맡은(self) 카드도 남은 앞당기지 못한다", async () => {
      await assertFails(changeTask(U.minji, "kSelf", { dueAt: ts(Date.now() + DAY) }, "task.due"));
    });

    it("담당자 본인은 앞당길 수 있다", async () => {
      await assertSucceeds(changeTask(U.doyun, "kAccepted", { dueAt: ts(Date.now() + DAY) }, "task.due"));
    });

    it("수락 대기 · 담당 없는 카드는 누구나 정할 수 있다", async () => {
      await assertSucceeds(changeTask(U.me, "kPending", { dueAt: ts(Date.now() - DAY) }, "task.due"));
      await assertSucceeds(changeTask(U.me, "kOpen", { dueAt: ts(Date.now() + DAY) }, "task.due"));
    });
  });

  describe("사건 근거 카드 (caseLock)", () => {
    beforeAll(fresh);

    it("링크 없이 완료 거부, 링크를 붙이면 허용", async () => {
      await assertFails(changeTask(U.doyun, "kLocked", { status: "done", completedAt: serverTimestamp() }, "task.status"));
      const link = { id: "l1", url: "https://docs.google.com/x", title: "결과물", kind: "gdocs", addedBy: U.doyun, addedAt: ts(Date.now()) };
      await assertSucceeds(changeTask(U.doyun, "kLocked", { links: [link], status: "done", completedAt: serverTimestamp() }, "task.status"));
    });

    it("보관 · 담당 바꾸기 거부", async () => {
      await fresh();
      await assertFails(changeTask(U.minji, "kLocked", { archived: true }, "task.archive"));
      await assertFails(changeTask(U.minji, "kLocked", { assigneeUid: U.minji, acceptance: "self", assignedBy: U.minji, assignedAt: serverTimestamp(), acceptedAt: serverTimestamp() }, "task.assign"));
    });
  });

  describe("C9 보관은 만든 사람 또는 담당자만", () => {
    beforeAll(fresh);

    it("다른 팀원은 거부, 만든 사람 · 담당자는 허용", async () => {
      await assertFails(changeTask(U.haeun, "kAccepted", { archived: true }, "task.archive"));
      await assertSucceeds(changeTask(U.doyun, "kAccepted", { archived: true }, "task.archive"));
      await assertSucceeds(changeTask(U.minji, "kAccepted", { archived: false }, "task.restore"));
    });
  });

  describe("의견", () => {
    beforeAll(fresh);

    function addComment(by: string, opts: { bump?: boolean; author?: string; body?: string } = {}) {
      const db = dbAs(env, by);
      const logId = nextId("log");
      const b = writeBatch(db);
      b.set(doc(db, `teams/${T}/tasks/kOpen/comments/${nextId("c")}`), {
        authorUid: opts.author ?? by,
        body: opts.body ?? "좋아요",
        createdAt: serverTimestamp(),
        editedAt: null,
        deleted: false,
      });
      if (opts.bump !== false) {
        b.update(doc(db, `teams/${T}/tasks/kOpen`), { commentCount: 1, updatedAt: serverTimestamp(), lastLogId: logId });
        b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("comment.add", "task", "kOpen", by));
      }
      return b.commit();
    }

    it("카드 기록(comment.add)과 한 묶음이면 허용", async () => {
      await assertSucceeds(addComment(U.me));
    });

    it("기록 없이 · 남의 이름 · 빈 글 · 1001자는 거부", async () => {
      await assertFails(addComment(U.me, { bump: false }));
      await assertFails(addComment(U.me, { author: U.minji }));
      await assertFails(addComment(U.me, { body: "" }));
      await assertFails(addComment(U.me, { body: "가".repeat(1001) }));
      await assertFails(addComment(U.outsider));
    });

    it("내 의견만 수정, 삭제는 자리 표시 + 기록", async () => {
      const ref = (u: string) => doc(dbAs(env, u), `teams/${T}/tasks/kOpen/comments/c-minji`);
      await assertFails(updateDoc(ref(U.me), { body: "남의 글 고치기", editedAt: serverTimestamp() }));
      await assertSucceeds(updateDoc(ref(U.minji), { body: "고친 의견", editedAt: serverTimestamp() }));
      await assertFails(updateDoc(ref(U.minji), { body: "", deleted: true, editedAt: serverTimestamp() }));
      await assertFails(deleteDoc(ref(U.minji)));

      const db = dbAs(env, U.minji);
      const logId = nextId("log");
      const b = writeBatch(db);
      b.update(doc(db, `teams/${T}/tasks/kOpen/comments/c-minji`), { body: "", deleted: true, editedAt: serverTimestamp() });
      b.update(doc(db, `teams/${T}/tasks/kOpen`), { updatedAt: serverTimestamp(), lastLogId: logId });
      b.set(doc(db, `teams/${T}/logs/${logId}`), logDoc("comment.delete", "task", "kOpen", U.minji));
      await assertSucceeds(b.commit());
      await assertFails(updateDoc(ref(U.minji), { body: "되살리기", deleted: false, editedAt: serverTimestamp() }));
    });
  });
});
