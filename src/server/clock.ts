import "server-only";
// 서버 시각 (3.3 "시각 기준": 판정에 쓰는 지금은 항상 서버 시각).
//
// 시연 · 화면 점검용: 에뮬레이터에서만 MOYEO_DEMO_NOW="2026-11-26T14:30"(한국 시간)을 주면
// 서버가 켜진 순간을 그 시각으로 보고 이어서 흐르게 한다. 원고 4.4의 "오늘"에 맞춘 예시 데이터를
// 원고 그대로의 단계(소명 기간 등)로 보여 줄 때만 쓴다. 실제 환경(에뮬레이터 아님)에서는 무시된다.
import { kstMs } from "@/domain/date";
import { isEmulator } from "./admin";

const startedAt = Date.now();

function demoBase(): number | null {
  const raw = process.env.MOYEO_DEMO_NOW;
  if (!raw || !isEmulator()) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(raw.trim());
  if (!m) return null;
  return kstMs(Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4]), Number(m[5]));
}

/** 지금 (서버 시각, ms) */
export function serverNow(): number {
  const base = demoBase();
  return base === null ? Date.now() : base + (Date.now() - startedAt);
}
