"use client";

// 모든 구독의 바탕 (6.7절). onSnapshot 구독 → zod 검증 → 언마운트 때 unsubscribe().
// 쿼리 객체가 렌더마다 새로 만들어져도 queryEqual로 같은 쿼리면 다시 구독하지 않는다.
import { onSnapshot, queryEqual, type FirestoreError, type Query } from "firebase/firestore";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { z } from "zod";
import { applyOptimistic, optimisticVersion, subscribeOptimistic } from "@/lib/optimistic";
import { parseDoc } from "@/services/converters";

export type SubscriptionStatus = "loading" | "ready" | "error";

export interface CollectionState<T> {
  data: T[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  /** 아직 서버에 저장되지 않은 내 변경이 있는가 (저장 중 표시) */
  hasPendingWrites: boolean;
  /** 오류 뒤 다시 구독 ("다시 시도" 버튼) */
  retry: () => void;
}

interface Snapshot<T> {
  data: T[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  hasPendingWrites: boolean;
}

const LOADING = { data: [], status: "loading", error: null, hasPendingWrites: false } as const;

/**
 * query가 null이면 구독하지 않는다 (로그인 전 등).
 * optimisticPath("teams/t1/meetings")를 주면 그 컬렉션에 올려 둔 낙관적 변경(src/lib/optimistic.ts)을 덮어 보여 준다.
 */
export function useCollection<T>(query: Query | null, schema: z.ZodType<T>, optimisticPath?: string): CollectionState<T> {
  // 같은 쿼리면 이전 객체를 유지 (렌더 중 상태 맞추기 패턴)
  const [stableQuery, setStableQuery] = useState<Query | null>(query);
  if (query !== stableQuery && !(query && stableQuery && queryEqual(query, stableQuery))) {
    setStableQuery(query);
  }
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Snapshot<T> & { key: Query | null; attempt: number }>({
    ...LOADING,
    data: [],
    key: stableQuery,
    attempt,
  });

  useEffect(() => {
    if (!stableQuery) return;
    const unsubscribe = onSnapshot(
      stableQuery,
      { includeMetadataChanges: true },
      (snap) => {
        const data: T[] = [];
        for (const d of snap.docs) {
          const parsed = parseDoc(d, schema);
          if (parsed !== null) data.push(parsed);
        }
        setState({ data, status: "ready", error: null, hasPendingWrites: snap.metadata.hasPendingWrites, key: stableQuery, attempt });
      },
      (error) => {
        // 권한 없음은 나가기 · 추방 · 없는 주소에서 생기는 정상 상태 (화면이 찾을 수 없음으로 처리)
        if (error.code !== "permission-denied") console.warn("[useCollection] 구독 오류", error.code);
        setState({ data: [], status: "error", error, hasPendingWrites: false, key: stableQuery, attempt });
      },
    );
    return unsubscribe;
    // schema는 모듈 상수라고 가정한다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stableQuery, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const optimistic = useSyncExternalStore(subscribeOptimistic, optimisticVersion, optimisticVersion);
  const overlaid = useMemo(() => {
    if (!optimisticPath) return { data: state.data, pending: false };
    const o = applyOptimistic(optimisticPath, state.data as unknown as Array<{ id: string }>);
    return { data: o.docs as unknown as T[], pending: o.pendingIds.size > 0 };
    // optimistic(version)이 바뀌면 다시 계산
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [optimisticPath, state.data, optimistic]);

  // 쿼리가 바뀌었거나 다시 시도 중이면 아직 새 결과가 없으므로 loading
  const fresh = state.key === stableQuery && state.attempt === attempt;
  if (!stableQuery) return { ...LOADING, data: [], retry };
  if (!fresh) return { ...LOADING, data: [], retry };
  return { data: overlaid.data, status: state.status, error: state.error, hasPendingWrites: state.hasPendingWrites || overlaid.pending, retry };
}
