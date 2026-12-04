import { describe, expect, it } from "vitest";
import {
  buildContributionReport,
  finishedVoteCount,
  formatRatio,
  memberTaskCounts,
  teamProgress,
} from "../../src/domain/report";
import { NOW, U, meetings, members, tasks, votes } from "./fixtures/webp3";

describe("진행률 (B1)", () => {
  it("4.4 예시: 13개 중 6개 완료 → 46%", () => {
    expect(teamProgress(tasks)).toEqual({ done: 6, total: 13, percent: 46 });
  });

  it("할 일 0개면 percent null, 보관한 일은 빼고 센다", () => {
    expect(teamProgress([])).toEqual({ done: 0, total: 0, percent: null });
    const archived = tasks.map((t) => (t.id === "k1" ? { ...t, archived: true } : t));
    expect(teamProgress(archived)).toEqual({ done: 6, total: 12, percent: 50 });
  });
});

describe("팀원 현황 (B5)", () => {
  it("도윤: 진행 1(기한 지남) · 할 일 1(수락 대기)", () => {
    expect(memberTaskCounts(U.doyun, tasks, NOW)).toEqual({ todo: 1, doing: 1, done: 0, overdue: 1, pending: 1 });
  });

  it("민지: 할 일 1 · 완료 2 / 나: 할 일 1 · 진행 1 · 완료 1", () => {
    expect(memberTaskCounts(U.minji, tasks, NOW)).toMatchObject({ todo: 1, doing: 0, done: 2, overdue: 0 });
    expect(memberTaskCounts(U.me, tasks, NOW)).toMatchObject({ todo: 1, doing: 1, done: 1, overdue: 0 });
  });
});

describe("기여도 리포트 (화면 7 표 ①)", () => {
  const rows = buildContributionReport({ members, tasks, meetings, votes, now: NOW });
  const table = rows.map((r) => [
    r.nickname,
    r.roleLabel,
    formatRatio(r.completed, r.committed),
    r.overdue,
    r.pending,
    formatRatio(r.meetings.count, r.meetings.total),
    formatRatio(r.votes.count, r.votes.total),
  ]);

  it("4.4 표와 같은 값, 합류 순", () => {
    expect(table).toEqual([
      ["민지", "기획", "2 / 3", 0, 0, "4 / 4", "5 / 5"],
      ["서준", "백엔드", "2 / 3", 0, 0, "4 / 4", "4 / 5"],
      ["하은", "디자인", "1 / 2", 0, 0, "3 / 4", "5 / 5"],
      ["나", "프론트", "1 / 3", 0, 0, "4 / 4", "5 / 5"],
      ["도윤", "조사", "0 / 1", 1, 1, "1 / 4", "1 / 5"],
    ]);
  });

  it("마감된 투표는 5건 (결선은 1차와 한 건)", () => {
    expect(finishedVoteCount(votes)).toBe(5);
  });

  it("펼치면 완료한 일과 날짜 (민지: 팀 규칙 정하기 11/6, 주제 선정 보고서 11/9)", () => {
    expect(rows[0].completedTasks.map((t) => t.title)).toEqual(["팀 규칙 정하기", "주제 선정 보고서"]);
  });

  it("나간 사람은 표 아래쪽에 남는다", () => {
    const left = members.map((m) =>
      m.uid === U.seojun ? { ...m, status: "left" as const, leftAt: NOW - 1000 } : m,
    );
    const r = buildContributionReport({ members: left, tasks, meetings, votes, now: NOW });
    expect(r.map((x) => x.nickname)).toEqual(["민지", "하은", "나", "도윤", "서준"]);
    expect(r[4].status).toBe("left");
  });

  it("분모가 0이면 —", () => {
    expect(formatRatio(0, 0)).toBe("—");
    const r = buildContributionReport({ members, tasks: [], meetings: [], votes: [], now: NOW });
    expect(formatRatio(r[0].completed, r[0].committed)).toBe("—");
  });
});

describe("보안 리뷰 C2: 완료 수는 완료한 사람(completedBy) 기준", () => {
  it("완료 뒤 담당이 바뀐 문서여도 완료한 사람에게 센다", () => {
    const done = tasks.find((t) => t.status === "done" && t.assigneeUid !== null);
    if (!done) throw new Error("fixture");
    const finisher = done.assigneeUid as string;
    const other = members.find((m) => m.uid !== finisher && m.status === "active")?.uid as string;
    const moved = tasks.map((t) => (t.id === done.id ? { ...t, assigneeUid: other, acceptance: "self" as const, completedBy: finisher } : t));
    const before = buildContributionReport({ members, tasks, meetings, votes, now: NOW });
    const after = buildContributionReport({ members, tasks: moved, meetings, votes, now: NOW });
    const row = (rows: typeof before, uid: string) => rows.find((r) => r.uid === uid);
    expect(row(after, finisher)?.completed).toBe(row(before, finisher)?.completed);
    expect(row(after, other)?.completed).toBe(row(before, other)?.completed);
  });

  it("담당 없이 완료된 카드(completedBy null)는 누구의 완료로도 세지 않는다", () => {
    const done = tasks.find((t) => t.status === "done" && t.assigneeUid !== null);
    if (!done) throw new Error("fixture");
    const anon = tasks.map((t) => (t.id === done.id ? { ...t, completedBy: null } : t));
    const total = (rows: ReturnType<typeof buildContributionReport>) => rows.reduce((n, r) => n + r.completed, 0);
    expect(total(buildContributionReport({ members, tasks: anon, meetings, votes, now: NOW }))).toBe(
      total(buildContributionReport({ members, tasks, meetings, votes, now: NOW })) - 1,
    );
  });
});
