import { describe, expect, it } from "vitest";
import { finalOf, josa, quoted, withJosa } from "@/domain/josa";

describe("josa (받침 판별)", () => {
  it("한글 받침 유무 · ㄹ 받침", () => {
    expect(josa("와이어프레임", "을/를")).toBe("을");
    expect(josa("경고", "을/를")).toBe("를");
    expect(josa("회의", "이/가")).toBe("가");
    expect(josa("제목", "은/는")).toBe("은");
    expect(josa("이름", "과/와")).toBe("과");
    expect(josa("도서관", "으로/로")).toBe("으로");
    expect(josa("서울", "으로/로")).toBe("로");
    expect(josa("카페", "으로/로")).toBe("로");
    expect(josa("하은", "이에요/예요")).toBe("이에요");
  });

  it("숫자 · 문장부호 · 영문", () => {
    expect(josa("15:00", "으로/로")).toBe("으로");
    expect(josa("발표 자료 3", "이/가")).toBe("이");
    expect(josa("2", "을/를")).toBe("를");
    expect(josa("어디서 할까?", "을/를")).toBe("를");
    expect(josa("Firebase", "을/를")).toBe("를");
    expect(josa("Zoom", "이/가")).toBe("이");
    expect(josa("Excel", "으로/로")).toBe("로");
    expect(finalOf("")).toBe(0);
  });

  it("대문자 약어는 글자 이름으로, 단어는 흔한 읽기로", () => {
    expect(josa("PPT", "을/를")).toBe("를");
    expect(josa("DB", "이/가")).toBe("가");
    expect(josa("MVP", "은/는")).toBe("는");
    expect(josa("URL", "을/를")).toBe("을");
    expect(josa("URL", "으로/로")).toBe("로");
    expect(josa("발표 PPT", "이/가")).toBe("가");
    expect(josa("PM", "이/가")).toBe("이");
    expect(josa("UI", "으로/로")).toBe("로");
    expect(josa("Meeting", "이/가")).toBe("이");
    expect(josa("Meeting", "으로/로")).toBe("으로");
    expect(josa("Google", "을/를")).toBe("을");
    expect(josa("Google", "으로/로")).toBe("로");
    expect(josa("Notion", "이/가")).toBe("이");
  });

  it("단어 · 따옴표와 함께", () => {
    expect(withJosa("팀 이름", "을/를")).toBe("팀 이름을");
    expect(quoted("자료 조사", "이/가")).toBe("“자료 조사”가");
  });
});
