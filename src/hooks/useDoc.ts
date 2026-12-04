"use client";

// 문서 하나 구독 (6.7절). 없는 문서는 data: null + status "ready".
import { onSnapshot, refEqual, type DocumentReference, type FirestoreError } from "firebase/firestore";
import { useCallback, useEffect, useState } from "react";
import type { z } from "zod";
import { parseDoc } from "@/services/converters";
import type { SubscriptionStatus } from "./useCollection";

export interface DocState<T> {
  data: T | null;
  status: SubscriptionStatus;
  error: FirestoreError | null;
  /** 문서가 실제로 있는가 (검증 실패와 구분) */
  exists: boolean;
  hasPendingWrites: boolean;
  retry: () => void;
}

interface Snap<T> {
  data: T | null;
  status: SubscriptionStatus;
  error: FirestoreError | null;
  exists: boolean;
  hasPendingWrites: boolean;
  key: DocumentReference | null;
  attempt: number;
}

/** ref가 null이면 구독하지 않는다 */
export function useDoc<T>(ref: DocumentReference | null, schema: z.ZodType<T>): DocState<T> {
  const [stableRef, setStableRef] = useState<DocumentReference | null>(ref);
  if (ref !== stableRef && !(ref && stableRef && refEqual(ref, stableRef))) {
    setStableRef(ref);
  }
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<Snap<T>>({
    data: null,
    status: "loading",
    error: null,
    exists: false,
    hasPendingWrites: false,
    key: stableRef,
    attempt,
  });

  useEffect(() => {
    if (!stableRef) return;
    const unsubscribe = onSnapshot(
      stableRef,
      { includeMetadataChanges: true },
      (snap) => {
        setState({
          data: parseDoc(snap, schema),
          status: "ready",
          error: null,
          exists: snap.exists(),
          hasPendingWrites: snap.metadata.hasPendingWrites,
          key: stableRef,
          attempt,
        });
      },
      (error) => {
        // 권한 없음은 나가기 · 추방 · 없는 주소에서 생기는 정상 상태 (화면이 찾을 수 없음으로 처리)
        if (error.code !== "permission-denied") console.warn("[useDoc] 구독 오류", error.code);
        setState({ data: null, status: "error", error, exists: false, hasPendingWrites: false, key: stableRef, attempt });
      },
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stableRef, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const fresh = state.key === stableRef && state.attempt === attempt;
  if (!stableRef || !fresh) {
    return { data: null, status: "loading", error: null, exists: false, hasPendingWrites: false, retry };
  }
  return {
    data: state.data,
    status: state.status,
    error: state.error,
    exists: state.exists,
    hasPendingWrites: state.hasPendingWrites,
    retry,
  };
}
