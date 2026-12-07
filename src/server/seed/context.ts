import "server-only";
// 예시 데이터 공통 값 (기획서 4.4절 "공통 예시 데이터"). 할 일 · 투표 · 회의 · 사건 시드 모듈도 이 값을 쓴다.
import type { Firestore } from "firebase-admin/firestore";
import { DAY, KST_OFFSET, kstDateKey, kstDateKeyToMs } from "@/domain/date";

/** 테스트 계정 (비밀번호 모두 SEED_PASSWORD) — 로그인 화면의 "테스트 계정으로 로그인"과 같다 */
export const SEED_USERS = [
  { key: "minji", uid: "u-minji", email: "minji@test.dev", name: "민지" },
  { key: "seojun", uid: "u-seojun", email: "seojun@test.dev", name: "서준" },
  { key: "haeun", uid: "u-haeun", email: "haeun@test.dev", name: "하은" },
  { key: "doyun", uid: "u-doyun", email: "doyun@test.dev", name: "도윤" },
  { key: "me", uid: "u-me", email: "me@test.dev", name: "윤서" },
] as const;

export type SeedUserKey = (typeof SEED_USERS)[number]["key"];
export const SEED_PASSWORD = "moyeo1234";

export const UID: Record<SeedUserKey, string> = {
  minji: "u-minji",
  seojun: "u-seojun",
  haeun: "u-haeun",
  doyun: "u-doyun",
  me: "u-me",
};

/** 팀 문서 ID (원고의 /teams/t1) */
export const TEAM_ID = { web3: "t1", db2: "t2" } as const;

/** 한국 시간 "2026-11-26T14:30" → ms */
export function kst(dateTime: string): number {
  const [date, time = "00:00"] = dateTime.split("T");
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = time.split(":").map(Number);
  return Date.UTC(y, m - 1, d, hh, mm) - KST_OFFSET;
}

/** 예시 속 "오늘" — 2026년 11월 26일 (목) 14:30 */
export const EXAMPLE_NOW = kst("2026-11-26T14:30");

export interface SeedContext {
  db: Firestore;
  /** 지금 = 서버 시각(serverNow). 시연 시계가 켜져 있으면 원고의 "오늘"과 같다.
   *  만료 · 마감처럼 "지금 이후여야 쓸 수 있는" 값만 max(원고 값, now 기준)으로 살려 둔다 — 시연 시계에선 원고 값 그대로 */
  now: number;
  uid: typeof UID;
  teamId: typeof TEAM_ID;
  /** 원고의 한국 시각 → ms. 날짜 이동(shiftDays)이 있으면 그만큼 옮긴 값 */
  kst: typeof kst;
  /** 원고의 날짜 키 "2026-11-25" → 날짜 이동을 적용한 날짜 키 (마감 날짜 · 일정 날짜) */
  day: (dateKey: string) => string;
  /** 예시 데이터를 며칠 뒤로 옮겼나 (에뮬레이터 = 0, 실제 DB 시연 = 실제 오늘 − 원고의 오늘) */
  shiftDays: number;
}

/** 원고의 날짜 키를 n일 옮긴다 */
export function shiftDateKey(dateKey: string, days: number): string {
  if (days === 0) return dateKey;
  const start = kstDateKeyToMs(dateKey);
  if (start === null) throw new Error(`잘못된 날짜 ${dateKey}`);
  return kstDateKey(start + days * DAY);
}

/**
 * 실제 DB 시연용 날짜 이동: 원고의 "오늘 14:30"이 `now` 이전 중 가장 가까운 같은 시각이 되도록 하는 일수.
 * 하루 단위로만 옮겨 날짜 마감(그날 23:59:59) · 일정 칸 · "오늘 14:02" 같은 시각 표기가 원고 그대로 남는다.
 */
export function shiftDaysFor(now: number): number {
  return Math.max(0, Math.floor((now - EXAMPLE_NOW) / DAY));
}

export function makeSeedContext(db: Firestore, now: number, shiftDays = 0): SeedContext {
  const offset = shiftDays * DAY;
  return {
    db,
    now,
    uid: UID,
    teamId: TEAM_ID,
    kst: (dateTime: string) => kst(dateTime) + offset,
    day: (dateKey: string) => shiftDateKey(dateKey, shiftDays),
    shiftDays,
  };
}

/** 각 시드 모듈의 모양: src/server/seed/<이름>.ts 에서 `export async function seed(ctx)` */
export type SeedModule = { seed: (ctx: SeedContext) => Promise<Record<string, number> | void> };
