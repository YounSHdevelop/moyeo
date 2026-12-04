import "server-only";
// 서버 시각 (3.3 "시각 기준": 판정에 쓰는 지금은 항상 서버 시각).
//
// 시연 시계 — 에뮬레이터에서만, 실제 환경에서는 언제나 Date.now():
//   1) MOYEO_DEMO_NOW="2026-11-26T14:30"(한국 시간)을 주면 그 값을 처음 본 순간부터 그 시각으로 보고 이어서 흐른다.
//   2) 값이 없으면 예시 데이터를 넣을 때(/api/dev/seed) 시계를 원고 4.4의 "오늘"(11/26 14:30)에 맞춘다.
//   3) MOYEO_DEMO_NOW=off 이면 시연 시계를 쓰지 않는다(예시 데이터를 실제 지금 기준으로 보고 싶을 때).
// 예시 데이터를 넣을 때마다 시계가 그 시각으로 다시 맞춰지므로, 넣은 직후 화면은 언제나 원고 그대로다.
// 브라우저는 /api/health의 now로 이 시계에 맞춘다 (src/lib/serverClock.ts).
import { kstMs } from "@/domain/date";
import { isEmulator } from "./admin";

interface Anchor {
  /** 이 시계가 가리키기 시작한 시각 */
  base: number;
  /** 그때의 실제 시각 */
  realAt: number;
  /** MOYEO_DEMO_NOW에서 왔으면 그 원래 문자열 */
  raw: string | null;
}

// Route Handler마다 모듈이 따로 묶여도 하나의 시계를 쓰도록 globalThis에 둔다
const store = globalThis as typeof globalThis & { __moyeoDemoClock?: Anchor };

function parseDemoNow(raw: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  return kstMs(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
}

function envRaw(): string | null {
  const raw = process.env.MOYEO_DEMO_NOW?.trim();
  return raw ? raw : null;
}

/** 시연 시계를 쓰지 않도록 꺼 두었나 */
function demoOff(): boolean {
  return envRaw()?.toLowerCase() === "off";
}

function currentAnchor(): Anchor | null {
  if (!isEmulator() || demoOff()) return null;
  const raw = envRaw();
  const saved = store.__moyeoDemoClock;
  if (raw) {
    // 환경 변수가 바뀌면(테스트에서 시간을 건너뛸 때) 그 순간부터 새 값으로
    if (saved && saved.raw === raw) return saved;
    const base = parseDemoNow(raw);
    if (base === null) return null;
    const anchor: Anchor = { base, realAt: Date.now(), raw };
    store.__moyeoDemoClock = anchor;
    return anchor;
  }
  return saved && saved.raw === null ? saved : null;
}

/** 지금 (서버 시각, ms) */
export function serverNow(): number {
  const a = currentAnchor();
  return a === null ? Date.now() : a.base + (Date.now() - a.realAt);
}

/**
 * 예시 데이터를 넣을 때 시연 시계를 다시 맞춘다 (에뮬레이터 전용, off면 아무것도 안 함).
 * MOYEO_DEMO_NOW가 있으면 그 시각, 없으면 `fallback`(원고의 "오늘")부터 다시 흐른다.
 */
export function restartDemoClock(fallback: number): void {
  if (!isEmulator() || demoOff()) return;
  const raw = envRaw();
  const base = raw ? parseDemoNow(raw) : fallback;
  if (base === null) return;
  store.__moyeoDemoClock = { base, realAt: Date.now(), raw };
}
