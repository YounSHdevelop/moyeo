"use client";

// 내가 팀원인 팀 목록 (실시간). 최신 팀이 먼저.
import { collection, query, where } from "firebase/firestore";
import { useMemo } from "react";
import { teamSchema } from "@/domain/schemas";
import type { Team } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useAuth } from "./useAuth";
import { useCollection, type SubscriptionStatus } from "./useCollection";

export interface MyTeamsState {
  teams: Team[];
  status: SubscriptionStatus;
  retry: () => void;
}

export function useMyTeams(): MyTeamsState {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const q = useMemo(() => (uid ? query(collection(getClientDb(), "teams"), where("memberUids", "array-contains", uid)) : null), [uid]);
  const { data, status, retry } = useCollection(q, teamSchema);
  const teams = useMemo(() => [...data].sort((a, b) => b.createdAt - a.createdAt), [data]);
  return { teams, status, retry };
}
