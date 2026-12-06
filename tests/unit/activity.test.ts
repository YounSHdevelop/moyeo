// 대시보드 최근 활동 문장 · 팀원 현황 개수 (3.2 B5 · B6)
import { describe, expect, it } from "vitest";
import {
  describeLog,
  isUnread,
  josa,
  logHref,
  memberStatusCounts,
  memberStatusParts,
} from "../../src/domain/activity";
import { kstMs } from "../../src/domain/date";
import type { Log, LogType } from "../../src/domain/types";
import { NOW, U, tasks } from "./fixtures/webp3";

const NAMES: Record<string, string> = { [U.minji]: "민지", [U.seojun]: "서준", [U.haeun]: "하은", [U.doyun]: "도윤", [U.me]: "윤서" };
const nameOf = (uid: string | null | undefined) => (uid ? (NAMES[uid] ?? "알 수 없는 사용자") : "알 수 없는 사용자");

function log(type: LogType, actorUid: string, targetType: Log["targetType"], targetLabel: string, data: Log["data"] = {}, targetId = "x"): Log {
  return { id: "l", type, actorUid, targetType, targetId, targetLabel, data, createdAt: NOW };
}

describe("josa", () => {
  it("받침에 따라 조사를 고른다", () => {
    expect(josa("와이어프레임", "을/를")).toBe("을");
    expect(josa("경고", "을/를")).toBe("를");
    expect(josa("회의", "이/가")).toBe("가");
    expect(josa("도서관", "으로/로")).toBe("으로");
    expect(josa("서울", "으로/로")).toBe("로");
    expect(josa("Firebase", "을/를")).toBe("를");
    expect(josa("Excel", "으로/로")).toBe("로");
    expect(josa("Zoom", "이/가")).toBe("이");
    expect(josa("어디서 할까?", "을/를")).toBe("를");
    expect(josa("15:00", "으로/로")).toBe("으로");
    expect(josa("발표 자료 3", "이/가")).toBe("이");
  });
});

describe("describeLog — 원고 4.4 화면 2 최근 활동 예시", () => {
  it("할 일 · 의견 기록은 제목과 함께", () => {
    expect(describeLog(log("task.link_add", U.seojun, "task", "Firestore 구조 설계", { title: "컬렉션 구조도", count: 2 }), nameOf)).toBe(
      '서준님이 “Firestore 구조 설계”에 링크 2개를 올렸어요',
    );
    expect(describeLog(log("comment.add", U.minji, "task", "발표 자료 디자인", { commentId: "c" }), nameOf)).toBe(
      '민지님이 “발표 자료 디자인”에 의견을 남겼어요',
    );
    expect(describeLog(log("task.status", U.haeun, "task", "와이어프레임", { from: "doing", to: "done" }), nameOf)).toBe(
      '하은님이 “와이어프레임”을 완료했어요',
    );
  });

  it("사건 기록: 사실 중심, 사유 · 소명 내용 없음", () => {
    const label = "도윤님 경고";
    expect(describeLog(log("case.propose", U.minji, "case", label, { status: "proposed", targetUid: U.doyun, evidence: 1 }), nameOf)).toBe(
      "민지님이 도윤님 경고를 올렸어요",
    );
    expect(describeLog(log("case.second", U.seojun, "case", label, { status: "defense", targetUid: U.doyun }), nameOf)).toBe(
      "서준님이 도윤님 경고에 동의했어요",
    );
    expect(describeLog(log("case.defense", U.doyun, "case", label), nameOf)).toBe("도윤님이 도윤님 경고에 해명을 남겼어요");
    expect(describeLog(log("case.resolved", "system", "case", label), nameOf)).toBe("근거가 된 일이 끝나 도윤님 경고가 풀렸어요");
    expect(describeLog(log("case.lapsed", "system", "case", label), nameOf)).toBe("기한이 지나 도윤님 경고가 사라졌어요");
    expect(describeLog(log("case.passed", "system", "case", label), nameOf)).toBe("도윤님 경고의 내보내기 투표가 통과됐어요");
    expect(describeLog(log("case.target_left", "system", "case", label), nameOf)).toBe("대상자가 팀을 나가 도윤님 경고가 끝났어요");
  });

  it("사건 · 추방 문장에 감정 낱말이 없다", () => {
    const types: LogType[] = [
      "case.propose", "case.second", "case.defense", "case.withdraw", "case.resolved", "case.lapsed",
      "case.vote_open", "case.passed", "case.rejected", "case.target_left",
    ];
    for (const t of types) {
      const s = describeLog(log(t, U.minji, "case", "도윤님 경고"), nameOf);
      expect(s).not.toMatch(/불량|신고|처벌/);
    }
  });

  it("투표 기록", () => {
    expect(describeLog(log("vote.create", U.minji, "vote", "이번 주 회의 어디서 할까?", { voteType: "place", round: 1 }), nameOf)).toBe(
      '민지님이 투표 “이번 주 회의 어디서 할까?”를 만들었어요',
    );
    expect(describeLog(log("vote.create", "system", "vote", "발표자는 누가 할까?", { voteType: "agenda", round: 2 }), nameOf)).toBe(
      '“발표자는 누가 할까?”가 동점이라 결선 투표가 열렸어요',
    );
    expect(describeLog(log("vote.close", "system", "vote", "첫 회의 장소", { outcome: "decided", winner: "중앙도서관 스터디룸 3" }), nameOf)).toBe(
      '“첫 회의 장소”는 “중앙도서관 스터디룸 3”으로 정해졌어요',
    );
    expect(describeLog(log("vote.close", "system", "vote", "도윤님 추방 투표", { outcome: "rejected", winner: null }), nameOf)).toBe(
      '“도윤님 내보내기 투표”가 통과되지 않았어요',
    );
    expect(describeLog(log("vote.option_add", U.haeun, "vote", "회의 장소", { optionId: "o", label: "카페" }), nameOf)).toBe(
      '하은님이 “회의 장소”에 선택지 “카페”를 더했어요',
    );
    expect(describeLog(log("vote.cancel", U.minji, "vote", "회의 장소"), nameOf)).toBe('민지님이 투표 “회의 장소”를 취소했어요');
  });

  it("팀 · 팀원 · 공지 · 일정 기록", () => {
    expect(describeLog(log("team.edit", U.minji, "team", "웹프 3조", { fields: "dueAt,weeklyGoal" }), nameOf)).toBe(
      "민지님이 발표일 · 이번 주 목표를 바꿨어요",
    );
    expect(describeLog(log("member.join", U.doyun, "member", "도윤", { rejoin: false }), nameOf)).toBe("도윤님이 팀에 들어왔어요");
    expect(describeLog(log("member.leave", U.doyun, "member", "도윤", { reason: "leave" }), nameOf)).toBe("도윤님이 팀을 나갔어요");
    expect(describeLog(log("leader.transfer", U.minji, "member", "서준", { from: U.minji, to: U.seojun, auto: false }), nameOf)).toBe(
      "민지님이 서준님에게 팀장을 넘겼어요",
    );
    expect(describeLog(log("leader.transfer", "system", "member", "서준", { from: U.minji, to: U.seojun, auto: true }), nameOf)).toBe(
      "서준님이 팀장을 이어받았어요",
    );
    expect(describeLog(log("invite.rotate", U.minji, "team", "웹프 3조"), nameOf)).toBe("민지님이 초대 링크를 새로 만들었어요");
    expect(describeLog(log("notice.set", U.minji, "team", "웹프 3조"), nameOf)).toBe("민지님이 고정 공지를 바꿨어요");
    expect(
      describeLog(log("team.delete_request", U.minji, "team", "웹프 3조", { deleteAfter: kstMs(2026, 11, 29, 14, 30) }), nameOf),
    ).toBe("민지님이 팀 삭제를 요청했어요 (11월 29일 (일) 14:30에 삭제)");
    expect(describeLog(log("schedule.create", U.minji, "schedule", "12월 첫째 주 회의 잡기", { days: 7 }), nameOf)).toBe(
      '민지님이 일정 “12월 첫째 주 회의 잡기”를 만들었어요',
    );
    expect(
      describeLog(log("schedule.confirm", U.minji, "schedule", "12월 첫째 주 회의 잡기", { date: "2026-12-03", startHour: 15, endHour: 17 }), nameOf),
    ).toBe('민지님이 “12월 첫째 주 회의 잡기”를 12/3 (목) 15:00~17:00 회의로 확정했어요');
  });

  it("회의 기록은 회의 도메인 문장을 쓴다", () => {
    expect(describeLog(log("meeting.create", U.minji, "meeting", "5차 회의"), nameOf)).toBe('민지님이 “5차 회의”를 만들었어요');
    expect(describeLog(log("task.status", U.me, "task", "로그인", { from: "todo", to: "doing" }), nameOf)).toBe('윤서님이 “로그인”을 진행 중으로 옮겼어요');
    expect(describeLog(log("task.status", U.me, "task", "로그인", { from: "done", to: "todo" }), nameOf)).toBe('윤서님이 “로그인”을 완료에서 시작 전으로 되돌렸어요');
  });
});

describe("logHref · isUnread", () => {
  it("대상별 주소 (추방 투표는 사건으로)", () => {
    const base = "/teams/t1";
    expect(logHref(log("task.edit", U.me, "task", "a", {}, "k7"), base)).toBe("/teams/t1/tasks/k7");
    expect(logHref(log("vote.create", U.me, "vote", "a", { voteType: "place" }, "v6"), base)).toBe("/teams/t1/votes/v6");
    expect(logHref(log("vote.create", U.me, "vote", "a", { type: "kick", caseId: "c1" }, "v9"), base)).toBe("/teams/t1/cases/c1");
    expect(logHref(log("schedule.create", U.me, "schedule", "a", {}, "s1"), base)).toBe("/teams/t1/schedule");
    expect(logHref(log("invite.rotate", U.me, "team", "a", {}, "t1"), base)).toBeNull();
  });

  it("마지막으로 본 뒤 남이 한 일만 안 읽음", () => {
    const seen = kstMs(2026, 11, 26, 9, 30);
    expect(isUnread({ createdAt: kstMs(2026, 11, 26, 14, 2), actorUid: U.seojun }, seen, U.me)).toBe(true);
    expect(isUnread({ createdAt: kstMs(2026, 11, 25, 22, 15), actorUid: U.haeun }, seen, U.me)).toBe(false);
    expect(isUnread({ createdAt: kstMs(2026, 11, 26, 14, 2), actorUid: U.me }, seen, U.me)).toBe(false);
    expect(isUnread({ createdAt: kstMs(2026, 11, 26, 14, 2), actorUid: U.seojun }, null, U.me)).toBe(false);
  });
});

describe("memberStatusCounts — 원고 4.4 팀원 현황", () => {
  const parts = (uid: string) => memberStatusParts(memberStatusCounts(uid, tasks, NOW)).map((p) => p.label).join(" · ");

  it("예시 다섯 명", () => {
    expect(parts(U.minji)).toBe("시작 전 1 · 완료 2");
    expect(parts(U.seojun)).toBe("진행 1 · 완료 2");
    expect(parts(U.haeun)).toBe("진행 1 · 완료 1");
    expect(parts(U.me)).toBe("시작 전 1 · 진행 1 · 완료 1");
    expect(parts(U.doyun)).toBe("마감 지남 1 · 수락 대기 1");
  });

  it("수락 대기는 기한이 지나도 기한 지남으로 세지 않는다 · 보관은 빠진다", () => {
    const c = memberStatusCounts(U.doyun, tasks, NOW);
    expect(c.overdue).toBe(1);
    expect(c.pending).toBe(1);
    const archived = tasks.map((t) => (t.id === "k6" ? { ...t, archived: true } : t));
    expect(memberStatusCounts(U.doyun, archived, NOW).overdue).toBe(0);
  });
});
