// 역할분담 순수 로직 · 할 일 양식 reducer (3.2 C)
import { describe, expect, it } from "vitest";
import { dueAtFromDateKey } from "../../src/domain/date";
import {
  describeTaskLog,
  dueBadge,
  dueError,
  filterToSearch,
  groupByStatus,
  initialTaskForm,
  linkKindFromUrl,
  matchesFilter,
  myTasks,
  orderAt,
  taskFormReducer,
  taskFormVerdict,
  validateLink,
  archiveBlockReason,
  completeBlockReason,
} from "../../src/domain/task";
import { NOW, U, tasks } from "./fixtures/webp3";

const due = (k: string) => dueAtFromDateKey(k) as number;

describe("열 · 순서", () => {
  it("예시 13개: 할 일 3 · 진행 중 4 · 완료 6", () => {
    const g = groupByStatus(tasks);
    expect([g.todo.length, g.doing.length, g.done.length]).toEqual([3, 4, 6]);
  });

  it("보관한 카드는 열에서 빠진다", () => {
    const g = groupByStatus(tasks.map((t) => (t.id === "k1" ? { ...t, archived: true } : t)));
    expect(g.todo.map((t) => t.id)).not.toContain("k1");
  });

  it("orderAt: 빈 열 · 맨 앞 · 맨 뒤 · 사이(중간값)", () => {
    expect(orderAt([], 0)).toBe(1024);
    const col = [{ order: 1000 }, { order: 2000 }];
    expect(orderAt(col, 0)).toBe(1000 - 1024);
    expect(orderAt(col, 2)).toBe(2000 + 1024);
    expect(orderAt(col, 1)).toBe(1500);
  });
});

describe("검색 · 필터 (C8)", () => {
  const t = { title: "발표 대본 초안", assigneeUid: U.doyun };
  it("제목 검색 · 담당자 · 나 · 담당 없음", () => {
    expect(matchesFilter(t, { q: "대본", assignee: "" }, U.me)).toBe(true);
    expect(matchesFilter(t, { q: "디자인", assignee: "" }, U.me)).toBe(false);
    expect(matchesFilter(t, { q: "", assignee: U.doyun }, U.me)).toBe(true);
    expect(matchesFilter(t, { q: "", assignee: "me" }, U.me)).toBe(false);
    expect(matchesFilter(t, { q: "", assignee: "me" }, U.doyun)).toBe(true);
    expect(matchesFilter({ title: "x", assigneeUid: null }, { q: "", assignee: "none" }, U.me)).toBe(true);
  });
  it("주소 쿼리는 빈 값을 뺀다", () => {
    expect(filterToSearch({ q: " 대본 ", assignee: "me" })).toBe("?q=%EB%8C%80%EB%B3%B8&assignee=me");
    expect(filterToSearch({ q: "", assignee: "" })).toBe("");
  });
});

describe("배지 (4.4 화면 3 예시)", () => {
  const byId = (id: string) => tasks.find((t) => t.id === id)!;
  it("D-9 회색 · D-1 주황 테두리 · 기한 지남 주황 채움 · 완료는 없음", () => {
    expect(dueBadge(byId("k2"), NOW)).toEqual({ tone: "neutral", label: "D-9" });
    expect(dueBadge(byId("k4"), NOW)).toEqual({ tone: "soon", label: "D-1" });
    expect(dueBadge(byId("k1"), NOW)).toEqual({ tone: "overdue", label: "마감 1일 지남" });
    expect(dueBadge(byId("k6"), NOW)).toEqual({ tone: "overdue", label: "마감 3일 지남" });
    expect(dueBadge(byId("k8"), NOW)).toBeNull();
  });
});

describe("내 할 일 (B3): 수락 대기 먼저, 마감 가까운 순, 완료는 뒤", () => {
  it("나: 로그인 화면 구현(D-1) → 발표 자료 3~5쪽 → 요구사항 정리(완료)", () => {
    expect(myTasks(tasks, U.me).map((t) => t.title)).toEqual(["로그인 화면 구현", "발표 자료 3~5쪽", "요구사항 정리"]);
  });
  it("도윤: 수락 대기인 발표 대본 초안이 맨 위", () => {
    expect(myTasks(tasks, U.doyun).map((t) => t.id)).toEqual(["k1", "k6"]);
  });
});

describe("마감 권한 (C4 · 2차 검수 N4: 남의 카드는 담당자 · 팀장만, 팀장도 늦추기만)", () => {
  const accepted = { assigneeUid: U.doyun, acceptance: "accepted" as const, dueAt: due("2026-11-30"), status: "doing" as const, caseLock: null };
  const at = due("2026-11-27") - 3_600_000; // 마감 전
  it("팀장: 앞당기기 불가, 늦추기 · 없애기 가능", () => {
    expect(dueError(accepted, U.minji, due("2026-11-28"), at, false, U.minji)).not.toBeNull();
    expect(dueError(accepted, U.minji, due("2026-12-02"), at, false, U.minji)).toBeNull();
    expect(dueError(accepted, U.minji, null, at, false, U.minji)).toBeNull();
  });
  it("팀장 아닌 팀원은 남의 카드 마감을 늦추지도 못한다", () => {
    expect(dueError(accepted, U.haeun, due("2026-12-02"), at, false, U.minji)).not.toBeNull();
    expect(dueError({ ...accepted, acceptance: "pending" as const }, U.haeun, due("2026-12-02"), at, false, U.minji)).not.toBeNull();
  });
  it("담당자 본인 · 담당 없는 카드는 자유", () => {
    expect(dueError(accepted, U.doyun, due("2026-11-28"), at, false, U.minji)).toBeNull();
    expect(dueError({ ...accepted, assigneeUid: null, acceptance: "none" as const, dueAt: null }, U.me, due("2026-11-28"), at, false, U.minji)).toBeNull();
  });
  it("담당자가 있는데 마감이 없으면 팀장도 새로 정할 수 없다", () => {
    expect(dueError({ ...accepted, dueAt: null }, U.minji, due("2026-12-01"), at, false, U.minji)).not.toBeNull();
  });
  it("이미 지난 마감: 담당자 본인 불가, 팀장만 사유와 함께", () => {
    const late = due("2026-12-01") + 3_600_000;
    expect(dueError(accepted, U.doyun, due("2026-12-03"), late, false, U.minji)).toContain("직접 미룰 수 없어요");
    expect(dueError(accepted, U.haeun, due("2026-12-03"), late, false, U.minji)).toContain("팀장만");
    expect(dueError(accepted, U.minji, due("2026-12-03"), late, false, U.minji, null)).toContain("이유");
    expect(dueError(accepted, U.minji, due("2026-12-03"), late, false, U.minji, "입원")).toBeNull();
  });
  it("사건 근거 카드는 누구도 못 바꾼다", () => {
    expect(dueError(accepted, U.minji, due("2026-12-03"), at, true, U.minji)).not.toBeNull();
  });
});

describe("보관 · 완료 제한 (C9 · 사건 근거)", () => {
  const base = { createdBy: U.minji, assigneeUid: U.doyun, caseLock: null };
  it("만든 사람 · 담당자만 보관", () => {
    expect(archiveBlockReason(base, U.minji)).toBeNull();
    expect(archiveBlockReason(base, U.doyun)).toBeNull();
    expect(archiveBlockReason(base, U.haeun)).not.toBeNull();
  });
  it("사건 근거 카드는 보관 불가, 링크 없이 완료 불가", () => {
    expect(archiveBlockReason({ ...base, caseLock: "c1" }, U.minji)).toContain("경고가 끝날 때까지");
    expect(completeBlockReason({ caseLock: "c1", links: [] })).not.toBeNull();
    expect(completeBlockReason({ caseLock: "c1", links: [{ url: "https://x" } as never] })).toBeNull();
  });
});

describe("링크 (C6)", () => {
  it("https만 · 중복 거부 · 10개 제한", () => {
    expect(validateLink({ url: "javascript:alert(1)", title: "x" }, []).ok).toBe(false);
    expect(validateLink({ url: "http://example.com", title: "x" }, []).ok).toBe(false);
    expect(validateLink({ url: "https://example.com/a", title: "" }, []).ok).toBe(false);
    expect(validateLink({ url: "https://example.com/a", title: "자료" }, []).ok).toBe(true);
    const dup = validateLink({ url: "https://EXAMPLE.com/a/", title: "자료" }, [{ url: "https://example.com/a" }]);
    expect(dup.ok).toBe(false);
    const many = Array.from({ length: 10 }, (_, i) => ({ url: `https://e.com/${i}` }));
    expect(validateLink({ url: "https://e.com/x", title: "자료" }, many).ok).toBe(false);
  });
  it("도메인으로 종류", () => {
    expect(linkKindFromUrl("https://docs.google.com/presentation/d/x")).toBe("gslides");
    expect(linkKindFromUrl("https://docs.google.com/spreadsheets/d/x")).toBe("gsheets");
    expect(linkKindFromUrl("https://docs.google.com/document/d/x")).toBe("gdocs");
    expect(linkKindFromUrl("https://drive.google.com/file/x")).toBe("gdrive");
    expect(linkKindFromUrl("https://www.figma.com/design/x")).toBe("figma");
    expect(linkKindFromUrl("https://github.com/a/b")).toBe("github");
    expect(linkKindFromUrl("https://team.notion.site/x")).toBe("notion");
    expect(linkKindFromUrl("https://youtu.be/x")).toBe("youtube");
    expect(linkKindFromUrl("https://example.com")).toBe("other");
  });
});

describe("기록 문구", () => {
  const name = (u: string | null | undefined) => ({ [U.minji]: "민지", [U.haeun]: "하은" })[u ?? ""] ?? "?";
  it("만들고 배정 · 수락 · 옮김 · 완료 · 링크 2개", () => {
    const log = (type: string, actorUid: string, data = {}) => ({ type, actorUid, data, targetLabel: "발표 자료 디자인" }) as never;
    expect(describeTaskLog(log("task.create", U.minji, { assigneeUid: U.haeun }), name)).toBe("민지님이 만들고 하은님에게 배정했어요");
    expect(describeTaskLog(log("task.accept", U.haeun), name)).toBe("하은님이 수락했어요");
    expect(describeTaskLog(log("task.status", U.haeun, { from: "todo", to: "doing" }), name)).toBe("하은님이 진행 중으로 옮겼어요");
    expect(describeTaskLog(log("task.status", U.haeun, { from: "doing", to: "done" }), name, true)).toBe('하은님이 “발표 자료 디자인”을 완료했어요');
    expect(describeTaskLog(log("task.link_add", U.haeun, { count: 2 }), name, true)).toBe('하은님이 “발표 자료 디자인”에 링크 2개를 올렸어요');
  });
});

describe("할 일 만들기 양식 (taskFormReducer)", () => {
  const today = "2026-11-26";
  it("제목이 비면 invalid + 오류 문구", () => {
    let s = initialTaskForm();
    expect(taskFormVerdict(s, today)).toBe("invalid");
    s = taskFormReducer(s, { type: "VALIDATE", todayKey: today });
    expect(s.errors.title).toBeTruthy();
    expect(s.touched).toBe(true);
    // 검사 뒤에는 입력마다 다시 검사
    s = taskFormReducer(s, { type: "SET_FIELD", field: "title", value: "자료 조사" });
    expect(s.errors.title).toBeUndefined();
    expect(taskFormVerdict(s, today)).toBe("ok");
  });
  it("61자 제목 · 공백만 있는 제목은 거부", () => {
    expect(taskFormVerdict({ ...initialTaskForm(), title: "가".repeat(61) }, today)).toBe("invalid");
    expect(taskFormVerdict({ ...initialTaskForm(), title: "   " }, today)).toBe("invalid");
  });
  it("과거 마감은 확인을 거쳐야 저장, 날짜를 바꾸면 다시 물음", () => {
    let s = initialTaskForm({ title: "회의록 정리", dueDate: "2026-11-20" });
    expect(taskFormVerdict(s, today)).toBe("confirm");
    s = taskFormReducer(s, { type: "VALIDATE", todayKey: today });
    expect(s.askPastDue).toBe(true);
    s = taskFormReducer(s, { type: "CONFIRM_PAST_DUE" });
    expect(s.askPastDue).toBe(false);
    expect(taskFormVerdict(s, today)).toBe("ok");
    s = taskFormReducer(s, { type: "SET_FIELD", field: "dueDate", value: "2026-11-21" });
    expect(taskFormVerdict(s, today)).toBe("confirm");
    s = taskFormReducer(s, { type: "CANCEL_PAST_DUE" });
    expect(s.askPastDue).toBe(false);
  });
  it("RESET은 처음 값으로", () => {
    const s = taskFormReducer({ ...initialTaskForm(), title: "x", touched: true }, { type: "RESET", initial: { title: "발표 대본" } });
    expect(s).toEqual(initialTaskForm({ title: "발표 대본" }));
  });
});

describe("보안 리뷰 C2 · H2: 서버 권한 판정", () => {
  const base = {
    status: "doing" as const, assigneeUid: "u1", acceptance: "accepted" as const, caseLock: null, links: [], archived: false,
    dueAt: 1_000, createdBy: "u9",
  };
  it("상태: 확정 담당은 본인만, 완료 취소는 완료한 사람 + 사유, 근거 카드 완료는 링크 필요", async () => {
    const { moveError, PERMISSION_TEXT } = await import("../../src/domain/task");
    expect(moveError(base, "u2", "done", undefined)).toBe(PERMISSION_TEXT.moveCommitted);
    expect(moveError(base, "u1", "done", undefined)).toBeNull();
    expect(moveError({ ...base, assigneeUid: null, acceptance: "none" }, "u2", "done", undefined)).toBeNull();
    const done = { ...base, status: "done" as const, completedBy: "u1" };
    expect(moveError(done, "u2", "doing", "이유")).toBe(PERMISSION_TEXT.reopenOwner);
    expect(moveError(done, "u1", "doing", "")).toBe(PERMISSION_TEXT.reopenReason);
    expect(moveError(done, "u1", "doing", "표가 빠졌어요")).toBeNull();
    expect(moveError({ ...base, caseLock: "c1" }, "u1", "done", undefined)).toBe(PERMISSION_TEXT.completeNeedsLink);
  });
  it("마감 · 담당 · 보관: 이미 지난 내 마감은 미루기 · 내려놓기 · 보관 불가, 근거 카드는 누구도 못 바꿈", async () => {
    const { dueError, assignError, archiveError, PERMISSION_TEXT } = await import("../../src/domain/task");
    const now = 5_000;
    expect(dueError(base, "u1", 9_000, now)).toBe(PERMISSION_TEXT.duePastOwn);
    expect(dueError({ ...base, dueAt: 9_000 }, "u1", 8_000, now)).toBeNull();
    expect(dueError({ ...base, dueAt: 9_000 }, "u2", 10_000, now, true)).toBe(PERMISSION_TEXT.dueLocked);
    expect(assignError(base, "u1", null, now)).toBe(PERMISSION_TEXT.assignPastDue);
    expect(assignError({ ...base, status: "done" }, "u1", "u2", now)).toBe(PERMISSION_TEXT.assignDone);
    expect(archiveError({ ...base, createdBy: "u1" }, "u1", now)).toBe(PERMISSION_TEXT.archivePastDue);
  });
});
