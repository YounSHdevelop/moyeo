// 보안 규칙 테스트 공통 (에뮬레이터 필요: FIRESTORE_EMULATOR_HOST)
// 실행: npx firebase-tools@15 emulators:exec --config firebase.rules-test.json --project demo-moyeo-rules --only firestore "npx vitest run tests/rules"
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeTestEnvironment, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import {
  Timestamp,
  doc,
  serverTimestamp,
  setDoc,
  type DocumentData,
  type Firestore,
} from "firebase/firestore";

export const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);

export const U = {
  minji: "u-minji",
  seojun: "u-seojun",
  haeun: "u-haeun",
  me: "u-me",
  doyun: "u-doyun",
  outsider: "u-outsider",
} as const;

export const MEMBERS = [U.minji, U.seojun, U.haeun, U.me, U.doyun];
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

export async function setupEnv(): Promise<RulesTestEnvironment> {
  return initializeTestEnvironment({
    projectId: process.env.GCLOUD_PROJECT ?? "demo-moyeo-rules",
    firestore: { rules: readFileSync(resolve(process.cwd(), "firestore.rules"), "utf8") },
  });
}

/** 테스트 계정의 Firestore (rules-unit-testing은 compat 인스턴스를 주지만 모듈식 함수로 그대로 쓸 수 있다) */
export function dbAs(env: RulesTestEnvironment, uid: string | null): Firestore {
  const ctx = uid === null ? env.unauthenticatedContext() : env.authenticatedContext(uid);
  return ctx.firestore() as unknown as Firestore;
}

let seq = 0;
export function uniqueTeamId(): string {
  seq += 1;
  return `t-${Date.now().toString(36)}-${seq}-${Math.random().toString(36).slice(2, 7)}`;
}

const ts = (ms: number) => Timestamp.fromMillis(ms);

export function taskSeed(over: DocumentData = {}): DocumentData {
  const now = Date.now();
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
    createdBy: U.minji,
    createdAt: ts(now - 3 * DAY),
    updatedAt: ts(now - 3 * DAY),
    completedAt: null,
    lastLogId: "l0",
    ...over,
  };
}

export function meetingSeed(heldAtMs: number, over: DocumentData = {}): DocumentData {
  return {
    title: "회의",
    heldAt: ts(heldAtMs),
    endAt: null,
    place: "",
    attendance: {},
    attendanceLockAt: ts(heldAtMs + DAY),
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId: null,
    createdBy: U.minji,
    createdAt: ts(heldAtMs - DAY),
    updatedAt: ts(heldAtMs - DAY),
    lastLogId: "l0",
    ...over,
  };
}

export const DAYS = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

export function scheduleSeed(over: DocumentData = {}): DocumentData {
  return {
    title: "12월 첫째 주 회의 잡기",
    days: DAYS,
    startHour: 9,
    endHour: 21,
    closesAt: ts(Date.now() + 3 * DAY),
    status: "open",
    confirmed: null,
    placeVoteId: null,
    createdBy: U.minji,
    createdAt: ts(Date.now() - DAY),
    lastLogId: "l0",
    ...over,
  };
}

function voteSeed(over: DocumentData): DocumentData {
  return {
    type: "agenda",
    title: "투표",
    description: "",
    options: [
      { id: "a", label: "A", note: "", url: null, addedBy: U.minji },
      { id: "b", label: "B", note: "", url: null, addedBy: U.minji },
    ],
    multiple: false,
    anonymous: false,
    allowAddOption: false,
    resultVisibility: "always",
    quorum: 3,
    eligibleUids: MEMBERS,
    votedUids: [U.minji, U.seojun],
    tally: { a: 1, b: 1 },
    closesAt: ts(Date.now() + DAY),
    status: "open",
    result: null,
    round: 1,
    parentVoteId: null,
    runoffVoteId: null,
    caseId: null,
    createdBy: U.minji,
    createdAt: ts(Date.now() - HOUR),
    ...over,
  };
}

export interface SeedOptions {
  status?: "active" | "pendingDelete";
}

/**
 * 규칙을 끈 채로 한 팀의 데이터를 넣는다. 팀 ID는 테스트마다 새로 만들어 파일끼리 섞이지 않는다.
 * 할 일: kOpen(담당 없음) · kAccepted(도윤 수락, 마감 3일 뒤) · kPending(도윤 수락 대기) · kLocked(사건 근거) · kSelf(나)
 * 회의: mNow(1시간 전 시작) · mLocked(2일 전) · mFuture(2일 뒤)
 * 투표: vNamed(기명 · always) · vAnon(익명) · vAfterClose · vAfterVote — 용지는 민지 · 서준
 */
export async function seedTeam(env: RulesTestEnvironment, opts: SeedOptions = {}): Promise<string> {
  const teamId = uniqueTeamId();
  const now = Date.now();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore() as unknown as Firestore;
    const t = (p: string) => doc(db, `teams/${teamId}/${p}`);
    await setDoc(doc(db, `teams/${teamId}`), {
      name: "웹프 3조",
      course: "고급웹프로그래밍",
      dueAt: ts(now + 14 * DAY),
      weeklyGoal: "",
      leaderUid: U.minji,
      memberUids: MEMBERS,
      removedUids: [],
      inviteCode: "WEB37KQ2",
      inviteExpiresAt: ts(now + 7 * DAY),
      pinnedNotice: { text: "링크 올려 주세요", byUid: U.minji, at: ts(now - DAY), readBy: [U.minji] },
      status: opts.status ?? "active",
      deleteAfter: null,
      deleteRequestedBy: null,
      createdBy: U.minji,
      createdAt: ts(now - 20 * DAY),
    });
    for (const [i, u] of MEMBERS.entries()) {
      await setDoc(t(`members/${u}`), {
        uid: u, nickname: u.slice(2), roleLabel: "", role: u === U.minji ? "leader" : "member",
        status: "active", colorIndex: i, joinedAt: ts(now - 20 * DAY), leftAt: null, lastSeenAt: ts(now - DAY),
      });
    }
    await setDoc(t("logs/l0"), {
      type: "task.create", actorUid: U.minji, targetType: "task", targetId: "kOpen",
      targetLabel: "할 일", data: {}, createdAt: ts(now - 3 * DAY),
    });
    await setDoc(t("tasks/kOpen"), taskSeed());
    const accepted = {
      assigneeUid: U.doyun, acceptance: "accepted", assignedBy: U.minji,
      assignedAt: ts(now - 3 * DAY), acceptedAt: ts(now - 3 * DAY), dueAt: ts(now + 3 * DAY), status: "doing",
    };
    await setDoc(t("tasks/kAccepted"), taskSeed(accepted));
    await setDoc(t("tasks/kPending"), taskSeed({
      assigneeUid: U.doyun, acceptance: "pending", assignedBy: U.minji, assignedAt: ts(now - DAY), dueAt: ts(now + DAY),
    }));
    await setDoc(t("tasks/kLocked"), taskSeed({ ...accepted, dueAt: ts(now - 3 * DAY), caseLock: "c1" }));
    await setDoc(t("tasks/kSelf"), taskSeed({
      assigneeUid: U.me, acceptance: "self", assignedBy: U.me, assignedAt: ts(now - DAY), acceptedAt: ts(now - DAY),
      createdBy: U.me,
    }));
    await setDoc(t("tasks/kOpen/comments/c-minji"), {
      authorUid: U.minji, body: "의견", createdAt: ts(now - DAY), editedAt: null, deleted: false,
    });

    await setDoc(t("meetings/mNow"), meetingSeed(now - HOUR));
    await setDoc(t("meetings/mLocked"), meetingSeed(now - 2 * DAY, { attendance: { [U.doyun]: "absent" } }));
    await setDoc(t("meetings/mFuture"), meetingSeed(now + 2 * DAY));

    await setDoc(t("schedules/sOpen"), scheduleSeed());
    await setDoc(t("schedules/sDone"), scheduleSeed({
      status: "confirmed",
      confirmed: { date: DAYS[3], startHour: 15, endHour: 17, meetingId: "mNow", byUid: U.minji, at: ts(now - HOUR) },
    }));
    await setDoc(t("schedules/sOpen/responses/" + U.seojun), {
      uid: U.seojun, slots: ["2026-12-03T15"], none: false, updatedAt: ts(now - HOUR),
    });

    const votes: Record<string, DocumentData> = {
      vNamed: voteSeed({}),
      vAnon: voteSeed({ anonymous: true }),
      vAfterClose: voteSeed({ resultVisibility: "afterClose", tally: {} }),
      vAfterVote: voteSeed({ resultVisibility: "afterVote" }),
    };
    for (const [id, v] of Object.entries(votes)) {
      await setDoc(t(`votes/${id}`), v);
      for (const u of [U.minji, U.seojun]) {
        await setDoc(t(`votes/${id}/ballots/${u}`), { uid: u, optionIds: ["a"], updatedAt: ts(now - HOUR) });
      }
    }
    await setDoc(t("votes/vAnon/private/tally"), { a: 2 });

    await setDoc(t("cases/c1"), {
      targetUid: U.doyun, targetNickname: "도윤", proposerUid: U.minji, seconderUid: U.seojun,
      reason: "맡은 자료 조사가 기한을 넘겼어요. 연락도 없어요.", evidence: [], status: "defense",
      proposedAt: ts(now - DAY), secondDueAt: ts(now + DAY), defenseStartedAt: ts(now - HOUR),
      defenseDueAt: ts(now + 3 * DAY), reviewDueAt: ts(now + 10 * DAY), defense: null, voteId: null,
      closedAt: null, cooldownUntil: null,
    });
    await setDoc(doc(db, "invites/WEB37KQ2"), { code: "WEB37KQ2", teamId, teamName: "웹프 3조", course: "", expiresAt: ts(now + DAY), active: true });
  });
  return teamId;
}

/** 브라우저가 쓰는 기록 문서 */
export function logDoc(type: string, targetType: string, targetId: string, actorUid: string, over: DocumentData = {}): DocumentData {
  return {
    type,
    actorUid,
    targetType,
    targetId,
    targetLabel: "라벨",
    data: {},
    createdAt: serverTimestamp(),
    ...over,
  };
}

export { DAY, HOUR, ts };
