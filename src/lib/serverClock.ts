// 브라우저의 "지금"을 서버 시각에 맞춘다 (3.3 "시각 기준": 판정은 서버 시각).
// 처음 한 번 /api/health의 서버 시각을 받아 차이(offset)를 기억하고, 화면의 마감 · D-day · 남은 시간은
// nowMs()로 계산한다. 시연용 서버 시계(MOYEO_DEMO_NOW, src/server/clock.ts)를 쓸 때도 화면이 같은 시각을 보여 준다.
// 실제 환경에서는 서버와 기기 시계의 작은 차이만 보정된다.

let offset = 0;
let started = false;
let synced = false;
const listeners = new Set<() => void>();

/** 지금 (서버 시각 기준, ms) */
export function nowMs(): number {
  return Date.now() + offset;
}

/** 서버 시각을 한 번 받아 온다 (여러 번 불러도 한 번만) */
export function startServerClockSync(): void {
  if (started || typeof window === "undefined") return;
  started = true;
  const t0 = Date.now();
  fetch("/api/health", { cache: "no-store" })
    .then((r) => r.json() as Promise<{ data?: { now?: unknown } }>)
    .then((body) => {
      const serverNow = body.data?.now;
      if (typeof serverNow !== "number") return;
      const t1 = Date.now();
      const next = serverNow - Math.round((t0 + t1) / 2);
      synced = true;
      // 1초 안쪽 차이는 무시 (화면이 쓸데없이 다시 그려지지 않게)
      if (Math.abs(next - offset) >= 1000) offset = next;
      listeners.forEach((fn) => fn());
    })
    .catch(() => {
      started = false; // 오프라인 등 — 다음에 다시 시도
    });
}

/** 서버 시각을 한 번이라도 받아 맞췄는가 (마감 판정처럼 서버에 요청을 보내는 일은 맞춘 뒤에) */
export function isServerClockSynced(): boolean {
  return synced;
}

/** 서버 시각 차이가 바뀌면 알림 받기. 돌려준 함수로 해제 */
export function subscribeServerClock(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}
