// 팀 · 팀원 · 사용자 · 기록 · 사건 · 투표 규칙 (허용과 거부를 함께 확인)
import { assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import { afterAll, beforeAll, describe, it } from "vitest";
import { HOUR, U, dbAs, hasEmulator, logDoc, seedTeam, setupEnv, ts } from "./helpers";

describe.skipIf(!hasEmulator)("규칙: 팀 · 팀원 · 기록 · 사건 · 투표", () => {
  let env: RulesTestEnvironment;
  let T: string;
  beforeAll(async () => {
    env = await setupEnv();
    T = await seedTeam(env);
  });
  afterAll(async () => {
    await env?.cleanup();
  });

  const as = (u: string | null) => dbAs(env, u);
  const d = (u: string | null, p: string) => doc(as(u), `teams/${T}/${p}`);

  describe("① 팀원만 읽기", () => {
    it("팀원은 팀 · 하위 문서를 읽는다", async () => {
      await assertSucceeds(getDoc(doc(as(U.me), `teams/${T}`)));
      await assertSucceeds(getDoc(d(U.me, "tasks/kOpen")));
      await assertSucceeds(getDocs(collection(as(U.me), `teams/${T}/logs`)));
      await assertSucceeds(getDoc(d(U.doyun, "cases/c1")));
    });

    it("팀원이 아닌 사람 · 로그인 안 한 사람은 못 읽는다", async () => {
      await assertFails(getDoc(doc(as(U.outsider), `teams/${T}`)));
      await assertFails(getDoc(d(U.outsider, "tasks/kOpen")));
      await assertFails(getDocs(collection(as(U.outsider), `teams/${T}/tasks`)));
      await assertFails(getDoc(d(U.outsider, "cases/c1")));
      await assertFails(getDoc(doc(as(null), `teams/${T}`)));
    });

    it("내 팀 목록 쿼리(memberUids array-contains 나)는 허용, 조건 없는 목록은 거부", async () => {
      await assertSucceeds(getDocs(query(collection(as(U.me), "teams"), where("memberUids", "array-contains", U.me))));
      await assertFails(getDocs(collection(as(U.me), "teams")));
    });

    it("초대 · 요청 제한 문서는 아무도 못 읽고 못 쓴다", async () => {
      await assertFails(getDoc(doc(as(U.me), "invites/WEB37KQ2")));
      await assertFails(getDoc(doc(as(null), "invites/WEB37KQ2")));
      await assertFails(setDoc(doc(as(U.me), "rateLimits/x"), { n: 1 }));
    });

    it("users: 내 문서만 읽기, 쓰기는 서버만 (보안 리뷰 M9)", async () => {
      await assertSucceeds(getDoc(doc(as(U.me), `users/${U.me}`)));
      await assertFails(setDoc(doc(as(U.me), `users/${U.me}`), { displayName: "나" }));
      await assertFails(getDoc(doc(as(U.me), `users/${U.minji}`)));
      await assertFails(setDoc(doc(as(U.me), `users/${U.minji}`), { displayName: "x" }));
    });
  });

  describe("팀 문서: 브라우저는 공지 읽음 표시만 (보안 리뷰 C3)", () => {
    it("이번 주 목표도 브라우저가 못 바꾼다", async () => {
      await assertFails(updateDoc(doc(as(U.haeun), `teams/${T}`), { weeklyGoal: "화면 구현 마무리" }));
    });

    it("이름 · 팀원 · 팀장 · 발표일 · 상태는 브라우저가 못 바꾼다 (⑤)", async () => {
      const team = doc(as(U.minji), `teams/${T}`);
      await assertFails(updateDoc(team, { name: "바뀐 이름" }));
      await assertFails(updateDoc(team, { memberUids: arrayUnion(U.outsider) }));
      await assertFails(updateDoc(team, { leaderUid: U.seojun }));
      await assertFails(updateDoc(team, { dueAt: ts(Date.now()) }));
      await assertFails(updateDoc(team, { status: "pendingDelete" }));
      await assertFails(updateDoc(doc(as(U.outsider), `teams/${T}`), { weeklyGoal: "x" }));
      await assertFails(deleteDoc(team));
      await assertFails(setDoc(doc(as(U.minji), "teams/new-team"), { name: "x", memberUids: [U.minji] }));
    });

    it("새 공지 · 바꾸기 · 내리기는 브라우저가 못 한다 (서버 PUT · DELETE /notice)", async () => {
      const db = as(U.seojun);
      const b = writeBatch(db);
      b.update(doc(db, `teams/${T}`), {
        pinnedNotice: { text: "금요일까지 링크!", byUid: U.seojun, at: serverTimestamp(), readBy: [U.seojun] },
      });
      b.set(doc(db, `teams/${T}/logs/notice-1`), logDoc("notice.set", "team", T, U.seojun));
      await assertFails(b.commit());
      await assertFails(updateDoc(doc(db, `teams/${T}`), { pinnedNotice: null }));
      // 읽음 표시 테스트를 위해 공지를 서버처럼 미리 걸어 둔다
      await env.withSecurityRulesDisabled(async (ctx) => {
        await updateDoc(doc(ctx.firestore(), `teams/${T}`), {
          pinnedNotice: { text: "금요일까지 링크!", byUid: U.seojun, at: ts(Date.now()), readBy: [U.seojun] },
        });
      });
    });

    it("남의 이름으로 공지 · 클라이언트 시각 공지는 거부", async () => {
      const team = doc(as(U.seojun), `teams/${T}`);
      await assertFails(updateDoc(team, { pinnedNotice: { text: "x", byUid: U.minji, at: serverTimestamp(), readBy: [] } }));
      await assertFails(updateDoc(team, { pinnedNotice: { text: "x", byUid: U.seojun, at: ts(Date.now()), readBy: [] } }));
      await assertFails(updateDoc(team, { pinnedNotice: { text: "가".repeat(201), byUid: U.seojun, at: serverTimestamp(), readBy: [] } }));
    });

    it("읽음 표시는 나만 추가 가능", async () => {
      const s = await getDoc(doc(as(U.doyun), `teams/${T}`));
      const snap = s.data()?.pinnedNotice as { text: string; byUid: string; at: unknown; readBy: string[] };
      const team = doc(as(U.doyun), `teams/${T}`);
      await assertSucceeds(updateDoc(team, { pinnedNotice: { ...snap, readBy: [...snap.readBy, U.doyun] } }));
      await assertSucceeds(updateDoc(doc(as(U.haeun), `teams/${T}`), { "pinnedNotice.readBy": arrayUnion(U.haeun) }));
      await assertFails(updateDoc(doc(as(U.me), `teams/${T}`), { pinnedNotice: { ...snap, readBy: [...snap.readBy, U.doyun, U.haeun, U.minji] } }));
      await assertFails(updateDoc(doc(as(U.me), `teams/${T}`), { pinnedNotice: { ...snap, text: "바꾼 공지", readBy: [...snap.readBy, U.me] } }));
      await assertFails(updateDoc(doc(as(U.outsider), `teams/${T}`), { "pinnedNotice.readBy": arrayUnion(U.outsider) }));
    });

    it("삭제 예정 팀은 브라우저 쓰기 거부", async () => {
      const P = await seedTeam(env, { status: "pendingDelete" });
      await assertFails(updateDoc(doc(as(U.me), `teams/${P}`), { weeklyGoal: "x" }));
      await assertSucceeds(getDoc(doc(as(U.me), `teams/${P}`)));
    });
  });

  describe("팀원 문서", () => {
    it("내 lastSeenAt만 수정", async () => {
      await assertSucceeds(updateDoc(d(U.me, `members/${U.me}`), { lastSeenAt: serverTimestamp() }));
      await assertFails(updateDoc(d(U.me, `members/${U.minji}`), { lastSeenAt: serverTimestamp() }));
      await assertFails(updateDoc(d(U.me, `members/${U.me}`), { nickname: "새이름" }));
      await assertFails(updateDoc(d(U.me, `members/${U.me}`), { role: "leader" }));
      await assertFails(updateDoc(d(U.me, `members/${U.me}`), { lastSeenAt: ts(Date.now() + HOUR) }));
      await assertFails(setDoc(d(U.outsider, `members/${U.outsider}`), { uid: U.outsider, status: "active" }));
      await assertFails(deleteDoc(d(U.minji, `members/${U.doyun}`)));
    });
  });

  describe("알림함 (2차 검수)", () => {
    beforeAll(async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        const db = ctx.firestore();
        const item = { type: "task.due_change", actorUid: U.minji, targetType: "task", targetId: "kAccepted", targetLabel: "할 일", data: {}, createdAt: ts(Date.now()), read: false };
        await setDoc(doc(db as never, `teams/${T}/members/${U.doyun}/inbox/i1`), item);
      });
    });
    it("본인만 읽고, 읽음(read: true)만 바꾼다. 만들기 · 지우기 · 다른 필드 · 읽음 취소는 거부", async () => {
      await assertSucceeds(getDoc(d(U.doyun, `members/${U.doyun}/inbox/i1`)));
      await assertSucceeds(getDocs(collection(as(U.doyun), `teams/${T}/members/${U.doyun}/inbox`)));
      await assertFails(getDoc(d(U.minji, `members/${U.doyun}/inbox/i1`)));
      await assertFails(getDocs(collection(as(U.minji), `teams/${T}/members/${U.doyun}/inbox`)));
      await assertFails(getDoc(d(U.outsider, `members/${U.doyun}/inbox/i1`)));
      await assertFails(updateDoc(d(U.minji, `members/${U.doyun}/inbox/i1`), { read: true }));
      await assertFails(updateDoc(d(U.doyun, `members/${U.doyun}/inbox/i1`), { read: true, targetLabel: "바꿈" }));
      await assertSucceeds(updateDoc(d(U.doyun, `members/${U.doyun}/inbox/i1`), { read: true }));
      await assertFails(updateDoc(d(U.doyun, `members/${U.doyun}/inbox/i1`), { read: false }));
      await assertFails(setDoc(d(U.doyun, `members/${U.doyun}/inbox/fake`), { type: "case.proposed", read: false }));
      await assertFails(setDoc(d(U.minji, `members/${U.doyun}/inbox/fake`), { type: "case.proposed", read: false }));
      await assertFails(deleteDoc(d(U.doyun, `members/${U.doyun}/inbox/i1`)));
    });
  });

  describe("② 활동 기록은 서버만", () => {
    it("대상 문서 변경 없이 기록만 쓰기 거부", async () => {
      await assertFails(setDoc(d(U.me, "logs/lone"), logDoc("task.status", "task", "kOpen", U.me)));
      await assertFails(setDoc(d(U.me, "logs/lone2"), logDoc("notice.set", "team", T, U.me)));
    });

    it("수정 · 삭제는 누구도 불가", async () => {
      await assertFails(updateDoc(d(U.minji, "logs/l0"), { targetLabel: "고친 기록" }));
      await assertFails(deleteDoc(d(U.minji, "logs/l0")));
    });

    it("남의 이름 · 클라이언트 시각 · 서버 전용 종류 · 올바른 묶음까지 전부 거부", async () => {
      const make = (logId: string, log: Record<string, unknown>) => {
        const db = as(U.me);
        const b = writeBatch(db);
        b.update(doc(db, `teams/${T}/tasks/kOpen`), { title: "제목 변경", updatedAt: serverTimestamp(), lastLogId: logId });
        b.set(doc(db, `teams/${T}/logs/${logId}`), log);
        return b.commit();
      };
      await assertFails(make("f1", logDoc("task.edit", "task", "kOpen", U.minji)));
      await assertFails(make("f2", logDoc("task.edit", "task", "kOpen", U.me, { createdAt: ts(Date.now()) })));
      await assertFails(make("f3", logDoc("case.propose", "task", "kOpen", U.me)));
      await assertFails(make("f4", logDoc("member.removed", "task", "kOpen", U.me)));
      await assertFails(make("f5", logDoc("task.edit", "meeting", "kOpen", U.me)));
      await assertFails(make("f6", logDoc("task.edit", "task", "kOpen", U.me, { extra: 1 })));
      await assertFails(make("ok1", logDoc("task.edit", "task", "kOpen", U.me)));
    });
  });

  describe("⑤ 사건은 서버만", () => {
    it("팀원도 사건을 만들거나 바꾸지 못한다", async () => {
      await assertFails(updateDoc(d(U.minji, "cases/c1"), { status: "voting" }));
      await assertFails(updateDoc(d(U.doyun, "cases/c1"), { defense: { body: "소명", updatedAt: serverTimestamp() } }));
      await assertFails(setDoc(d(U.minji, "cases/c2"), { targetUid: U.doyun, status: "proposed" }));
      await assertFails(deleteDoc(d(U.minji, "cases/c1")));
    });
  });

  describe("③ ④ 투표 · 용지 · 집계는 서버만", () => {
    it("투표 문서 · 득표수 · 용지 직접 쓰기 거부", async () => {
      await assertSucceeds(getDoc(d(U.me, "votes/vNamed")));
      await assertFails(updateDoc(d(U.me, "votes/vNamed"), { tally: { a: 99, b: 0 } }));
      await assertFails(updateDoc(d(U.me, "votes/vNamed"), { votedUids: arrayUnion(U.me) }));
      await assertFails(setDoc(d(U.me, "votes/vNew"), { type: "agenda", title: "x" }));
      await assertFails(setDoc(d(U.me, `votes/vNamed/ballots/${U.me}`), { uid: U.me, optionIds: ["a"], updatedAt: serverTimestamp() }));
      await assertFails(updateDoc(d(U.minji, `votes/vNamed/ballots/${U.minji}`), { optionIds: ["b"] }));
    });

    it("익명 투표: 내 용지만 읽고 남의 용지는 못 읽는다", async () => {
      await assertSucceeds(getDoc(d(U.minji, `votes/vAnon/ballots/${U.minji}`)));
      await assertFails(getDoc(d(U.minji, `votes/vAnon/ballots/${U.seojun}`)));
      await assertFails(getDocs(collection(as(U.minji), `teams/${T}/votes/vAnon/ballots`)));
    });

    it("기명 · 항상 공개: 남의 용지 읽기 허용 (목록도)", async () => {
      await assertSucceeds(getDoc(d(U.me, `votes/vNamed/ballots/${U.minji}`)));
      await assertSucceeds(getDocs(collection(as(U.me), `teams/${T}/votes/vNamed/ballots`)));
      await assertFails(getDoc(d(U.outsider, `votes/vNamed/ballots/${U.minji}`)));
    });

    it("마감 뒤 공개: 열려 있는 동안 남의 용지 거부", async () => {
      await assertFails(getDoc(d(U.me, `votes/vAfterClose/ballots/${U.minji}`)));
      await assertSucceeds(getDoc(d(U.minji, `votes/vAfterClose/ballots/${U.minji}`)));
    });

    it("투표한 뒤 공개: 내가 투표했으면 허용, 안 했으면 거부", async () => {
      await assertSucceeds(getDoc(d(U.seojun, `votes/vAfterVote/ballots/${U.minji}`)));
      await assertFails(getDoc(d(U.haeun, `votes/vAfterVote/ballots/${U.minji}`)));
    });

    it("비공개 집계 private/tally는 팀원도 못 읽는다", async () => {
      await assertFails(getDoc(d(U.minji, "votes/vAnon/private/tally")));
      await assertFails(setDoc(d(U.minji, "votes/vAnon/private/tally"), { a: 0 }));
    });

    it("투표한 뒤 공개: 득표수 사본(shared/tally)은 투표한 사람만 읽는다 (보안 리뷰 M1)", async () => {
      await env.withSecurityRulesDisabled(async (ctx) => {
        await setDoc(doc(ctx.firestore(), `teams/${T}/votes/vAfterVote/shared/tally`), { a: 1, b: 0 });
      });
      await assertSucceeds(getDoc(d(U.seojun, "votes/vAfterVote/shared/tally")));
      await assertFails(getDoc(d(U.haeun, "votes/vAfterVote/shared/tally")));
      await assertFails(setDoc(d(U.seojun, "votes/vAfterVote/shared/tally"), { a: 9 }));
    });
  });
});
