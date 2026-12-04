"use client";

// 모든 구독의 바탕 (6.7절). onSnapshot 구독 → zod 검증 → 언마운트 때 unsubscribe().
// 쿼리 객체가 렌더마다 새로 만들어져도 queryEqual로 같은 쿼리면 다시 구독하지 않는다.
import { onSnapshot, queryEqual, type FirestoreError, type Query } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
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

/** query가 null이면 구독하지 않는다 (로그인 전 등) */
export function useCollection<T>(query: Query | null, schema: z.ZodType<T>): CollectionState<T> {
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

  // 쿼리가 바뀌었거나 다시 시도 중이면 아직 새 결과가 없으므로 loading
  const fresh = state.key === stableQuery && state.attempt === attempt;
  if (!stableQuery) return { ...LOADING, data: [], retry };
  if (!fresh) return { ...LOADING, data: [], retry };
  return { data: state.data, status: state.status, error: state.error, hasPendingWrites: state.hasPendingWrites, retry };
}
