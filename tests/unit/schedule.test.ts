// 일정 계산 · 칠하기 reducer · 투표 만들기 양식 reducer (9.5 ① · ④ paintReducer 드래그 흐름)
import { describe, expect, it } from "vitest";
import {
  bestBlocks,
  defaultScheduleClosesAt,
  defaultScheduleTitle,
  computeHeat,
  formatBlock,
  formatDayHeader,
  gridSlotKeys,
  heatLegendSteps,
  heatLevel,
  initialPaint,
  missingUids,
  paintReducer,
  respondedUids,
  sameSlots,
  slotRect,
  type PaintState,
} from "@/domain/schedule";
import { DAY, HOUR } from "@/domain/date";
import type { ScheduleResponse } from "@/domain/types";
import { initialVoteForm, validateVoteForm, voteFormReducer, voteFormToBody } from "@/domain/voteForm";

const DAYS = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];
const S = { days: DAYS, startHour: 10, endHour: 20 };
const r = (uid: string, slots: string[], none = false): ScheduleResponse => ({ uid, slots, none, updatedAt: 0 });

// 원고 4.4 화면 4의 분포
const RESPONSES = [
  r("minji", ["2026-12-03T15", "2026-12-03T16", "2026-12-01T13", "2026-12-01T14", "2026-11-30T10", "2026-11-30T11"]),
  r("seojun", ["2026-12-03T15", "2026-12-03T16", "2026-12-02T18", "2026-11-30T10", "2026-11-30T11", "2026-12-05T14", "2026-12-05T15", "2026-12-05T16"]),
  r("haeun", ["2026-12-03T15", "2026-12-03T16", "2026-12-01T13", "2026-12-01T14", "2026-12-02T18", "2026-12-04T15", "2026-12-04T16"]),
  r("me", ["2026-12-03T15", "2026-12-03T16", "2026-12-01T13", "2026-12-01T14", "2026-12-02T18", "2026-12-04T15", "2026-12-04T16"]),
];
const MEMBERS = ["minji", "seojun", "haeun", "doyun", "me"];

describe("일정 겹침 · 추천", () => {
  it("격자: 7일 × 10칸", () => {
    expect(gridSlotKeys(S)).toHaveLength(70);
    expect(formatDayHeader("2026-12-03")).toBe("12/3 (목)");
  });
  it("겹침 인원 · 미입력자", () => {
    const heat = computeHeat(S, RESPONSES, MEMBERS);
    expect(heat.get("2026-12-03T15")).toEqual(["minji", "seojun", "haeun", "me"]);
    expect(heat.get("2026-12-01T13")).toHaveLength(3);
    expect(heat.get("2026-12-05T14")).toEqual(["seojun"]);
    expect(heat.get("2026-12-06T12")).toEqual([]);
    expect(missingUids(MEMBERS, RESPONSES)).toEqual(["doyun"]);
    expect(respondedUids([...RESPONSES, r("doyun", [], true)])).toHaveLength(5);
  });
  it("격자 밖 칸 · 팀원이 아닌 사람은 세지 않는다", () => {
    const heat = computeHeat(S, [r("minji", ["2026-12-03T08", "2026-12-07T15"]), r("ghost", ["2026-12-03T15"])], MEMBERS);
    expect([...heat.values()].every((u) => u.length === 0)).toBe(true);
  });
  it("히트맵 단계: ceil(가능 / 입력 × 4)", () => {
    expect([0, 1, 2, 3, 4].map((n) => heatLevel(n, 4))).toEqual([0, 1, 2, 3, 4]);
    expect(heatLevel(1, 5)).toBe(1);
    expect(heatLevel(3, 5)).toBe(3);
    expect(heatLevel(2, 0)).toBe(0);
  });
  it("추천: 인원 많은 순 → 같으면 이른 시간, 같은 사람이 이어지는 칸은 한 구간", () => {
    const best = bestBlocks(S, computeHeat(S, RESPONSES, MEMBERS));
    expect(best.map(formatBlock)).toEqual(["12/3 (목) 15:00~17:00", "12/1 (화) 13:00~15:00", "12/2 (수) 18:00~19:00"]);
    expect(best[0].uids).toEqual(["minji", "seojun", "haeun", "me"]);
  });
  it("아무도 입력하지 않으면 추천 없음", () => {
    expect(bestBlocks(S, computeHeat(S, [], MEMBERS))).toEqual([]);
  });
  it("사각형 칸 (드래그)", () => {
    expect(slotRect(S, "2026-12-01T13", "2026-11-30T12").sort()).toEqual(
      ["2026-11-30T12", "2026-11-30T13", "2026-12-01T12", "2026-12-01T13"].sort(),
    );
  });
});

describe("paintReducer (드래그 흐름)", () => {
  const enter = (s: PaintState, a: string, b: string) => paintReducer(s, { type: "POINTER_ENTER", rect: slotRect(S, a, b) });

  it("빈 칸에서 시작하면 칠하기, 드래그한 사각형이 칠해지고 손을 떼면 idle", () => {
    let s = initialPaint();
    s = paintReducer(s, { type: "POINTER_DOWN", slot: "2026-12-03T15" });
    expect(s.mode).toBe("painting");
    s = enter(s, "2026-12-03T15", "2026-12-04T16");
    expect(s.draft.size).toBe(4);
    s = enter(s, "2026-12-03T15", "2026-12-03T16"); // 되돌아오면 줄어든다
    expect([...s.draft].sort()).toEqual(["2026-12-03T15", "2026-12-03T16"]);
    s = paintReducer(s, { type: "POINTER_UP" });
    expect(s.mode).toBe("idle");
    expect(sameSlots(s.draft, s.saved)).toBe(false); // 저장할 게 있다
  });
  it("칠해진 칸에서 시작하면 지우기", () => {
    let s = initialPaint(["2026-12-03T15", "2026-12-03T16", "2026-12-03T17"]);
    s = paintReducer(s, { type: "POINTER_DOWN", slot: "2026-12-03T16" });
    expect(s.mode).toBe("erasing");
    s = enter(s, "2026-12-03T16", "2026-12-03T17");
    expect([...s.draft]).toEqual(["2026-12-03T15"]);
  });
  it("저장 성공 → saved 갱신 / 실패 → ROLLBACK으로 마지막 저장 값", () => {
    let s = initialPaint(["2026-12-03T15"]);
    s = paintReducer(s, { type: "KEY_TOGGLE", slot: "2026-12-03T16" });
    expect(s.draft.size).toBe(2);
    s = paintReducer(s, { type: "ROLLBACK" });
    expect([...s.draft]).toEqual(["2026-12-03T15"]);
    s = paintReducer(s, { type: "KEY_TOGGLE", slot: "2026-12-03T15" });
    s = paintReducer(s, { type: "SAVED", slots: [] });
    expect(sameSlots(s.draft, s.saved)).toBe(true);
  });
  it("칠하는 중에는 서버 값(LOAD)으로 덮지 않는다", () => {
    let s = paintReducer(initialPaint(), { type: "POINTER_DOWN", slot: "2026-12-03T15" });
    s = paintReducer(s, { type: "LOAD", slots: ["2026-12-01T10"] });
    expect([...s.draft]).toEqual(["2026-12-03T15"]);
    s = paintReducer(paintReducer(s, { type: "POINTER_UP" }), { type: "LOAD", slots: ["2026-12-01T10"] });
    expect([...s.draft]).toEqual(["2026-12-01T10"]);
  });
});

describe("voteFormReducer", () => {
  it("종류를 바꾸면 기본값이 바뀐다 (역할: 후보 추가 불가)", () => {
    let s = initialVoteForm("agenda");
    expect(s.allowAddOption).toBe(true);
    s = voteFormReducer(s, { type: "SET_TYPE", voteType: "role" });
    expect(s).toMatchObject({ type: "role", allowAddOption: false, anonymous: false, multiple: false });
  });
  it("선택지 추가 · 삭제는 2~10개 안에서", () => {
    let s = initialVoteForm("agenda");
    s = voteFormReducer(s, { type: "REMOVE_OPTION", key: s.options[0].key });
    expect(s.options).toHaveLength(2);
    for (let i = 0; i < 12; i += 1) s = voteFormReducer(s, { type: "ADD_OPTION" });
    expect(s.options).toHaveLength(10);
    expect(new Set(s.options.map((o) => o.key)).size).toBe(10);
  });
  it("검증: 빈 제목 · 빈 선택지 · 같은 선택지 · https 아닌 주소 → 필드별 문구", () => {
    let s = initialVoteForm("place");
    s = voteFormReducer(s, { type: "EDIT_OPTION", key: s.options[0].key, field: "label", value: "도서관" });
    s = voteFormReducer(s, { type: "EDIT_OPTION", key: s.options[1].key, field: "label", value: " 도서관 " });
    s = voteFormReducer(s, { type: "EDIT_OPTION", key: s.options[0].key, field: "url", value: "http://map" });
    const e = validateVoteForm(s);
    expect(Object.keys(e).sort()).toEqual(["options.0.url", "options.1.label", "title"]);
    s = voteFormReducer(s, { type: "VALIDATE" });
    s = voteFormReducer(s, { type: "SET_FIELD", field: "title", value: "어디서 할까?" });
    expect(s.errors.title).toBeUndefined();
  });
  it("요청 본문: 공백 정리, 빈 주소는 null, 마감 = 지금 + 기간", () => {
    let s = initialVoteForm("agenda");
    s = voteFormReducer(s, { type: "SET_FIELD", field: "title", value: " 시연 영상은 누가 녹화할까? " });
    s = voteFormReducer(s, { type: "EDIT_OPTION", key: s.options[0].key, field: "label", value: "서준" });
    s = voteFormReducer(s, { type: "EDIT_OPTION", key: s.options[1].key, field: "label", value: "나" });
    const body = voteFormToBody(s, 1_000);
    expect(body).toMatchObject({ title: "시연 영상은 누가 녹화할까?", closesAt: 1_000 + DAY });
    expect(body.options).toEqual([
      { label: "서준", note: "", url: null },
      { label: "나", note: "", url: null },
    ]);
    s = voteFormReducer(s, { type: "SET_FIELD", field: "durationMs", value: HOUR });
    expect(voteFormToBody(s, 0).closesAt).toBeGreaterThan(HOUR);
  });
});

describe("입력 마감 기본값 (QA: 밤에 만들면 몇 시간 만에 마감)", () => {
  // 2026-12-05 23:00 KST, 다음 날부터 7일
  const now = Date.UTC(2026, 11, 5, 14, 0);
  const days = ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"];
  it("첫날 전날 23:59가 1시간도 안 남았으면 지금 + 24시간", () => {
    expect(defaultScheduleClosesAt(days, now)).toBe(now + 24 * 3_600_000);
  });
  it("첫날이 멀면 첫날 전날 23:59", () => {
    const later = ["2026-12-10", "2026-12-11", "2026-12-12", "2026-12-13", "2026-12-14", "2026-12-15", "2026-12-16"];
    expect(defaultScheduleClosesAt(later, now)).toBe(Date.UTC(2026, 11, 9, 14, 59, 59, 999));
  });
});

describe("일정 표시 도우미", () => {
  it("범례 칸은 인원 수에 맞게, 격자와 같은 heatLevel 단계", () => {
    expect(heatLegendSteps(2)).toEqual([
      { count: 0, level: 0 },
      { count: 1, level: 2 },
      { count: 2, level: 4 },
    ]);
    expect(heatLegendSteps(1)).toEqual([
      { count: 0, level: 0 },
      { count: 1, level: 4 },
    ]);
    expect(heatLegendSteps(4).map((s) => s.level)).toEqual([0, 1, 2, 3, 4]);
    // 5명: 4 · 5명이 같은 단계라 하나로 묶여 5칸
    expect(heatLegendSteps(5)).toHaveLength(5);
    expect(heatLegendSteps(5).at(-1)).toEqual({ count: 4, level: 4 });
    expect(heatLegendSteps(0)).toHaveLength(2);
  });

  it("새 일정 기본 제목: 월요일 시작 달력 기준 몇째 주", () => {
    // 2026-12-01은 화요일
    expect(defaultScheduleTitle("2026-12-01")).toBe("12월 1주 회의 시간");
    expect(defaultScheduleTitle("2026-12-06")).toBe("12월 1주 회의 시간");
    expect(defaultScheduleTitle("2026-12-07")).toBe("12월 2주 회의 시간");
    expect(defaultScheduleTitle("2026-12-31")).toBe("12월 5주 회의 시간");
    // 2026-11-01은 일요일: 1일만 1주, 2일(월)부터 2주
    expect(defaultScheduleTitle("2026-11-01")).toBe("11월 1주 회의 시간");
    expect(defaultScheduleTitle("2026-11-02")).toBe("11월 2주 회의 시간");
    expect(defaultScheduleTitle("잘못된 날짜")).toBe("회의 시간");
  });
});
