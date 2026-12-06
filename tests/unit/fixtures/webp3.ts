// 기획서 4.4절 "공통 예시 데이터" — 웹프 3조, 오늘 = 2026-11-26 (목) 14:30 KST
import { HOUR, dueAtFromDateKey, kstMs } from "../../../src/domain/date";
import type { Case, Meeting, Member, Task, Team, Vote, VoteOption } from "../../../src/domain/types";

export const NOW = kstMs(2026, 11, 26, 14, 30);

export const U = {
  minji: "u-minji",
  seojun: "u-seojun",
  haeun: "u-haeun",
  me: "u-me",
  doyun: "u-doyun",
} as const;

function due(dateKey: string): number {
  const v = dueAtFromDateKey(dateKey);
  if (v === null) throw new Error(`bad date ${dateKey}`);
  return v;
}

export const team: Team = {
  id: "t1",
  name: "웹프 3조",
  course: "고급웹프로그래밍 · 텀프로젝트",
  dueAt: due("2026-12-10"),
  weeklyGoal: "화면 구현 마무리 · 중간 점검 자료 제출",
  leaderUid: U.minji,
  memberUids: [U.minji, U.seojun, U.haeun, U.me, U.doyun],
  removedUids: [],
  inviteCode: "WEB37KQ2",
  inviteExpiresAt: kstMs(2026, 12, 1, 23, 59),
  pinnedNotice: null,
  status: "active",
  deleteAfter: null,
  deleteRequestedBy: null,
  createdBy: U.minji,
  createdAt: kstMs(2026, 11, 3, 10, 0),
};

function member(uid: string, nickname: string, roleLabel: string, colorIndex: number, joinedAt: number): Member {
  return {
    uid,
    nickname,
    roleLabel,
    role: uid === U.minji ? "leader" : "member",
    status: "active",
    colorIndex,
    joinedAt,
    leftAt: null,
    lastSeenAt: NOW,
  };
}

export const members: Member[] = [
  member(U.minji, "민지", "기획", 0, kstMs(2026, 11, 3, 10, 0)),
  member(U.seojun, "서준", "백엔드", 1, kstMs(2026, 11, 3, 12, 0)),
  member(U.haeun, "하은", "디자인", 2, kstMs(2026, 11, 4, 9, 0)),
  member(U.me, "윤서", "프론트", 3, kstMs(2026, 11, 4, 20, 0)),
  member(U.doyun, "도윤", "조사", 4, kstMs(2026, 11, 5, 11, 0)),
];

interface TaskSeed {
  id: string;
  title: string;
  status: Task["status"];
  assigneeUid: string;
  acceptance: Task["acceptance"];
  dueAt?: number | null;
  createdAt: number;
  assignedBy?: string;
  assignedAt?: number;
  acceptedAt?: number | null;
  completedAt?: number | null;
  links?: number;
  comments?: number;
  sourceMeetingId?: string | null;
}

function task(s: TaskSeed): Task {
  const assignedAt = s.assignedAt ?? s.createdAt;
  return {
    id: s.id,
    title: s.title,
    description: "",
    status: s.status,
    order: 1,
    assigneeUid: s.assigneeUid,
    acceptance: s.acceptance,
    assignedBy: s.assignedBy ?? s.assigneeUid,
    assignedAt,
    acceptedAt: s.acceptedAt !== undefined ? s.acceptedAt : s.acceptance === "pending" ? null : assignedAt,
    dueAt: s.dueAt ?? null,
    links: Array.from({ length: s.links ?? 0 }, (_, i) => ({
      id: `${s.id}-l${i}`,
      url: `https://docs.google.com/${s.id}/${i}`,
      title: `링크 ${i + 1}`,
      kind: "gdocs" as const,
      addedBy: s.assigneeUid,
      addedAt: s.createdAt,
    })),
    commentCount: s.comments ?? 0,
    archived: false,
    caseLock: null,
    sourceMeetingId: s.sourceMeetingId ?? null,
    createdBy: s.assignedBy ?? s.assigneeUid,
    createdAt: s.createdAt,
    updatedAt: s.completedAt ?? s.createdAt,
    completedAt: s.completedAt ?? null,
    lastLogId: `log-${s.id}`,
  };
}

/** 할 일 13개 (진행률 6/13 = 46%) */
export const tasks: Task[] = [
  // 할 일 (3)
  task({
    id: "k1", title: "발표 대본 초안", status: "todo", assigneeUid: U.doyun, acceptance: "pending",
    dueAt: due("2026-11-25"), createdAt: kstMs(2026, 11, 20, 17, 30), assignedBy: U.minji,
    sourceMeetingId: "m4",
  }),
  task({ id: "k2", title: "발표 자료 3~5쪽", status: "todo", assigneeUid: U.me, acceptance: "self", dueAt: due("2026-12-05"), createdAt: kstMs(2026, 11, 21, 10, 0) }),
  task({
    id: "k3", title: "DB 구조 문서화", status: "todo", assigneeUid: U.minji, acceptance: "self",
    dueAt: due("2026-12-02"), createdAt: kstMs(2026, 11, 20, 17, 30), sourceMeetingId: "m4",
  }),
  // 진행 중 (4)
  task({ id: "k4", title: "로그인 화면 구현", status: "doing", assigneeUid: U.me, acceptance: "self", dueAt: due("2026-11-27"), createdAt: kstMs(2026, 11, 18, 10, 0) }),
  task({ id: "k5", title: "Firestore 구조 설계", status: "doing", assigneeUid: U.seojun, acceptance: "self", dueAt: due("2026-11-29"), createdAt: kstMs(2026, 11, 18, 11, 0), links: 2 }),
  task({
    id: "k6", title: "자료 조사 정리", status: "doing", assigneeUid: U.doyun, acceptance: "accepted",
    dueAt: due("2026-11-23"), createdAt: kstMs(2026, 11, 17, 16, 30), assignedBy: U.minji,
    assignedAt: kstMs(2026, 11, 17, 16, 30), acceptedAt: kstMs(2026, 11, 17, 18, 0),
  }),
  task({
    id: "k7", title: "발표 자료 디자인", status: "doing", assigneeUid: U.haeun, acceptance: "accepted",
    dueAt: due("2026-12-05"), createdAt: kstMs(2026, 11, 20, 17, 30), assignedBy: U.minji,
    acceptedAt: kstMs(2026, 11, 20, 19, 0), links: 2, comments: 3, sourceMeetingId: "m4",
  }),
  // 완료 (6)
  task({ id: "k8", title: "와이어프레임", status: "done", assigneeUid: U.haeun, acceptance: "self", createdAt: kstMs(2026, 11, 14, 10, 0), completedAt: kstMs(2026, 11, 25, 22, 15) }),
  task({ id: "k9", title: "주제 선정 보고서", status: "done", assigneeUid: U.minji, acceptance: "self", createdAt: kstMs(2026, 11, 5, 10, 0), completedAt: kstMs(2026, 11, 9, 20, 0) }),
  task({ id: "k10", title: "Firebase 프로젝트 생성", status: "done", assigneeUid: U.seojun, acceptance: "self", createdAt: kstMs(2026, 11, 9, 10, 0), completedAt: kstMs(2026, 11, 12, 15, 0) }),
  task({ id: "k11", title: "요구사항 정리", status: "done", assigneeUid: U.me, acceptance: "self", createdAt: kstMs(2026, 11, 9, 11, 0), completedAt: kstMs(2026, 11, 14, 18, 0) }),
  task({ id: "k12", title: "팀 규칙 정하기", status: "done", assigneeUid: U.minji, acceptance: "self", createdAt: kstMs(2026, 11, 3, 11, 0), completedAt: kstMs(2026, 11, 6, 21, 0) }),
  task({ id: "k13", title: "GitHub 저장소 만들기", status: "done", assigneeUid: U.seojun, acceptance: "self", createdAt: kstMs(2026, 11, 9, 12, 0), completedAt: kstMs(2026, 11, 11, 13, 0) }),
];

function meeting(id: string, title: string, heldAt: number, absent: string[]): Meeting {
  const attendance: Meeting["attendance"] = {};
  for (const u of Object.values(U)) attendance[u] = absent.includes(u) ? "absent" : "present";
  return {
    id,
    title,
    heldAt,
    endAt: heldAt + HOUR,
    place: "중앙도서관 스터디룸 3",
    attendance,
    attendanceLockAt: heldAt + 24 * HOUR,
    notes: "",
    notesVersion: 0,
    decisions: [],
    scheduleId: null,
    lastLogId: `log-${id}`,
    createdBy: U.minji,
    createdAt: heldAt - 24 * HOUR,
    updatedAt: heldAt,
  };
}

/** 회의 4건: 1차 5/5, 2차 3/5(하은 · 도윤 불참), 3차 · 4차 4/5(도윤 불참) */
export const meetings: Meeting[] = [
  meeting("m1", "1차 회의", kstMs(2026, 11, 10, 16, 0), []),
  meeting("m2", "2차 회의", kstMs(2026, 11, 13, 16, 0), [U.haeun, U.doyun]),
  meeting("m3", "3차 회의", kstMs(2026, 11, 17, 16, 0), [U.doyun]),
  meeting("m4", "4차 회의 · 중간 점검", kstMs(2026, 11, 20, 16, 0), [U.doyun]),
];

function opts(...labels: [string, string][]): VoteOption[] {
  return labels.map(([id, label]) => ({ id, label, note: "", url: null, addedBy: U.minji }));
}

interface VoteSeed {
  id: string;
  title: string;
  type?: Vote["type"];
  options: VoteOption[];
  voted: string[];
  tally: Record<string, number>;
  closesAt: number;
  status?: Vote["status"];
  round?: 1 | 2;
  parentVoteId?: string | null;
  runoffVoteId?: string | null;
  result?: Vote["result"];
}

function vote(s: VoteSeed): Vote {
  const eligibleUids = Object.values(U) as string[];
  return {
    id: s.id,
    type: s.type ?? "agenda",
    title: s.title,
    description: "",
    options: s.options,
    multiple: false,
    anonymous: false,
    allowAddOption: false,
    resultVisibility: "always",
    quorum: 3,
    eligibleUids,
    votedUids: s.voted,
    tally: s.tally,
    closesAt: s.closesAt,
    status: s.status ?? "closed",
    result: s.result ?? null,
    round: s.round ?? 1,
    parentVoteId: s.parentVoteId ?? null,
    runoffVoteId: s.runoffVoteId ?? null,
    caseId: null,
    createdBy: U.minji,
    createdAt: s.closesAt - 24 * HOUR,
  };
}

const all5 = [U.minji, U.seojun, U.haeun, U.me, U.doyun];
const noDoyun = [U.minji, U.seojun, U.haeun, U.me];

/** 투표 7건: 마감 5(그중 4번은 결선 1건 포함) + 결선 1 + 진행 중 장소 투표 1 */
export const votes: Vote[] = [
  vote({ id: "v1", title: "프로젝트 주제 정하기", options: opts(["a", "팀플 관리 서비스"], ["b", "중고 거래"]), voted: all5, tally: { a: 4, b: 1 }, closesAt: kstMs(2026, 11, 5, 18, 0) }),
  vote({ id: "v2", title: "회의 요일 정하기", options: opts(["a", "화 · 금"], ["b", "월 · 목"]), voted: noDoyun, tally: { a: 3, b: 1 }, closesAt: kstMs(2026, 11, 7, 18, 0) }),
  vote({ id: "v3", title: "첫 회의 장소", type: "place", options: opts(["a", "중앙도서관 스터디룸 3"], ["b", "정문 앞 스터디카페"]), voted: noDoyun, tally: { a: 3, b: 1 }, closesAt: kstMs(2026, 11, 9, 12, 0) }),
  vote({
    id: "v4", title: "발표자는 누가 할까?", options: opts(["haeun", "하은"], ["me", "윤서"], ["minji", "민지"]),
    voted: noDoyun, tally: { haeun: 2, me: 2, minji: 0 }, closesAt: kstMs(2026, 11, 18, 18, 0), runoffVoteId: "v4r",
    result: { outcome: "tie_runoff", winnerOptionIds: ["haeun", "me"], finalizedAt: kstMs(2026, 11, 18, 18, 5) },
  }),
  vote({
    id: "v4r", title: "발표자는 누가 할까?", options: opts(["haeun", "하은"], ["me", "윤서"]), voted: noDoyun,
    tally: { haeun: 3, me: 1 }, closesAt: kstMs(2026, 11, 19, 18, 5), round: 2, parentVoteId: "v4",
    result: { outcome: "decided", winnerOptionIds: ["haeun"], finalizedAt: kstMs(2026, 11, 19, 18, 10) },
  }),
  vote({ id: "v5", title: "발표 자료 색 정하기", options: opts(["a", "파랑 계열"], ["b", "초록 계열"]), voted: [U.minji, U.haeun, U.me], tally: { a: 3, b: 0 }, closesAt: kstMs(2026, 11, 21, 18, 0) }),
  vote({
    id: "v6", title: "이번 주 회의 어디서 할까?", type: "place",
    options: opts(["lib", "중앙도서관 스터디룸 3"], ["cafe", "정문 앞 스터디카페"], ["online", "온라인 (디스코드)"]),
    voted: noDoyun, tally: { lib: 3, cafe: 1, online: 0 }, closesAt: kstMs(2026, 11, 26, 18, 0), status: "open",
  }),
];

/** 사건 c1: 민지 발의 11/25 10:12 → 서준 재청 11/25 13:40 → 소명 기간 (~11/28 23:59) */
export const PROPOSED_AT = kstMs(2026, 11, 25, 10, 12);
export const SECONDED_AT = kstMs(2026, 11, 25, 13, 40);

export function proposedCase(evidence: Case["evidence"] = []): Case {
  return {
    id: "c1",
    targetUid: U.doyun,
    targetNickname: "도윤",
    proposerUid: U.minji,
    seconderUid: null,
    reason: "맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.",
    evidence,
    status: "proposed",
    proposedAt: PROPOSED_AT,
    secondDueAt: PROPOSED_AT + 48 * HOUR,
    defenseStartedAt: null,
    defenseDueAt: null,
    reviewDueAt: null,
    defense: null,
    voteId: null,
    closedAt: null,
    cooldownUntil: null,
  };
}
