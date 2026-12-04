"use client";

// 회의 구독 (6.7 useMeetings / useMeeting). 회의 목록은 팀당 작아 통째로 구독한다.
import { collection, query, where } from "firebase/firestore";
import { useMemo } from "react";
import { meetingSchema, scheduleSchema } from "@/domain/schemas";
import { getClientDb } from "@/lib/firebase/client";
import { meetingsCol } from "@/services/meetingService";
import { useCollection } from "./useCollection";

export function useMeetings(teamId: string) {
  const q = useMemo(() => meetingsCol(getClientDb(), teamId), [teamId]);
  return useCollection(q, meetingSchema, `teams/${teamId}/meetings`);
}

/** 아직 확정 전인 일정 (회의 목록의 "예정 · 일정 조율 중") — 일정 문서는 일정 화면 담당이 만든다 */
export function useOpenSchedules(teamId: string) {
  const q = useMemo(() => query(collection(getClientDb(), "teams", teamId, "schedules"), where("status", "==", "open")), [teamId]);
  return useCollection(q, scheduleSchema);
}
