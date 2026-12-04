"use client";

// 경고 사건 구독 (6.7절). 사건 문서는 서버만 쓰고, 화면은 실시간으로 읽기만 한다.
import { collection, doc } from "firebase/firestore";
import { useMemo } from "react";
import { isCaseActive } from "@/domain/case";
import { ballotSchema, caseSchema, voteSchema } from "@/domain/schemas";
import type { Ballot, Case, Vote } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useCollection, type SubscriptionStatus } from "./useCollection";
import { useDoc, type DocState } from "./useDoc";

export interface CasesState {
  cases: Case[];
  status: SubscriptionStatus;
  retry: () => void;
}

/** 팀의 모든 사건 (최근 발의 순) — 리포트의 "경고 · 소명 · 투표 처리 내역" */
export function useTeamCases(teamId: string | null): CasesState {
  const q = useMemo(() => (teamId ? collection(getClientDb(), "teams", teamId, "cases") : null), [teamId]);
  const { data, status, retry } = useCollection(q, caseSchema);
  const cases = useMemo(() => [...data].sort((a, b) => b.proposedAt - a.proposedAt), [data]);
  return { cases, status, retry };
}

/**
 * 진행 중인 사건 (발의됨 · 소명 · 검토 · 투표 중). 대시보드의 경고 진행 배너 · 팀원 현황(주황 테두리)용.
 * 한 팀에 진행 중 사건은 최대 1건이지만(규칙 13) 배열로 돌려준다.
 */
export function useActiveCases(teamId: string | null): CasesState {
  const all = useTeamCases(teamId);
  const cases = useMemo(() => all.cases.filter((c) => isCaseActive(c.status)), [all.cases]);
  return { cases, status: all.status, retry: all.retry };
}

/** 사건 하나 */
export function useCase(teamId: string, caseId: string): DocState<Case> {
  const ref = useMemo(() => doc(getClientDb(), "teams", teamId, "cases", caseId), [teamId, caseId]);
  return useDoc(ref, caseSchema);
}

/** 추방 투표 문서 (voteId가 없으면 구독하지 않음) */
export function useKickVote(teamId: string, voteId: string | null): DocState<Vote> {
  const ref = useMemo(() => (voteId ? doc(getClientDb(), "teams", teamId, "votes", voteId) : null), [teamId, voteId]);
  return useDoc(ref, voteSchema);
}

/** 내 투표 용지 (익명 투표라도 내 용지는 읽을 수 있다 — 7.4) */
export function useMyBallot(teamId: string, voteId: string | null, uid: string | null): DocState<Ballot> {
  const ref = useMemo(
    () => (voteId && uid ? doc(getClientDb(), "teams", teamId, "votes", voteId, "ballots", uid) : null),
    [teamId, voteId, uid],
  );
  return useDoc(ref, ballotSchema);
}
