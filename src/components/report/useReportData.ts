"use client";

// 리포트 화면(4.4 화면 7)과 인쇄 화면(F3)이 같은 기록을 쓴다: 팀원별 표 · 사건 처리 내역 · 회의 · 투표.
import { useMemo } from "react";
import type { Case, Meeting, Vote } from "@/domain/types";
import { buildContributionReport, finishedVoteCount, type ContributionRow } from "@/domain/report";
import { useTeamCases } from "@/hooks/useCases";
import { useNow } from "@/hooks/useNow";
import type { SubscriptionStatus } from "@/hooks/useCollection";
import { useTeam } from "@/hooks/useTeam";
import { useTeamRecords } from "@/hooks/useTeamRecords";

export interface ReportData {
  status: SubscriptionStatus;
  retry: () => void;
  rows: ContributionRow[];
  cases: Case[];
  /** 열린 회의 (시간순) */
  meetings: Meeting[];
  /** 마감 · 무효 · 취소된 1차 투표 (시간순, 결선은 1차 줄에 합쳐 보여 준다) */
  votes: Vote[];
  voteById: (id: string | null) => Vote | null;
  finishedVotes: number;
  /** 기록 시작일 (팀 만든 날) */
  since: number;
  now: number;
  /** 기록이 하나도 없는가 (빈 상태) */
  empty: boolean;
  nameOf: (uid: string | null) => string;
}

export function useReportData(): ReportData {
  const { teamId, team, allMembers, memberById } = useTeam();
  const records = useTeamRecords(teamId);
  const casesState = useTeamCases(teamId);
  const now = useNow(60_000);

  return useMemo(() => {
    const rows = buildContributionReport({ members: allMembers, tasks: records.tasks, meetings: records.meetings, votes: records.votes, now });
    const meetings = records.meetings.filter((m) => m.heldAt <= now).sort((a, b) => a.heldAt - b.heldAt);
    const votes = records.votes
      .filter((v) => v.round === 1 && v.status !== "open")
      .sort((a, b) => a.createdAt - b.createdAt);
    const byId = new Map(records.votes.map((v) => [v.id, v]));
    const hasTaskRecord = records.tasks.some((t) => !t.archived && (t.status === "done" || t.assigneeUid !== null));
    const empty = !hasTaskRecord && meetings.length === 0 && votes.length === 0 && casesState.cases.length === 0;
    const status: SubscriptionStatus =
      records.status === "error" || casesState.status === "error"
        ? "error"
        : records.status === "ready" && casesState.status === "ready"
          ? "ready"
          : "loading";
    return {
      status,
      retry: () => {
        records.retry();
        casesState.retry();
      },
      rows,
      cases: [...casesState.cases].sort((a, b) => a.proposedAt - b.proposedAt),
      meetings,
      votes,
      voteById: (id) => (id ? (byId.get(id) ?? null) : null),
      finishedVotes: finishedVoteCount(records.votes),
      since: team.createdAt,
      now,
      empty,
      nameOf: (uid) => (uid ? (memberById(uid)?.nickname ?? "탈퇴한 사용자") : ""),
    };
  }, [allMembers, records, casesState, now, team.createdAt, memberById]);
}
