// 2차 검수(docs/review/fable-review2.md) 반영 순수 함수: 참석 판정(N2 · N5) · 늦은 완료(N3) · 대행 · 이의(U1) ·
// 완료 담당(N7) · 담당 복원(N1) · 대행 근거 보존 · 알림 문구
import { describe, expect, it } from "vitest";
import { computeEvidence, isEvidenceMeeting, referenceNotes, type EvidenceMeeting, type EvidenceTask } from "../../src/domain/case";
import { DAY, HOUR } from "../../src/domain/date";
import { describeInbox } from "../../src/domain/inbox";
import { absenceState, canSelfMark, displayAttendance, personalLockAt } from "../../src/domain/meeting";
import {
  agreeError,
  completionAssignment,
  completionProofError,
  disputeError,
  leaderActionError,
  restorableAssignment,
} from "../../src/domain/task";

const NOW = Date.UTC(2026, 11, 5, 5, 0);
const [P, S, O, T] = ["p", "s", "o", "t"];

function meeting(over: Partial<EvidenceMeeting> & { id: string; heldAt: number }): EvidenceMeeting {
  return {
    title: over.id,
    attendance: {},
    attendanceLockAt: over.heldAt + DAY,
    createdAt: over.heldAt - 2 * DAY,
    createdBy: P,
    attendanceMarks: {},
    absenceConfirms: {},
    ...over,
  };
}
const self = (uids: string[], at: number) => ({
  attendance: Object.fromEntries(uids.map((u) => [u, "present" as const])),
  attendanceMarks: Object.fromEntries(uids.map((u) => [u, { by: u, at }])),
});

describe("참석 판정 (N2 · N5)", () => {
  const held = NOW - 3 * DAY;
  it("본인 외 참석자 2명이 확인해야 불참, 1명이면 부족, 참석 표시 안 한 사람의 확인은 세지 않는다", () => {
    const base = { id: "m", heldAt: held, ...self([P, S], held) };
    expect(absenceState(meeting({ ...base, absenceConfirms: { [T]: { [P]: held, [S]: held } } }), T)).toBe("absent");
    expect(absenceState(meeting({ ...base, absenceConfirms: { [T]: { [P]: held } } }), T)).toBe("unconfirmed");
    expect(absenceState(meeting({ ...base, absenceConfirms: { [T]: { [P]: held, [O]: held } } }), T)).toBe("unconfirmed");
    expect(absenceState(meeting(base), T)).toBe("none");
  });
  it("본인이 참석인데 2명이 불참 확인 → 다툼 (화면에는 참석)", () => {
    const m = meeting({ id: "m", heldAt: held, ...self([P, S, T], held), absenceConfirms: { [T]: { [P]: held, [S]: held } } });
    expect(absenceState(m, T)).toBe("disputed");
    expect(displayAttendance(m, T)).toBe("present");
  });
  it("예전 문서(attendanceMarks 없음)는 참석 값 그대로", () => {
    const legacy = { id: "m", heldAt: held, title: "m", attendance: { [T]: "absent" as const, [P]: "present" as const }, attendanceLockAt: held + DAY };
    expect(absenceState(legacy, T)).toBe("absent");
  });
  it("만든 사람 혼자 참석한 회의 · 아무도 참석 안 한 회의는 근거 회의가 아니다", () => {
    expect(isEvidenceMeeting(meeting({ id: "m", heldAt: held, ...self([P], held) }))).toBe(false);
    expect(isEvidenceMeeting(meeting({ id: "m", heldAt: held }))).toBe(false);
    expect(isEvidenceMeeting(meeting({ id: "m", heldAt: held, ...self([P, S], held) }))).toBe(true);
  });
  it("남이 불참을 확인하면 그 뒤 12시간 동안 본인이 표시할 수 있다 · 본인 표시는 시작 30분 전부터", () => {
    const m = meeting({ id: "m", heldAt: held, absenceConfirms: { [T]: { [P]: held + DAY - 60_000 } } });
    expect(personalLockAt(m, T)).toBe(held + DAY - 60_000 + 12 * HOUR);
    expect(canSelfMark(m, T, held - 20 * 60_000)).toBe(true);
    expect(canSelfMark(m, T, held - 40 * 60_000)).toBe(false);
  });
  it("연속 불참 근거: 다툼 회의는 연속을 끊고 참고 기록에 남는다", () => {
    const full = (id: string, h: number, extra: string[] = []) =>
      meeting({ id, heldAt: h, ...self([P, S, O, ...extra], h), absenceConfirms: { [T]: { [P]: h, [S]: h } } });
    const ms = [full("m1", NOW - 6 * DAY), full("m2", NOW - 4 * DAY, [T]), full("m3", NOW - 2 * DAY)];
    expect(computeEvidence([], ms, [], NOW, T)).toHaveLength(0);
    const ok = [full("m1", NOW - 6 * DAY), full("m3", NOW - 2 * DAY)];
    expect(computeEvidence([], ok, [], NOW, T).map((e) => e.refId)).toEqual(["m1", "m3"]);
    expect(referenceNotes(T, [], [], NOW, ms).some((n) => n.includes("서로 달라서"))).toBe(true);
  });
});

describe("늦은 완료 · 완료 담당 (N3 · N7)", () => {
  const task = { assigneeUid: T, acceptance: "accepted" as const, dueAt: NOW - 2 * DAY, status: "doing" as const, caseLock: null, links: [] };
  it("기한 지난 맡은 일은 링크 또는 20자 설명", () => {
    expect(completionProofError(task, NOW, undefined)).toContain("20자");
    expect(completionProofError(task, NOW, "자료를 드라이브 조사 폴더에 모두 올려 두었어요")).toBeNull();
    expect(completionProofError({ ...task, links: [{ url: "https://x" } as never] }, NOW, undefined)).toBeNull();
    expect(completionProofError({ ...task, dueAt: NOW + DAY }, NOW, undefined)).toBeNull();
  });
  it("사건 근거 카드(재청 전 포함)는 설명이 있어도 링크 필수", () => {
    expect(completionProofError({ ...task, dueAt: NOW + DAY }, NOW, "자료를 드라이브 조사 폴더에 모두 올려 두었어요", true)).toContain("링크");
  });
  it("수락 대기 본인 → 수락한 것으로, 담당 없음 → 완료한 사람이 맡음, 확정 담당은 그대로", () => {
    const blank = { assignedBy: null, assignedAt: null, acceptedAt: null };
    expect(completionAssignment({ ...blank, assigneeUid: O, acceptance: "pending" }, O, NOW)).toEqual({ completedBy: O, patch: { acceptance: "accepted", acceptedAt: NOW } });
    expect(completionAssignment({ ...blank, assigneeUid: null, acceptance: "none" }, S, NOW).completedBy).toBe(S);
    expect(completionAssignment({ ...blank, assigneeUid: T, acceptance: "accepted" }, T, NOW)).toEqual({ completedBy: T, patch: null });
  });
});

describe("담당 복원 (N1)", () => {
  const released = { uid: T, acceptance: "accepted" as const, acceptedAt: NOW - 9 * DAY, assignedBy: P, assignedAt: NOW - 10 * DAY, at: NOW - HOUR };
  it("아무도 안 맡았고 안 끝났으면 복원, 아니면 null", () => {
    expect(restorableAssignment({ assigneeUid: null, status: "doing", archived: false, releasedFrom: released }, T)).toEqual(released);
    expect(restorableAssignment({ assigneeUid: S, status: "doing", archived: false, releasedFrom: released }, T)).toBeNull();
    expect(restorableAssignment({ assigneeUid: null, status: "done", archived: false, releasedFrom: released }, T)).toBeNull();
    expect(restorableAssignment({ assigneeUid: null, status: "doing", archived: false, releasedFrom: released }, S)).toBeNull();
  });
});

describe("팀장 대행 · 이의 제기 (U1 · N3)", () => {
  const ctx = { leaderUid: P, evidenceLocked: false, caseTargets: [] as string[], caseParties: [] as string[] };
  const card = { status: "doing" as const, assigneeUid: T, acceptance: "accepted" as const, caseLock: null, archived: false };
  it("팀장만, 사건 근거 · 대상자 카드 · 팀장이 당사자면 불가", () => {
    expect(leaderActionError(card, S, "complete", ctx)).toContain("팀장만");
    expect(leaderActionError(card, P, "complete", ctx)).toBeNull();
    expect(leaderActionError(card, P, "reassign", { ...ctx, evidenceLocked: true }, P)).toContain("근거");
    expect(leaderActionError(card, P, "reassign", { ...ctx, caseTargets: [T] }, P)).toContain("경고를 받은 팀원");
    expect(leaderActionError(card, P, "reassign", { ...ctx, caseParties: [P] }, P)).toContain("당사자");
    expect(leaderActionError(card, P, "reopen", ctx)).not.toBeNull();
  });
  it("이의: 완료한 본인 불가 · 하나만, 동의: 올린 사람 · 완료한 사람 불가", () => {
    const done = { status: "done" as const, assigneeUid: T, archived: false, completedBy: T };
    expect(disputeError(done, T)).not.toBeNull();
    expect(disputeError(done, S)).toBeNull();
    const disputed = { ...done, dispute: { byUid: S, reason: "링크가 빈 문서예요", at: NOW } };
    expect(disputeError(disputed, O)).not.toBeNull();
    expect(agreeError(disputed, S)).not.toBeNull();
    expect(agreeError(disputed, T)).not.toBeNull();
    expect(agreeError(disputed, O)).toBeNull();
  });
  it("근거가 될 만큼 넘긴 일을 팀장이 넘겨받아도 원래 담당자의 근거로 남는다", () => {
    const handed: EvidenceTask = {
      id: "k6",
      title: "자료 조사",
      status: "done",
      assigneeUid: P,
      acceptance: "self",
      acceptedAt: NOW,
      dueAt: NOW - 3 * DAY,
      archived: false,
      createdAt: NOW - 20 * DAY,
      handover: { uid: T, acceptedAt: NOW - 9 * DAY, dueAt: NOW - 3 * DAY, at: NOW - HOUR },
    };
    const ev = computeEvidence([handed], [], [], NOW, T);
    expect(ev).toHaveLength(1);
    expect(ev[0].detail).toContain("팀장이 넘겨받음");
  });
});

describe("알림 문구", () => {
  it("불참 확인 알림은 언제까지 고칠 수 있는지 말해 준다", () => {
    const text = describeInbox(
      { type: "meeting.absence_confirm", actorUid: P, targetLabel: "4차 회의", data: { untilText: "12/6 15:00" } },
      () => "민지",
    );
    expect(text).toContain("민지님이");
    expect(text).toContain("12/6 15:00");
  });
});
