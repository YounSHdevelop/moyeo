"use client";

// 서버 호출 공통 (6.7절): 처리 중 잠금(중복 요청 방지), 오류 → 토스트.
import { useCallback, useRef, useState } from "react";
import { useToast } from "@/components/ui/Toast";
import { ApiError, errorMessage } from "@/services/apiClient";

export interface ApiMutation<A extends unknown[], R> {
  /** 실패하면 토스트를 띄우고 undefined를 돌려준다 (throwOnError면 다시 던짐) */
  run: (...args: A) => Promise<R | undefined>;
  pending: boolean;
  error: ApiError | null;
  reset: () => void;
}

export function useApiMutation<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  options: { toastOnError?: boolean; throwOnError?: boolean } = {},
): ApiMutation<A, R> {
  const { toastOnError = true, throwOnError = false } = options;
  const toast = useToast();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const inFlight = useRef(false);

  const run = useCallback(
    async (...args: A) => {
      if (inFlight.current) return undefined; // 두 번 누름 방지
      inFlight.current = true;
      setPending(true);
      setError(null);
      try {
        return await fn(...args);
      } catch (e) {
        const apiError = e instanceof ApiError ? e : new ApiError("INTERNAL");
        setError(apiError);
        // 422는 입력칸 아래에 보여 주므로 토스트를 띄우지 않는다
        // 로그인 만료(401)는 SessionExpiredDialog 창이 알리므로 토스트를 겹쳐 띄우지 않는다
        if (toastOnError && apiError.code !== "VALIDATION_FAILED" && apiError.code !== "UNAUTHENTICATED") toast.error(errorMessage(apiError));
        if (throwOnError) throw apiError;
        return undefined;
      } finally {
        inFlight.current = false;
        setPending(false);
      }
    },
    [fn, toast, toastOnError, throwOnError],
  );

  const reset = useCallback(() => setError(null), []);
  return { run, pending, error, reset };
}
