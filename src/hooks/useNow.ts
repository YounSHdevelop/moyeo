"use client";

import { useEffect, useState } from "react";
import { nowMs, startServerClockSync, subscribeServerClock } from "@/services/serverClock";

/** 현재 시각 (서버 시각 기준, 주기적으로 갱신). 마감 · D-day 표시용 — 잎 컴포넌트에서만 쓴다 (9.4) */
export function useNow(intervalMs = 60_000): number {
  const [now, setNow] = useState(() => nowMs());
  useEffect(() => {
    startServerClockSync();
    const tick = () => setNow(nowMs());
    tick();
    const unsubscribe = subscribeServerClock(tick);
    const t = window.setInterval(tick, intervalMs);
    return () => {
      unsubscribe();
      window.clearInterval(t);
    };
  }, [intervalMs]);
  return now;
}
