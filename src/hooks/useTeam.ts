"use client";

// 현재 팀 전역 상태 (6.7절 TeamContext). 값은 TeamProvider가 넣는다.
import { createContext, useContext } from "react";
import type { Member, Team } from "@/domain/types";

export interface TeamContextValue {
  teamId: string;
  team: Team;
  /** 활동 중인 팀원 (합류 순서) */
  members: Member[];
  /** 나간 · 추방된 사람 포함 전체 (리포트 · 기록 표시용) */
  allMembers: Member[];
  /** 나 (팀원 문서) */
  me: Member | null;
  /** uid → 팀원 (나간 사람 포함). 없으면 undefined */
  memberById: (uid: string | null | undefined) => Member | undefined;
  isLeader: boolean;
}

export const TeamContext = createContext<TeamContextValue | null>(null);

export function useTeam(): TeamContextValue {
  const ctx = useContext(TeamContext);
  if (!ctx) throw new Error("useTeam은 TeamProvider(teams/[teamId]/layout) 안에서만 쓸 수 있어요.");
  return ctx;
}

/** 닉네임 표시: 없는 사람(계정 삭제)은 "탈퇴한 사용자" */
export function displayName(member: Member | undefined): string {
  return member?.nickname ?? "탈퇴한 사용자";
}
