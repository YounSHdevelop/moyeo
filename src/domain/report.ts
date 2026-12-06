// src/domain/report.ts
// 기여도 집계 (기획서 3.2 F2, 4.4 화면 7) · 대시보드 진행률(B1) · 팀원 현황(B5).
// 점수 · 순위를 만들지 않는다. 기록을 그대로 센다. 순수 함수만 둔다.
import { attendanceSummary, displayAttendance } from "./meeting";
import { isOverdue } from "./date";
import type { Meeting, Member, MemberStatus, Ms, Task, Uid, Vote } from "./types";

type TaskLike = Pick<
  Task,
  "id" | "title" | "status" | "assigneeUid" | "acceptance" | "dueAt" | "archived" | "completedAt"
> &
  Partial<Pick<Task, "completedBy">>;
type MeetingLike = Pick<Meeting, "id" | "heldAt" | "attendance"> & Partial<Pick<Meeting, "attendanceMarks" | "absenceConfirms">>;
type VoteLike = Pick<Vote, "id" | "status" | "round" | "eligibleUids" | "votedUids">;
type MemberLike = Pick<
  Member,
  "uid" | "nickname" | "roleLabel" | "role" | "status" | "colorIndex" | "joinedAt" | "leftAt"
>;

/* ── 진행률 (B1) ───────────────────────────────────────── */

export interface Progress {
  done: number;
  total: number;
  /** 0~100 반올림. 할 일이 0개면 null ("아직 할 일이 없어요") */
  percent: number | null;
}

/** 보관하지 않은 할 일 기준 완료 / 전체. 예: 6/13 → 46% */
export function teamProgress(tasks: readonly Pick<Task, "status" | "archived">[]): Progress {
  const live = tasks.filter((t) => !t.archived);
  const done = live.filter((t) => t.status === "done").length;
  const total = live.length;
  return { done, total, percent: total === 0 ? null : Math.round((done / total) * 100) };
}

/* ── 할 일 분류 ────────────────────────────────────────── */

/** 본인이 맡은 일 = 스스로 맡았거나(self) 배정을 수락한(accepted) 일. 수락 대기는 아님 */
export function isCommitted(task: Pick<Task, "acceptance">): boolean {
  return task.acceptance === "self" || task.acceptance === "accepted";
}

/**
 * 이 완료가 누구의 완료인가 (리포트 완료 수의 기준, 보안 리뷰 C2).
 * 서버가 완료 처리 때 고정한 completedBy(완료 시점의 담당)를 쓴다. 그 필드가 없는 예전 문서는 본인이 맡은 담당자.
 */
export function completedByOf(task: Pick<Task, "status" | "assigneeUid" | "acceptance"> & Partial<Pick<Task, "completedBy">>): Uid | null {
  if (task.status !== "done") return null;
  if (task.completedBy !== undefined) return task.completedBy;
  return isCommitted(task) ? task.assigneeUid : null;
}

export interface MemberTaskCounts {
  todo: number; //    담당(수락 대기 포함) 중 할 일 열
  doing: number; //   진행 중 열
  done: number; //    완료 열
  overdue: number; // 본인이 맡은 일 중 기한 지남(미완료)
  pending: number; // 수락 대기
}

/** 팀원 현황 카드(B5) · 대시보드용 개수. 보관한 일은 세지 않는다 */
export function memberTaskCounts(uid: Uid, tasks: readonly TaskLike[], now: Ms): MemberTaskCounts {
  const c: MemberTaskCounts = { todo: 0, doing: 0, done: 0, overdue: 0, pending: 0 };
  for (const t of tasks) {
    if (t.archived || t.assigneeUid !== uid) continue;
    c[t.status] += 1;
    if (t.acceptance === "pending") c.pending += 1;
    if (isCommitted(t) && t.status !== "done" && isOverdue(t.dueAt, now)) c.overdue += 1;
  }
  return c;
}

/* ── 회의 · 투표 참여 ─────────────────────────────────── */

export interface Ratio {
  count: number;
  total: number;
}

/** 이미 열린(heldAt ≤ now) 회의 중 이 사람의 참석 기록이 있는 회의 기준 참석 수 */
export function meetingAttendance(uid: Uid, meetings: readonly MeetingLike[], now: Ms): Ratio {
  let count = 0;
  let total = 0;
  for (const m of meetings) {
    if (m.heldAt > now) continue;
    const mark = displayAttendance(m, uid);
    if (mark === undefined) continue;
    total += 1;
    if (mark === "present") count += 1;
  }
  return { count, total };
}

/** 인쇄 리포트 회의 표 한 줄 (참석 · 불참 · 표시 안 함) */
export interface MeetingAttendanceLine {
  presentUids: Uid[];
  /** 회의록 참석 요약의 "불참"과 같은 사람들: 본인이 불참이라 했거나, 표시하지 않았어도 참석한 2명 이상이 불참을 확인한 사람 */
  absentUids: Uid[];
  /** 아무도 확정하지 않은 사람 (본인 표시 없음 · 불참 확인 부족) */
  unmarkedUids: Uid[];
  present: number;
  total: number;
}

/**
 * 회의 한 건의 참석 줄. 회의록 화면의 참석 요약(attendanceSummary)과 같은 규칙 · 같은 사람 범위를 쓴다.
 * 예전처럼 attendance 값만 보면, 본인이 표시하지 않고 팀원 2명이 불참을 확인한 사람이 빠진다(UX 리뷰 3).
 */
export function meetingAttendanceLine(m: MeetingLike, memberUids: readonly Uid[]): MeetingAttendanceLine {
  const s = attendanceSummary(m, memberUids);
  const uids = Array.from(new Set([...memberUids, ...Object.keys(m.attendance), ...Object.keys(m.absenceConfirms ?? {})]));
  const presentUids = uids.filter((u) => displayAttendance(m, u) === "present");
  return { presentUids, absentUids: s.absentUids, unmarkedUids: s.unmarkedUids, present: s.present, total: s.total };
}

/** 마감된 투표인가 (결과 확정 · 무효). 진행 중 · 취소는 아님 */
export function isFinishedVote(vote: Pick<Vote, "status">): boolean {
  return vote.status === "closed" || vote.status === "void";
}

/**
 * 마감된 투표 중 투표권이 있던 것 기준 참여 수.
 * 결선(round 2)은 1차 투표와 한 건으로 보므로 세지 않는다 ("동점 → 결선 → 하은"이 1건).
 */
export function voteParticipation(uid: Uid, votes: readonly VoteLike[]): Ratio {
  let count = 0;
  let total = 0;
  for (const v of votes) {
    if (v.round !== 1 || !isFinishedVote(v) || !v.eligibleUids.includes(uid)) continue;
    total += 1;
    if (v.votedUids.includes(uid)) count += 1;
  }
  return { count, total };
}

/* ── 기여도 표 (F2) ────────────────────────────────────── */

export interface CompletedTaskItem {
  id: string;
  title: string;
  completedAt: Ms | null;
}

export interface ContributionRow {
  uid: Uid;
  nickname: string;
  roleLabel: string;
  role: Member["role"];
  status: MemberStatus;
  colorIndex: number;
  joinedAt: Ms;
  leftAt: Ms | null;
  /** 완료 / 맡은 일 (맡은 일 = 본인이 맡거나 수락한 일, 보관 제외) */
  completed: number;
  committed: number;
  overdue: number;
  pending: number;
  meetings: Ratio;
  votes: Ratio;
  /** 행을 펼치면 보이는 완료한 일 (완료 날짜 순) */
  completedTasks: CompletedTaskItem[];
}

export interface ReportInput {
  members: readonly MemberLike[];
  tasks: readonly TaskLike[];
  meetings: readonly MeetingLike[];
  votes: readonly VoteLike[];
  now: Ms;
}

/**
 * 팀원별 기록 표. 정렬은 합류 순(잘한 순이 아님).
 * 나간 · 추방된 사람은 활동 중인 사람 뒤에, 나간 순서대로 둔다.
 */
export function buildContributionReport(input: ReportInput): ContributionRow[] {
  const { members, tasks, meetings, votes, now } = input;
  const active = members.filter((m) => m.status === "active").sort((a, b) => a.joinedAt - b.joinedAt);
  const gone = members
    .filter((m) => m.status !== "active")
    .sort((a, b) => (a.leftAt ?? 0) - (b.leftAt ?? 0) || a.joinedAt - b.joinedAt);

  return [...active, ...gone].map((m) => {
    const live = tasks.filter((t) => !t.archived);
    const mine = live.filter((t) => t.assigneeUid === m.uid);
    // 완료는 완료 처리 시점의 담당(completedBy) 기준 — 나중에 담당을 바꿔도 완료한 사람이 그대로 (C2)
    const done = live.filter((t) => completedByOf(t) === m.uid);
    const committed = [...mine.filter((t) => isCommitted(t) && t.status !== "done"), ...done];
    return {
      uid: m.uid,
      nickname: m.nickname,
      roleLabel: m.roleLabel,
      role: m.role,
      status: m.status,
      colorIndex: m.colorIndex,
      joinedAt: m.joinedAt,
      leftAt: m.leftAt,
      completed: done.length,
      committed: committed.length,
      overdue: committed.filter((t) => t.status !== "done" && isOverdue(t.dueAt, now)).length,
      pending: mine.filter((t) => t.acceptance === "pending").length,
      meetings: meetingAttendance(m.uid, meetings, now),
      votes: voteParticipation(m.uid, votes),
      completedTasks: done
        .map((t) => ({ id: t.id, title: t.title, completedAt: t.completedAt }))
        .sort((a, b) => (a.completedAt ?? 0) - (b.completedAt ?? 0)),
    };
  });
}

/** 마감된 투표 수 ("투표 참여는 마감된 투표 5개 기준이에요") */
export function finishedVoteCount(votes: readonly Pick<Vote, "status" | "round">[]): number {
  return votes.filter((v) => v.round === 1 && isFinishedVote(v)).length;
}

/** "2/3개" (단위는 붙여 쓴다), 분모가 0이면 "없음" */
export function formatRatio(count: number, total: number, unit = ""): string {
  return total === 0 ? "없음" : `${count}/${total}${unit}`;
}
