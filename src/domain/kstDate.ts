// 한국 시간(Asia/Seoul, UTC+9, 서머타임 없음) 날짜 계산 — 팀 · 초대 화면에서 쓰는 최소한.
// TODO(merge): feat/domain의 date.ts가 들어오면 이 파일의 함수를 date.ts로 옮기고 import를 바꾼다.
import type { Ms } from "./types";

export const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
export const DAY_MS = 24 * 60 * 60 * 1000;
export const HOUR_MS = 60 * 60 * 1000;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

function kstParts(ms: Ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** ms → 한국 날짜 "YYYY-MM-DD" */
export function toKstDateString(ms: Ms): string {
  const p = kstParts(ms);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** "YYYY-MM-DD" 형식이 실제 날짜인지 */
export function isDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** "YYYY-MM-DD"(한국 날짜)의 시작 0시 0분 KST → ms */
export function kstStartOfDay(date: string): Ms {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d) - KST_OFFSET_MS;
}

/** 날짜 마감: 그날 23:59:59 KST (7.2, 9.1 #32) */
export function kstEndOfDay(date: string): Ms {
  return kstStartOfDay(date) + DAY_MS - 1000;
}

/** 오늘 0시부터 대상 날짜 0시까지 며칠 (한국 날짜 기준). 지났으면 음수 */
export function kstDaysUntil(targetMs: Ms, now: Ms): number {
  const a = kstStartOfDay(toKstDateString(now));
  const b = kstStartOfDay(toKstDateString(targetMs));
  return Math.round((b - a) / DAY_MS);
}

export interface DdayInfo {
  days: number;
  /** "D-14" · "D-DAY" · "발표 끝" */
  label: string;
  phase: "before" | "today" | "after";
}

/** D-day 표시 (3.2 B1): 당일 "D-DAY", 지나면 "발표 끝" */
export function dday(dueAt: Ms, now: Ms): DdayInfo {
  const days = kstDaysUntil(dueAt, now);
  if (days > 0) return { days, label: `D-${days}`, phase: "before" };
  if (days === 0) return { days, label: "D-DAY", phase: "today" };
  return { days, label: "발표 끝", phase: "after" };
}

/** "12월 10일 (목)" */
export function formatKstDate(ms: Ms): string {
  const p = kstParts(ms);
  return `${p.month}월 ${p.day}일 (${WEEKDAYS[p.weekday]})`;
}

/** "11월 29일 (일) 14:30" */
export function formatKstDateTime(ms: Ms): string {
  const p = kstParts(ms);
  return `${formatKstDate(ms)} ${pad(p.hour)}:${pad(p.minute)}`;
}

/** 지금 몇 시간 남았는지 (반올림 없이 올림) */
export function hoursLeft(until: Ms, now: Ms): number {
  return Math.max(0, Math.ceil((until - now) / HOUR_MS));
}
