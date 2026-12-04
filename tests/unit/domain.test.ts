import { describe, expect, it } from "vitest";
import { ERROR_CODES, ApiError, isErrorCode } from "@/domain/errors";
import { formatInviteCode, normalizeInviteCode, INVITE_ALPHABET } from "@/domain/invite";
import { dday, dueAtFromDateKey, formatDate, formatDateTime, isDateKey, kstDateKey } from "@/domain/date";
import { safeNextPath } from "@/domain/safeNext";
import { createTeamBody, httpsUrl, joinInviteBody, updateTeamBody, createVoteBody } from "@/domain/schemas";

const KST = (s: string) => Date.parse(`${s}+09:00`);

describe("date (팀 · 초대 화면)", () => {
  it("날짜 마감은 그날 23:59:59 KST", () => {
    expect(dueAtFromDateKey("2026-12-10")).toBe(KST("2026-12-10T23:59:59.999"));
  });
  it("한국 자정 근처에서도 한국 날짜로 계산", () => {
    expect(kstDateKey(KST("2026-12-01T00:10:00"))).toBe("2026-12-01");
    expect(kstDateKey(KST("2026-11-30T23:59:00"))).toBe("2026-11-30");
  });
  it("D-day: 전 · 당일 · 지남", () => {
    const due = dueAtFromDateKey("2026-12-10") ?? 0;
    expect(dday(due, KST("2026-11-26T14:30:00"))).toMatchObject({ label: "D-14", phase: "before" });
    expect(dday(due, KST("2026-12-10T09:00:00"))).toMatchObject({ label: "D-DAY", phase: "today" });
    expect(dday(due, KST("2026-12-11T00:00:01"))).toMatchObject({ label: "발표 끝", phase: "after" });
  });
  it("표시 형식", () => {
    expect(formatDate(dueAtFromDateKey("2026-12-10") ?? 0)).toBe("12월 10일 (목)");
    expect(formatDateTime(KST("2026-11-29T14:30:00"))).toBe("11월 29일 (일) 14:30");
  });
  it("날짜 문자열 검사", () => {
    expect(isDateKey("2026-02-30")).toBe(false);
    expect(isDateKey("2026-12-05")).toBe(true);
  });
});

describe("초대 코드", () => {
  it("헷갈리는 글자(0 O 1 I)가 없다", () => {
    expect(INVITE_ALPHABET).not.toMatch(/[0O1I]/);
    expect(INVITE_ALPHABET).toHaveLength(32);
  });
  it("소문자 · 하이픈 · 공백을 정리한다", () => {
    expect(normalizeInviteCode(" web3-7kq2 ")).toBe("WEB37KQ2");
    expect(normalizeInviteCode("WEB3-7KQ")).toBeNull();
    expect(normalizeInviteCode("WEB0-7KQ2")).toBeNull();
    expect(formatInviteCode("WEB37KQ2")).toBe("WEB3-7KQ2");
  });
});

describe("safeNextPath (열린 리다이렉트 차단)", () => {
  it("내부 경로만 허용", () => {
    expect(safeNextPath("/teams/t1")).toBe("/teams/t1");
    expect(safeNextPath("//evil.com")).toBe("/teams");
    expect(safeNextPath("https://evil.com")).toBe("/teams");
    expect(safeNextPath("/\\evil.com")).toBe("/teams");
    expect(safeNextPath(null)).toBe("/teams");
  });
});

describe("schemas", () => {
  it("httpsUrl은 javascript: · data: · http: 를 거부", () => {
    expect(httpsUrl.safeParse("javascript:alert(1)").success).toBe(false);
    expect(httpsUrl.safeParse("data:text/html,hi").success).toBe(false);
    expect(httpsUrl.safeParse("http://example.com").success).toBe(false);
    expect(httpsUrl.safeParse("https://drive.google.com/x").success).toBe(true);
  });
  it("팀 만들기: 앞뒤 공백 제거, 공백만 있는 이름 거부", () => {
    const ok = createTeamBody.parse({ name: "  웹프 3조 ", nickname: " 민지 ", dueAt: null });
    expect(ok).toEqual({ name: "웹프 3조", course: "", dueAt: null, nickname: "민지" });
    expect(createTeamBody.safeParse({ name: "   ", nickname: "민지", dueAt: null }).success).toBe(false);
    expect(createTeamBody.safeParse({ name: "가", nickname: "민지", dueAt: null }).success).toBe(false);
    expect(createTeamBody.safeParse({ name: "가".repeat(21), nickname: "민지", dueAt: null }).success).toBe(false);
  });
  it("닉네임 1~10자", () => {
    expect(joinInviteBody.safeParse({ nickname: "" }).success).toBe(false);
    expect(joinInviteBody.safeParse({ nickname: "가".repeat(11) }).success).toBe(false);
  });
  it("팀 수정은 바꿀 값이 하나 이상", () => {
    expect(updateTeamBody.safeParse({}).success).toBe(false);
    expect(updateTeamBody.safeParse({ dueAt: null }).success).toBe(true);
  });
  it("투표 만들기는 kick을 받지 않는다", () => {
    const base = {
      title: "장소",
      options: [{ label: "도서관" }, { label: "카페" }],
      multiple: false,
      anonymous: false,
      allowAddOption: true,
      resultVisibility: "always",
      closesAt: Date.now(),
    };
    expect(createVoteBody.safeParse({ ...base, type: "place" }).success).toBe(true);
    expect(createVoteBody.safeParse({ ...base, type: "kick" }).success).toBe(false);
  });
});

describe("errors", () => {
  it("오류 코드 표와 ApiError", () => {
    expect(ERROR_CODES.INVITE_EXPIRED.status).toBe(410);
    expect(isErrorCode("TEAM_FULL")).toBe(true);
    expect(isErrorCode("NOPE")).toBe(false);
    const e = new ApiError("VALIDATION_FAILED", { fields: { name: "x" } });
    expect(e.status).toBe(422);
    expect(e.message).toBe("입력을 확인해 주세요.");
  });
});
