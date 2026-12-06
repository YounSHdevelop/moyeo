import { describe, expect, it } from "vitest";
import { caseTransition, computeEvidence, groupEvidence } from "../../src/domain/case";
import {
  absenceSummary,
  caseBadgeText,
  caseOutcomeText,
  caseSteps,
  meetingShortLabel,
  taskEvidenceNow,
  voteResultText,
} from "../../src/domain/caseView";
import { DAY, HOUR, formatRemaining, kstMs } from "../../src/domain/date";
import type { Case, Task, Vote } from "../../src/domain/types";
import { NOW, PROPOSED_AT, SECONDED_AT, U, meetings, proposedCase, tasks, votes } from "./fixtures/webp3";

const NAMES: Record<string, string> = { [U.minji]: "민지", [U.seojun]: "서준", [U.haeun]: "하은", [U.doyun]: "도윤", [U.me]: "윤서" };
const nameOf = (u: string | null) => (u ? (NAMES[u] ?? "알 수 없는 사용자") : "");
const members5 = [U.minji, U.seojun, U.haeun, U.me, U.doyun];

function c1(): Case {
  const r = caseTransition(
    proposedCase(computeEvidence(tasks, meetings, [], PROPOSED_AT, U.doyun)),
    { type: "second", by: U.seojun, evidence: computeEvidence(tasks, meetings, [], SECONDED_AT, U.doyun) },
    { now: SECONDED_AT, memberUids: members5, tasks, vote: null },
  );
  if (!r.ok) throw new Error(r.code);
  return r.case;
}

describe("사건 화면 문구 (4.4 화면 8)", () => {
  it("단계 표시: ① 발의 ✓ ② 재청 ✓ ③ 소명 기간 진행 중 ~11/28 (토) 23:59", () => {
    const steps = caseSteps(c1(), nameOf);
    expect(steps.map((s) => s.state)).toEqual(["done", "done", "current", "upcoming", "upcoming", "upcoming"]);
    expect(steps.map((s) => s.label)).toEqual(["경고 올림", "다른 팀원 동의", "해명 기간", "검토", "내보내기 투표", "결과"]);
    expect(steps[0].detail).toBe("11/25 (수) 10:12 민지");
    expect(steps[1].detail).toBe("11/25 (수) 13:40 서준");
    expect(steps[2].detail).toBe("11/28 (토) 23:59까지");
  });
  it("재청 없이 소멸한 사건: ② 이후는 건너뜀, ⑥ 결과", () => {
    const lapsed: Case = { ...proposedCase(), status: "lapsed", closedAt: PROPOSED_AT + 48 * HOUR, cooldownUntil: PROPOSED_AT + 48 * HOUR + 7 * DAY };
    const steps = caseSteps(lapsed, nameOf);
    expect(steps.map((s) => s.state)).toEqual(["done", "skipped", "skipped", "skipped", "skipped", "done"]);
    expect(steps[1].detail).toBe("동의 없음");
    expect(steps[5].detail).toBe("사라짐");
  });
  it("상태 배지: 소명 기간 · 2일 9시간 남음", () => {
    expect(caseBadgeText(c1(), NOW, formatRemaining)).toBe("해명 기간 · 2일 9시간 남음");
  });
  it("근거 표: 회의 연속 불참 한 줄 · 할 일 현재 상태", () => {
    const groups = groupEvidence(c1().evidence);
    expect(groups.map((g) => g.title)).toEqual(["수락한 할 일 마감 지남", "회의 연속 불참"]);
    expect(absenceSummary(groups[1].items)).toBe("2차 11/13 (금) · 3차 11/17 (화) · 4차 11/20 (금) 불참 (참석 기록 고정됨)");
    const k6 = tasks.find((t) => t.id === "k6") as Task;
    expect(taskEvidenceNow(groups[0].items[0], k6, NOW)).toEqual({ text: "미완료 · 3일 지남", resolved: false });
    const done = { ...k6, status: "done" as const, completedAt: kstMs(2026, 11, 27, 21, 10) };
    expect(taskEvidenceNow(groups[0].items[0], done, NOW).text).toBe("완료 · 11/27 (금) 21:10");
    expect(taskEvidenceNow(groups[0].items[0], undefined, NOW).text).toBe("찾을 수 없음");
    expect(meetingShortLabel("4차 회의 · 중간 점검")).toBe("4차");
  });
  it("결과 문구: 해소(근거 과제 완료) · 부결(쿨다운) · 가결 · 대상자 탈퇴", () => {
    const base = c1();
    const doneAt = kstMs(2026, 11, 27, 21, 10);
    const resolved: Case = { ...base, status: "resolved", closedAt: doneAt, cooldownUntil: doneAt + 7 * DAY };
    const k6done = { id: "k6", status: "done" as const, completedAt: doneAt };
    expect(caseOutcomeText(resolved, nameOf, [k6done])).toBe(
      "11/27 (금) 21:10에 근거가 된 할 일을 완료해 경고가 풀렸어요. 12/4 (금) 21:10까지 도윤님에게 새 경고를 올릴 수 없어요.",
    );
    expect(caseOutcomeText(resolved, nameOf, [k6done], true)).toContain("나에게 새 경고를");
    const closesAt = kstMs(2026, 12, 1, 9, 0);
    const rejected: Case = { ...base, status: "rejected", voteId: "v9", closedAt: closesAt, cooldownUntil: closesAt + 7 * DAY };
    expect(caseOutcomeText(rejected, nameOf, [])).toBe("내보내기 투표가 통과되지 않았어요. 12/8 (화) 09:00까지 도윤님에게 새 경고를 올릴 수 없어요.");
    const passed: Case = { ...base, status: "passed", voteId: "v9", closedAt: closesAt, cooldownUntil: null };
    expect(caseOutcomeText(passed, nameOf, [])).toContain("도윤님은 12/1 (화) 09:00부터 이 팀 공간에서 빠졌어요");
    expect(caseOutcomeText(passed, nameOf, [], true)).toContain("나는 12/1 (화) 09:00부터");
    const left: Case = { ...base, status: "target_left", closedAt: closesAt };
    expect(caseOutcomeText(left, nameOf, [])).toContain("팀을 나가 12/1 (화) 09:00에 경고가 끝났어요");
    expect(caseOutcomeText(base, nameOf, [])).toBeNull();
  });
});

describe("리포트 투표 결과 한 줄 (4.4 화면 5 · 7)", () => {
  const V = (id: string) => votes.find((v) => v.id === id) as Vote;
  it("최다 득표 · 동점 → 결선 → 하은 · 진행 중", () => {
    const v1 = V("v1");
    expect(voteResultText({ ...v1, result: { outcome: "decided", winnerOptionIds: ["a"], finalizedAt: v1.closesAt } })).toBe("팀플 관리 서비스 4표");
    expect(voteResultText({ ...v1, result: null })).toBe("집계 중");
    expect(voteResultText(V("v4"), V("v4r"))).toBe("동점이라 결선에서 하은으로 결정");
    expect(voteResultText(V("v4"), { ...V("v4r"), status: "open", result: null })).toBe("동점이라 결선 진행 중");
    expect(voteResultText(V("v6"))).toBe("진행 중");
  });
  it("무효(참여 2/5) · 추방 가결/부결만", () => {
    const v = V("v1");
    expect(voteResultText({ ...v, status: "void", votedUids: [U.minji, U.me], result: { outcome: "void_quorum", winnerOptionIds: [], finalizedAt: 0 } })).toBe("무효 (2/5명 참여)");
    expect(voteResultText({ ...v, type: "kick", result: { outcome: "rejected", winnerOptionIds: [], finalizedAt: 0 } })).toBe("통과 안 됨");
  });
});
