// src/domain/date.ts
// 한국 시간(Asia/Seoul, UTC+9, 서머타임 없음) 기준 날짜 계산과 표시.
// 순수 함수만 둔다. React · Firebase import 금지.
import type { Ms } from "./types";

export const MINUTE: Ms = 60 * 1000;
export const HOUR: Ms = 60 * MINUTE;
export const DAY: Ms = 24 * HOUR;

/** 한국 시간은 UTC+9 고정(1988년 이후 서머타임 없음). */
export const KST_OFFSET: Ms = 9 * HOUR;

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export interface KstParts {
  year: number;
  month: number; // 1~12
  day: number; // 1~31
  hour: number; // 0~23
  minute: number; // 0~59
  weekday: number; // 0=일 ~ 6=토
}

/** epoch ms → 한국 시간의 연 · 월 · 일 · 시 · 분 · 요일 */
export function kstParts(ms: Ms): KstParts {
  const d = new Date(ms + KST_OFFSET);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    weekday: d.getUTCDay(),
  };
}

/** 한국 시간 날짜를 하루 단위 정수로 (1970-01-01 KST = 0). 날짜 차이 계산용 */
export function kstDayIndex(ms: Ms): number {
  return Math.floor((ms + KST_OFFSET) / DAY);
}

/** 그날(한국 시간) 00:00:00.000 */
export function startOfKstDay(ms: Ms): Ms {
  return kstDayIndex(ms) * DAY - KST_OFFSET;
}

/** 그날(한국 시간) 23:59:59.999 — 날짜 마감의 저장값 ("그날 23:59:59 KST") */
export function endOfKstDay(ms: Ms): Ms {
  return startOfKstDay(ms) + DAY - 1;
}

const DATE_KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** "2026-12-03" → 그날 00:00 KST의 ms. 형식이 틀리면 null */
export function kstDateKeyToMs(dateKey: string): Ms | null {
  const m = DATE_KEY_RE.exec(dateKey);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const utc = Date.UTC(y, mo - 1, d);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null; // 2026-02-30 같은 없는 날짜
  }
  return utc - KST_OFFSET;
}

/** "2026-12-03" → 그날 23:59:59.999 KST (할 일 · 발표일 마감 저장값). 형식이 틀리면 null */
export function dueAtFromDateKey(dateKey: string): Ms | null {
  const start = kstDateKeyToMs(dateKey);
  return start === null ? null : start + DAY - 1;
}

/** 한국 시간 기준 특정 날짜 · 시각 → ms. 예: kstMs(2026, 11, 26, 14, 30) */
export function kstMs(year: number, month: number, day: number, hour = 0, minute = 0): Ms {
  return Date.UTC(year, month - 1, day, hour, minute) - KST_OFFSET;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

/** ms → "2026-12-03" (한국 시간 날짜, 7.1절 형식) */
export function kstDateKey(ms: Ms): string {
  const p = kstParts(ms);
  return `${p.year}-${pad2(p.month)}-${pad2(p.day)}`;
}

/** 일정 칸 키 "2026-12-03T15" (7.1절 형식) */
export function slotKey(dateKey: string, hour: number): string {
  return `${dateKey}T${pad2(hour)}`;
}

/** "2026-12-03T15" → 그 칸의 시작 시각 ms. 형식이 틀리면 null */
export function slotKeyToMs(key: string): Ms | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})$/.exec(key);
  if (!m) return null;
  const start = kstDateKeyToMs(m[1]);
  const hour = Number(m[2]);
  if (start === null || hour > 23) return null;
  return start + hour * HOUR;
}

/** 오늘부터 `days`일 동안의 날짜 키 목록 (일정 7일 격자) */
export function kstDateKeysFrom(startMs: Ms, days: number): string[] {
  const start = startOfKstDay(startMs);
  return Array.from({ length: days }, (_, i) => kstDateKey(start + i * DAY));
}

/* ── D-day · 기한 ──────────────────────────────────────── */

/**
 * 한국 시간 달력 기준으로 target 날짜까지 남은 날 수.
 * 같은 날이면 0, 내일이면 1, 어제였으면 -1.
 * 예: 11/26 14:30 기준 12/10 → 14
 */
export function daysUntil(target: Ms, now: Ms): number {
  return kstDayIndex(target) - kstDayIndex(now);
}

/** "D-14" / "D-DAY" / "D+3" */
export function dDayLabel(target: Ms, now: Ms): string {
  const n = daysUntil(target, now);
  if (n === 0) return "D-DAY";
  return n > 0 ? `D-${n}` : `D+${-n}`;
}

/** 마감(ms)이 지났는가. 마감 시각 자체는 아직 기한 안이다 */
export function isOverdue(dueAt: Ms | null, now: Ms): boolean {
  return dueAt !== null && now > dueAt;
}

/**
 * 기한이 며칠 지났는지(한국 시간 날짜 기준). 지나지 않았으면 0.
 * 예: 마감 11/23 23:59:59, 지금 11/26 14:30 → 3 ("마감 3일 지남")
 */
export function overdueDays(dueAt: Ms | null, now: Ms): number {
  if (dueAt === null || now <= dueAt) return 0;
  return Math.max(1, kstDayIndex(now) - kstDayIndex(dueAt));
}

/** 카드 마감 배지 문구: "D-9" / "D-DAY" / "마감 3일 지남" / 마감 없음이면 null */
export function dueBadgeLabel(dueAt: Ms | null, now: Ms): string | null {
  if (dueAt === null) return null;
  const late = overdueDays(dueAt, now);
  if (late > 0) return `마감 ${late}일 지남`;
  return dDayLabel(dueAt, now);
}

/* ── 표시 형식 ──────────────────────────────────────────── */

/** "11월 26일 (목)" */
export function formatDate(ms: Ms): string {
  const p = kstParts(ms);
  return `${p.month}월 ${p.day}일 (${WEEKDAYS[p.weekday]})`;
}

/** "14:30" */
export function formatTime(ms: Ms): string {
  const p = kstParts(ms);
  return `${pad2(p.hour)}:${pad2(p.minute)}`;
}

/** "11월 26일 (목) 14:30" */
export function formatDateTime(ms: Ms): string {
  return `${formatDate(ms)} ${formatTime(ms)}`;
}

/** "11/25 (수)" */
export function formatShortDate(ms: Ms): string {
  const p = kstParts(ms);
  return `${p.month}/${p.day} (${WEEKDAYS[p.weekday]})`;
}

/** 좁은 곳용 날짜. 화면의 날짜 표기는 문장 "11월 25일 (수)" · 좁은 곳 "11/25 (수)" 두 가지만 쓴다 */
export function formatMonthDay(ms: Ms): string {
  return formatShortDate(ms);
}

/** "11/25 (수) 10:12" */
export function formatShortDateTime(ms: Ms): string {
  return `${formatMonthDay(ms)} ${formatTime(ms)}`;
}

/** 최근 활동용: "오늘 14:02" / "어제 22:15" / "11/24 (화) 09:00" */
export function formatRelativeDateTime(ms: Ms, now: Ms): string {
  const diff = kstDayIndex(now) - kstDayIndex(ms);
  if (diff === 0) return `오늘 ${formatTime(ms)}`;
  if (diff === 1) return `어제 ${formatTime(ms)}`;
  return `${formatShortDate(ms)} ${formatTime(ms)}`;
}

/** 마감 표시용: 오늘이면 "오늘 18:00 마감", 아니면 "11월 29일 (일) 마감" */
export function formatDeadline(closesAt: Ms, now: Ms): string {
  if (kstDayIndex(closesAt) === kstDayIndex(now)) return `오늘 ${formatTime(closesAt)} 마감`;
  return `${formatDate(closesAt)} 마감`;
}

/**
 * 남은 시간 문구: "2일 9시간" / "5시간 20분" / "12분" / 지났으면 "0분".
 * 예: 11/26 14:30 → 11/28 23:59:59 = "2일 9시간"
 */
export function formatDuration(ms: Ms): string {
  const total = Math.max(0, Math.floor(ms / MINUTE));
  const days = Math.floor(total / (24 * 60));
  const hours = Math.floor((total % (24 * 60)) / 60);
  const minutes = total % 60;
  if (days > 0) return hours > 0 ? `${days}일 ${hours}시간` : `${days}일`;
  if (hours > 0) return minutes > 0 ? `${hours}시간 ${minutes}분` : `${hours}시간`;
  return `${minutes}분`;
}

/** "2일 9시간 남음" */
export function formatRemaining(until: Ms, now: Ms): string {
  return `${formatDuration(until - now)} 남음`;
}

/** "YYYY-MM-DD" 형식이면서 실제로 있는 날짜인가 (2026-02-30 → false) */
export function isDateKey(value: string): boolean {
  return kstDateKeyToMs(value) !== null;
}

/* ── 발표 D-day (3.2 B1) ───────────────────────────────── */

export interface DdayInfo {
  days: number;
  /** "D-14" · "D-DAY" · "발표 끝" */
  label: string;
  phase: "before" | "today" | "after";
}

/** 발표 D-day 표시: 당일 "D-DAY", 지나면 "발표 끝" (한국 날짜 기준) */
export function dday(dueAt: Ms, now: Ms): DdayInfo {
  const days = daysUntil(dueAt, now);
  if (days > 0) return { days, label: `D-${days}`, phase: "before" };
  if (days === 0) return { days, label: "D-DAY", phase: "today" };
  return { days, label: "발표 끝", phase: "after" };
}
