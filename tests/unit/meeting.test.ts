// 회의록 순수 로직 · 메모 충돌 reducer (3.2 E)
import { describe, expect, it } from "vitest";
import { HOUR, kstMs } from "../../src/domain/date";
import {
  attendanceSummary,
  initialNotesState,
  meetingPhase,
  notesReducer,
  parseMeetingForm,
  shortMeetingTitle,
  splitMeetings,
  type NotesState,
} from "../../src/domain/meeting";
import { NOW, U, meetings } from "./fixtures/webp3";

describe("회의 단계 (E1 · E2)", () => {
  const m = { heldAt: kstMs(2026, 11, 20, 16, 0), attendanceLockAt: kstMs(2026, 11, 21, 16, 0) };
  it("시작 전 예정 · 24시간 동안 열림 · 그 뒤 잠김", () => {
    expect(meetingPhase(m, m.heldAt - 1)).toBe("upcoming");
    expect(meetingPhase(m, m.heldAt)).toBe("open");
    expect(meetingPhase(m, m.attendanceLockAt - 1)).toBe("open");
    expect(meetingPhase(m, m.attendanceLockAt)).toBe("locked");
  });
  it("예정은 가까운 순, 지난 회의는 최근 순", () => {
    const future = { ...meetings[0], id: "m5", heldAt: NOW + 7 * 24 * HOUR };
    const { upcoming, past } = splitMeetings([...meetings, future], NOW);
    expect(upcoming.map((x) => x.id)).toEqual(["m5"]);
    expect(past.map((x) => x.id)).toEqual(["m4", "m3", "m2", "m1"]);
  });
  it("참석 요약: 4차 4/5, 도윤 불참", () => {
    const s = attendanceSummary(meetings[3], Object.values(U));
    expect(s.present).toBe(4);
    expect(s.total).toBe(5);
    expect(s.absentUids).toEqual([U.doyun]);
  });
  it("목록용 짧은 제목", () => {
    expect(shortMeetingTitle("4차 회의 · 중간 점검")).toBe("4차");
    expect(shortMeetingTitle("킥오프")).toBe("킥오프");
  });
});

describe("회의 양식", () => {
  it("시각 → 한국 시간 ms, 끝 시각이 시작보다 앞이면 오류", () => {
    const ok = parseMeetingForm({ title: "5차 회의", date: "2026-12-03", startTime: "15:00", endTime: "17:00", place: "" });
    expect(ok.ok && ok.value.heldAt).toBe(kstMs(2026, 12, 3, 15, 0));
    expect(ok.ok && ok.value.endAt).toBe(kstMs(2026, 12, 3, 17, 0));
    const bad = parseMeetingForm({ title: "5차 회의", date: "2026-12-03", startTime: "15:00", endTime: "14:00", place: "" });
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.endTime).toBeTruthy();
    expect(parseMeetingForm({ title: " ", date: "2026-12-03", startTime: "15:00", endTime: "", place: "" }).ok).toBe(false);
  });
});

describe("메모 동시 수정 (notesReducer, E3)", () => {
  const start = () => initialNotesState("· 화면 구현", 1);

  it("고치지 않는 동안에는 남이 저장한 값을 그대로 따른다", () => {
    const s = notesReducer(start(), { type: "REMOTE", notes: "· 화면 구현\n· 발표", version: 2 });
    expect(s).toMatchObject({ status: "clean", draft: "· 화면 구현\n· 발표", baseVersion: 2 });
  });

  it("고치는 중에 남이 저장하면 내 글은 그대로 두고, 저장을 누르면 보내지 않고 충돌", () => {
    let s: NotesState = notesReducer(start(), { type: "EDIT", text: "· 화면 구현 (내 글)" });
    expect(s.status).toBe("dirty");
    s = notesReducer(s, { type: "REMOTE", notes: "· 민지가 먼저", version: 2 });
    expect(s.draft).toBe("· 화면 구현 (내 글)");
    expect(s.baseVersion).toBe(1);
    s = notesReducer(s, { type: "SAVE_START" });
    expect(s.status).toBe("conflict");
    // 최신 내용 불러오기 → 내 글을 버리고 서버 값
    s = notesReducer(s, { type: "LOAD_LATEST" });
    expect(s).toMatchObject({ status: "clean", draft: "· 민지가 먼저", baseVersion: 2, conflictBy: null });
  });

  it("저장 중에 규칙이 거부(남이 먼저 저장)하면 conflict + 누가", () => {
    let s = notesReducer(start(), { type: "EDIT", text: "새 글" });
    s = notesReducer(s, { type: "SAVE_START" });
    expect(s.status).toBe("saving");
    s = notesReducer(s, { type: "SAVE_CONFLICT", by: U.minji });
    expect(s).toMatchObject({ status: "conflict", conflictBy: U.minji, draft: "새 글" });
  });

  it("저장 성공 → clean, 기준 버전 +1 / 실패 → dirty로 돌아가 내용 유지", () => {
    let s = notesReducer(start(), { type: "EDIT", text: "새 글" });
    s = notesReducer(notesReducer(s, { type: "SAVE_START" }), { type: "SAVE_OK", version: 2 });
    expect(s).toMatchObject({ status: "clean", baseNotes: "새 글", baseVersion: 2 });
    // 내 저장이 구독으로 돌아와도 그대로
    s = notesReducer(s, { type: "REMOTE", notes: "새 글", version: 2 });
    expect(s.status).toBe("clean");
    let f = notesReducer(start(), { type: "EDIT", text: "실패할 글" });
    f = notesReducer(notesReducer(f, { type: "SAVE_START" }), { type: "SAVE_ERROR" });
    expect(f).toMatchObject({ status: "dirty", draft: "실패할 글" });
  });

  it("원래 글로 되돌리면 clean, 임시 저장본 되살리기는 서버와 다를 때만", () => {
    let s = notesReducer(start(), { type: "EDIT", text: "x" });
    s = notesReducer(s, { type: "EDIT", text: "· 화면 구현" });
    expect(s.status).toBe("clean");
    expect(notesReducer(start(), { type: "RESTORE_DRAFT", text: "· 화면 구현", baseVersion: 1 }).status).toBe("clean");
    const r = notesReducer(start(), { type: "RESTORE_DRAFT", text: "새로고침 전 글", baseVersion: 1 });
    expect(r).toMatchObject({ status: "dirty", draft: "새로고침 전 글" });
  });
});
