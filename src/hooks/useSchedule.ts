"use client";

// 일정 구독 · 파생 값 (6.7절 useSchedule: { schedule, responses, heat, bestSlots }). 겹침 계산은 useMemo.
import { collection } from "firebase/firestore";
import { useMemo } from "react";
import { scheduleResponseSchema, scheduleSchema } from "@/domain/schemas";
import { bestBlocks, computeHeat, missingUids, respondedUids, type SlotBlock } from "@/domain/schedule";
import type { Schedule, ScheduleResponse, Uid } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useCollection, type SubscriptionStatus } from "./useCollection";

/** 팀의 일정 전체 (최근 만든 것 먼저) */
export function useSchedules(teamId: string): { schedules: Schedule[]; status: SubscriptionStatus; retry: () => void } {
  const ref = useMemo(() => collection(getClientDb(), "teams", teamId, "schedules"), [teamId]);
  const { data, status, retry } = useCollection(ref, scheduleSchema);
  const schedules = useMemo(() => [...data].sort((a, b) => b.createdAt - a.createdAt), [data]);
  return { schedules, status, retry };
}

/** 화면에 띄울 일정: 진행 중인 것 중 최근 것, 없으면 가장 최근에 확정된 것 */
export function pickCurrentSchedule(schedules: readonly Schedule[]): Schedule | null {
  return schedules.find((s) => s.status === "open") ?? schedules.find((s) => s.status === "confirmed") ?? null;
}

export function useScheduleResponses(teamId: string, scheduleId: string | null) {
  const ref = useMemo(
    () => (scheduleId ? collection(getClientDb(), "teams", teamId, "schedules", scheduleId, "responses") : null),
    [teamId, scheduleId],
  );
  return useCollection(ref, scheduleResponseSchema);
}

export interface ScheduleView {
  responses: ScheduleResponse[];
  /** 칸 → 가능한 사람 (지금 팀원만, 팀원 순서) */
  heat: Map<string, Uid[]>;
  /** 입력한 사람 수 (히트맵 단계의 분모는 팀 인원: 범례와 같은 기준) */
  responded: number;
  /** 아직 입력하지 않은 팀원 */
  missing: Uid[];
  /** 가장 많이 겹치는 연속 시간 3개 */
  best: SlotBlock[];
  status: SubscriptionStatus;
  retry: () => void;
}

/** 일정 하나의 응답 + 겹침 · 추천 (memberUids = 지금 팀원, 합류 순서) */
export function useScheduleView(teamId: string, schedule: Schedule | null, memberUids: readonly Uid[]): ScheduleView {
  const { data, status, retry } = useScheduleResponses(teamId, schedule?.id ?? null);
  return useMemo(() => {
    const active = data.filter((r) => memberUids.includes(r.uid));
    const heat = schedule ? computeHeat(schedule, active, memberUids) : new Map<string, Uid[]>();
    return {
      responses: data,
      heat,
      responded: respondedUids(active).length,
      missing: missingUids(memberUids, active),
      best: schedule ? bestBlocks(schedule, heat) : [],
      status,
      retry,
    };
  }, [data, schedule, memberUids, status, retry]);
}

/**
 * 대시보드용 (4.4 화면 2 카드 ④ "일정 · 11월 29일 (일) 마감 … 가장 많이 겹치는 시간: 목 15:00~17:00 · 4/5명 입력").
 * 진행 중인 일정이 없으면 schedule: null.
 */
export function useOpenSchedule(teamId: string, memberUids: readonly Uid[]) {
  const { schedules, status: listStatus, retry } = useSchedules(teamId);
  const schedule = useMemo(() => schedules.find((s) => s.status === "open") ?? null, [schedules]);
  const view = useScheduleView(teamId, schedule, memberUids);
  const status: SubscriptionStatus = listStatus !== "ready" ? listStatus : schedule ? view.status : "ready";
  return { schedule, best: view.best[0] ?? null, responded: view.responded, total: memberUids.length, missing: view.missing, status, retry };
}
