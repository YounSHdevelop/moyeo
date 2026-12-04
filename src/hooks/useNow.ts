"use client";

import { useEffect, useState } from "react";

/** 현재 시각 (주기적으로 갱신). 마감 · D-day 표시용 — 잎 컴포넌트에서만 쓴다 (9.4) */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(t);
  }, [intervalMs]);
  return now;
}
