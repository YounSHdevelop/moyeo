"use client";

// 리포트 · 사건 화면이 함께 쓰는 팀 기록 구독: 할 일 · 회의 · 투표 (실시간).
import { collection } from "firebase/firestore";
import { useCallback, useMemo } from "react";
import { meetingSchema, taskSchema, voteSchema } from "@/domain/schemas";
import type { Meeting, Task, Vote } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useCollection, type SubscriptionStatus } from "./useCollection";

export interface TeamRecords {
  tasks: Task[];
  meetings: Meeting[];
  votes: Vote[];
  /** 셋 중 하나라도 오류면 error, 모두 받았으면 ready */
  status: SubscriptionStatus;
  retry: () => void;
}

export function useTeamRecords(teamId: string): TeamRecords {
  const db = getClientDb();
  const tasksQ = useMemo(() => collection(db, "teams", teamId, "tasks"), [db, teamId]);
  const meetingsQ = useMemo(() => collection(db, "teams", teamId, "meetings"), [db, teamId]);
  const votesQ = useMemo(() => collection(db, "teams", teamId, "votes"), [db, teamId]);
  const tasks = useCollection(tasksQ, taskSchema);
  const meetings = useCollection(meetingsQ, meetingSchema);
  const votes = useCollection(votesQ, voteSchema);
  const states = [tasks.status, meetings.status, votes.status];
  const status: SubscriptionStatus = states.includes("error") ? "error" : states.every((s) => s === "ready") ? "ready" : "loading";
  const { retry: r1 } = tasks;
  const { retry: r2 } = meetings;
  const { retry: r3 } = votes;
  const retry = useCallback(() => {
    r1();
    r2();
    r3();
  }, [r1, r2, r3]);
  return { tasks: tasks.data, meetings: meetings.data, votes: votes.data, status, retry };
}
