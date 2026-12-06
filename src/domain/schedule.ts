// src/domain/schedule.ts
// 일정(시간 맞추기) 계산 (3.2 D1~D3, 4.4 화면 4). 겹침 · 히트맵 단계 · 추천 시간 · 칠하기 reducer.
// 순수 함수만 둔다. React · Firebase import 금지.
import { DAY, endOfKstDay, kstDateKeyToMs, kstParts, slotKey } from "./date";
import type { Schedule, ScheduleResponse, Uid } from "./types";

const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

/* ── 격자 ──────────────────────────────────────────────── */

export type ScheduleGrid = Pick<Schedule, "days" | "startHour" | "endHour">;

/** 격자의 시간(행) 목록: startHour ~ endHour-1 */
export function gridHours(s: Pick<Schedule, "startHour" | "endHour">): number[] {
  return Array.from({ length: Math.max(0, s.endHour - s.startHour) }, (_, i) => s.startHour + i);
}

/** 격자 안의 모든 칸 키 (날짜 순 → 시간 순) */
export function gridSlotKeys(s: ScheduleGrid): string[] {
  const hours = gridHours(s);
  return s.days.flatMap((d) => hours.map((h) => slotKey(d, h)));
}

/** "2026-12-03T15" → { date, hour } (형식이 틀리면 null) */
export function parseSlotKey(key: string): { date: string; hour: number } | null {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2})$/.exec(key);
  return m ? { date: m[1], hour: Number(m[2]) } : null;
}

/** 두 칸을 꼭짓점으로 하는 사각형 안의 칸 (드래그로 칠하기) */
export function slotRect(s: ScheduleGrid, a: string, b: string): string[] {
  const pa = parseSlotKey(a);
  const pb = parseSlotKey(b);
  if (!pa || !pb) return [];
  const da = s.days.indexOf(pa.date);
  const db = s.days.indexOf(pb.date);
  if (da < 0 || db < 0) return [];
  const [d0, d1] = da <= db ? [da, db] : [db, da];
  const [h0, h1] = pa.hour <= pb.hour ? [pa.hour, pb.hour] : [pb.hour, pa.hour];
  const out: string[] = [];
  for (let d = d0; d <= d1; d += 1) {
    for (let h = Math.max(h0, s.startHour); h <= Math.min(h1, s.endHour - 1); h += 1) out.push(slotKey(s.days[d], h));
  }
  return out;
}

/* ── 겹침 ──────────────────────────────────────────────── */

/** 입력한 사람 (가능한 시간이 없다고 한 사람 포함) — 히트맵 단계의 분모 */
export function respondedUids(responses: readonly ScheduleResponse[], activeUids?: readonly Uid[]): Uid[] {
  const active = activeUids ? new Set(activeUids) : null;
  return responses.filter((r) => (r.none || r.slots.length > 0) && (!active || active.has(r.uid))).map((r) => r.uid);
}

/** 아직 입력하지 않은 팀원 (팀원 순서 유지) */
export function missingUids(memberUids: readonly Uid[], responses: readonly ScheduleResponse[]): Uid[] {
  const done = new Set(respondedUids(responses));
  return memberUids.filter((u) => !done.has(u));
}

/** 칸 → 가능한 사람 (격자 밖 칸 · 지금 팀원이 아닌 사람은 뺀다). 사람 순서는 activeUids 순서 */
export function computeHeat(s: ScheduleGrid, responses: readonly ScheduleResponse[], activeUids?: readonly Uid[]): Map<string, Uid[]> {
  const heat = new Map<string, Uid[]>(gridSlotKeys(s).map((k) => [k, []]));
  const order = activeUids ? new Map(activeUids.map((u, i) => [u, i])) : null;
  const sorted = [...responses]
    .filter((r) => !order || order.has(r.uid))
    .sort((a, b) => (order ? (order.get(a.uid) ?? 0) - (order.get(b.uid) ?? 0) : 0));
  for (const r of sorted) {
    if (r.none) continue;
    for (const key of new Set(r.slots)) heat.get(key)?.push(r.uid);
  }
  return heat;
}

/** 히트맵 단계 0~4: ceil(가능 인원 / 입력한 인원 × 4) (5.2절) */
export function heatLevel(count: number, responded: number): 0 | 1 | 2 | 3 | 4 {
  if (count <= 0 || responded <= 0) return 0;
  return Math.min(4, Math.max(1, Math.ceil((count / responded) * 4))) as 1 | 2 | 3 | 4;
}

/**
 * 범례 칸: 0명부터 total명까지 인원마다 heatLevel로 같은 단계를 계산해, 단계가 같은 이웃은 하나로 묶는다.
 * 2명 팀이면 0 · 1 · 2명 3칸, 5명 이상이면 단계 5칸. 격자와 같은 heatLevel을 써서 색이 어긋나지 않게.
 */
export function heatLegendSteps(total: number): { count: number; level: 0 | 1 | 2 | 3 | 4 }[] {
  const n = Math.max(1, Math.floor(total));
  const steps: { count: number; level: 0 | 1 | 2 | 3 | 4 }[] = [];
  for (let count = 0; count <= n; count += 1) {
    const level = heatLevel(count, n);
    if (steps.length === 0 || steps[steps.length - 1].level !== level) steps.push({ count, level });
  }
  return steps;
}

/* ── 추천 시간 (D3) ───────────────────────────────────── */

export interface SlotBlock {
  date: string;
  startHour: number;
  /** 끝 시각 (포함 안 함): 15~16시 칸이면 17 */
  endHour: number;
  /** 이 구간 내내 가능한 사람 */
  uids: Uid[];
}

const setKey = (uids: readonly Uid[]) => [...uids].sort().join("|");

/**
 * 가장 많이 겹치는 연속 시간. 같은 사람들이 계속 되는 연속 칸을 한 구간으로 묶고,
 * 인원이 많은 순 → 인원이 같으면 더 이른 시간 순으로 `limit`개.
 */
export function bestBlocks(s: ScheduleGrid, heat: ReadonlyMap<string, readonly Uid[]>, limit = 3): SlotBlock[] {
  const blocks: SlotBlock[] = [];
  const hours = gridHours(s);
  for (const date of s.days) {
    let cur: SlotBlock | null = null;
    for (const h of hours) {
      const uids = [...(heat.get(slotKey(date, h)) ?? [])];
      if (cur && uids.length > 0 && setKey(uids) === setKey(cur.uids)) {
        cur.endHour = h + 1;
        continue;
      }
      if (cur) blocks.push(cur);
      cur = uids.length > 0 ? { date, startHour: h, endHour: h + 1, uids } : null;
    }
    if (cur) blocks.push(cur);
  }
  const dayIndex = new Map(s.days.map((d, i) => [d, i]));
  blocks.sort(
    (a, b) =>
      b.uids.length - a.uids.length ||
      (dayIndex.get(a.date) ?? 0) - (dayIndex.get(b.date) ?? 0) ||
      a.startHour - b.startHour,
  );
  return blocks.slice(0, limit);
}

/* ── 표시 ──────────────────────────────────────────────── */

const pad2 = (n: number) => (n < 10 ? `0${n}` : String(n));

/** "2026-12-03" → "12/3 (목)" (격자 머리말 · 추천 카드) */
export function formatDayHeader(dateKey: string): string {
  const ms = kstDateKeyToMs(dateKey);
  if (ms === null) return dateKey;
  const p = kstParts(ms);
  return `${p.month}/${p.day} (${WEEKDAYS[p.weekday]})`;
}

/**
 * 새 일정 기본 제목: 시작 날짜가 속한 달의 몇째 주인지 (월요일 시작 달력 줄 기준).
 * "2026-12-07"(월) → "12월 2주 회의 시간". 날짜를 읽지 못하면 "회의 시간".
 */
export function defaultScheduleTitle(dateKey: string): string {
  const ms = kstDateKeyToMs(dateKey);
  if (ms === null) return "회의 시간";
  const p = kstParts(ms);
  const first = kstDateKeyToMs(`${p.year}-${pad2(p.month)}-01`);
  const offset = first === null ? 0 : (kstParts(first).weekday + 6) % 7; // 1일 앞의 월요일 시작 빈칸 수
  const week = Math.ceil((p.day + offset) / 7);
  return `${p.month}월 ${week}주 회의 시간`;
}

/** 15 → "15:00" */
export function formatHour(hour: number): string {
  return `${pad2(hour)}:00`;
}

/** "12/3 (목) 15:00~17:00" */
export function formatBlock(b: Pick<SlotBlock, "date" | "startHour" | "endHour">): string {
  return `${formatDayHeader(b.date)} ${formatHour(b.startHour)}~${formatHour(b.endHour)}`;
}

/** 칸의 시작 · 끝 시각 (ms) */
export function blockTimes(b: Pick<SlotBlock, "date" | "startHour" | "endHour">): { startMs: number; endMs: number } | null {
  const day = kstDateKeyToMs(b.date);
  if (day === null) return null;
  return { startMs: day + b.startHour * 3_600_000, endMs: day + b.endHour * 3_600_000 };
}

/* ── 칠하기 reducer (6.7절 paintReducer) ──────────────── */

export type PaintMode = "idle" | "painting" | "erasing";

export interface PaintState {
  mode: PaintMode;
  /** 화면에 보이는 내 가능한 시간 (저장 전 포함) */
  draft: ReadonlySet<string>;
  /** 마지막으로 저장된 값 (실패하면 여기로 되돌린다) */
  saved: ReadonlySet<string>;
  /** 드래그 시작 칸 */
  anchor: string | null;
  /** 드래그 시작 때의 draft (사각형으로 칠할 바탕) */
  base: ReadonlySet<string>;
}

export type PaintAction =
  | { type: "POINTER_DOWN"; slot: string }
  /** rect = anchor ~ 지금 칸 사각형 (컴포넌트가 slotRect로 계산) */
  | { type: "POINTER_ENTER"; rect: readonly string[] }
  | { type: "POINTER_UP" }
  | { type: "KEY_TOGGLE"; slot: string }
  /** 서버 값이 바뀜 (칠하는 중이 아닐 때만 반영) */
  | { type: "LOAD"; slots: readonly string[] }
  /** 저장 성공 */
  | { type: "SAVED"; slots: readonly string[] }
  /** 저장 실패 → 마지막 저장 값으로 */
  | { type: "ROLLBACK" };

export function initialPaint(slots: readonly string[] = []): PaintState {
  const s = new Set(slots);
  return { mode: "idle", draft: s, saved: s, anchor: null, base: s };
}

export function paintReducer(state: PaintState, action: PaintAction): PaintState {
  switch (action.type) {
    case "POINTER_DOWN": {
      // 첫 칸이 칠해져 있었으면 지우기 모드
      const erasing = state.draft.has(action.slot);
      const draft = new Set(state.draft);
      if (erasing) draft.delete(action.slot);
      else draft.add(action.slot);
      return { ...state, mode: erasing ? "erasing" : "painting", anchor: action.slot, base: state.draft, draft };
    }
    case "POINTER_ENTER": {
      if (state.mode === "idle") return state;
      const draft = new Set(state.base);
      for (const k of action.rect) {
        if (state.mode === "painting") draft.add(k);
        else draft.delete(k);
      }
      return { ...state, draft };
    }
    case "POINTER_UP":
      return state.mode === "idle" ? state : { ...state, mode: "idle", anchor: null, base: state.draft };
    case "KEY_TOGGLE": {
      const draft = new Set(state.draft);
      if (draft.has(action.slot)) draft.delete(action.slot);
      else draft.add(action.slot);
      return { ...state, draft, base: draft };
    }
    case "LOAD": {
      if (state.mode !== "idle") return state;
      const s = new Set(action.slots);
      return { ...state, draft: s, saved: s, base: s };
    }
    case "SAVED":
      return { ...state, saved: new Set(action.slots) };
    case "ROLLBACK":
      return { ...state, mode: "idle", anchor: null, draft: state.saved, base: state.saved };
  }
}

/** 두 집합이 같은가 (저장할 필요가 있는지) */
export function sameSlots(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size !== b.size) return false;
  for (const k of a) if (!b.has(k)) return false;
  return true;
}

/* ── 입력 마감 기본값 ─────────────────────────────────── */

/**
 * 입력 마감 기본값: max(첫날 전날 23:59, 지금 + 24시간). 밤에 만들어도 몇 시간 만에 마감되지 않게.
 * 마지막 날 밤을 넘지는 않는다. 날짜를 읽지 못하면 지금 + 24시간.
 */
export function defaultScheduleClosesAt(days: readonly string[], now: number): number {
  const first = days.length ? kstDateKeyToMs(days[0]) : null;
  const last = days.length ? kstDateKeyToMs(days[days.length - 1]) : null;
  const dayBefore = first === null ? now : endOfKstDay(first - DAY);
  const base = Math.max(dayBefore, now + DAY);
  return last === null ? base : Math.min(base, endOfKstDay(last));
}
