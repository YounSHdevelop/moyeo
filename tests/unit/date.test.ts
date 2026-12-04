import { describe, expect, it } from "vitest";
import {
  DAY,
  HOUR,
  dDayLabel,
  daysUntil,
  dueAtFromDateKey,
  dueBadgeLabel,
  endOfKstDay,
  formatDate,
  formatDateTime,
  formatDeadline,
  formatDuration,
  formatRelativeDateTime,
  formatRemaining,
  formatShortDate,
  isOverdue,
  kstDateKey,
  kstDateKeyToMs,
  kstDateKeysFrom,
  kstMs,
  overdueDays,
  slotKey,
  slotKeyToMs,
  startOfKstDay,
} from "../../src/domain/date";
import { NOW, team } from "./fixtures/webp3";

describe("한국 시간 변환", () => {
  it("UTC 15:00은 한국 다음 날 00:00이다 (자정 근처, 9.1 #32)", () => {
    const utc = Date.UTC(2026, 10, 25, 15, 0); // 2026-11-25 15:00Z
    expect(kstDateKey(utc)).toBe("2026-11-26");
    expect(kstDateKey(utc - 1)).toBe("2026-11-25");
  });

  it("그날 23:59:59 KST가 날짜 마감 저장값이다", () => {
    const end = endOfKstDay(NOW);
    expect(end).toBe(kstMs(2026, 11, 26, 23, 59) + 59_999);
    expect(kstDateKey(end)).toBe("2026-11-26");
    expect(kstDateKey(end + 1)).toBe("2026-11-27");
    expect(startOfKstDay(NOW)).toBe(kstMs(2026, 11, 26));
    expect(dueAtFromDateKey("2026-11-26")).toBe(end);
  });

  it("없는 날짜 · 잘못된 형식은 null", () => {
    expect(kstDateKeyToMs("2026-02-30")).toBeNull();
    expect(kstDateKeyToMs("2026-1-5")).toBeNull();
    expect(dueAtFromDateKey("abc")).toBeNull();
  });

  it("일정 칸 키", () => {
    expect(slotKey("2026-12-03", 9)).toBe("2026-12-03T09");
    expect(slotKeyToMs("2026-12-03T15")).toBe(kstMs(2026, 12, 3, 15));
    expect(slotKeyToMs("2026-12-03T24")).toBeNull();
    expect(kstDateKeysFrom(kstMs(2026, 11, 30, 10), 7)).toEqual([
      "2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06",
    ]);
  });
});

describe("D-day (4.4 예시: 11/26 14:30 기준)", () => {
  it("발표일 12/10은 D-14", () => {
    expect(daysUntil(team.dueAt as number, NOW)).toBe(14);
    expect(dDayLabel(team.dueAt as number, NOW)).toBe("D-14");
  });

  it("당일은 D-DAY, 지나면 D+n", () => {
    expect(dDayLabel(endOfKstDay(NOW), NOW)).toBe("D-DAY");
    expect(dDayLabel(endOfKstDay(NOW) - DAY, NOW)).toBe("D+1");
  });

  it("카드 배지: D-1 · D-9 · 기한 1일 지남 · 기한 3일 지남", () => {
    expect(dueBadgeLabel(dueAtFromDateKey("2026-11-27"), NOW)).toBe("D-1");
    expect(dueBadgeLabel(dueAtFromDateKey("2026-12-05"), NOW)).toBe("D-9");
    expect(dueBadgeLabel(dueAtFromDateKey("2026-11-25"), NOW)).toBe("기한 1일 지남");
    expect(dueBadgeLabel(dueAtFromDateKey("2026-11-23"), NOW)).toBe("기한 3일 지남");
    expect(dueBadgeLabel(null, NOW)).toBeNull();
  });

  it("마감 시각 자체는 아직 기한 안, 1ms 뒤부터 지남", () => {
    const d = dueAtFromDateKey("2026-11-26") as number;
    expect(isOverdue(d, d)).toBe(false);
    expect(overdueDays(d, d)).toBe(0);
    expect(isOverdue(d, d + 1)).toBe(true);
    expect(overdueDays(d, d + 1)).toBe(1);
    expect(overdueDays(null, NOW)).toBe(0);
  });
});

describe("표시 형식", () => {
  it("11월 26일 (목) 14:30", () => {
    expect(formatDateTime(NOW)).toBe("11월 26일 (목) 14:30");
    expect(formatDate(team.dueAt as number)).toBe("12월 10일 (목)");
  });

  it("11/25 (수)", () => {
    expect(formatShortDate(dueAtFromDateKey("2026-11-25") as number)).toBe("11/25 (수)");
    expect(formatShortDate(dueAtFromDateKey("2026-12-05") as number)).toBe("12/5 (토)");
  });

  it("오늘 · 어제 · 그 전", () => {
    expect(formatRelativeDateTime(kstMs(2026, 11, 26, 14, 2), NOW)).toBe("오늘 14:02");
    expect(formatRelativeDateTime(kstMs(2026, 11, 25, 22, 15), NOW)).toBe("어제 22:15");
    expect(formatRelativeDateTime(kstMs(2026, 11, 24, 9, 0), NOW)).toBe("11/24 (화) 09:00");
  });

  it("마감 문구: 오늘 18:00 마감 / 11월 29일 (일) 마감", () => {
    expect(formatDeadline(kstMs(2026, 11, 26, 18, 0), NOW)).toBe("오늘 18:00 마감");
    expect(formatDeadline(dueAtFromDateKey("2026-11-29") as number, NOW)).toBe("11월 29일 (일) 마감");
  });

  it("남은 시간: 소명 기한까지 2일 9시간", () => {
    expect(formatRemaining(dueAtFromDateKey("2026-11-28") as number, NOW)).toBe("2일 9시간 남음");
    expect(formatDuration(5 * HOUR + 20 * 60_000)).toBe("5시간 20분");
    expect(formatDuration(2 * DAY)).toBe("2일");
    expect(formatDuration(-5)).toBe("0분");
  });
});
