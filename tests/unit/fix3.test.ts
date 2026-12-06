// 3차 확인(docs/review/fable-review3.md) 반영 순수 함수: 남이 완료를 취소한 일의 48시간 유예(H1 · H2) ·
// 반복 제한 · 이해충돌 · 근거 문구 · 재청 전 소멸(M1) · 보관 무시 · 지난 마감 연장 참고 기록(M2) ·
// 복원 유예(M3) · 불참 확인 알림 뒤 24시간(M4) · 발표일 이력(M5) · 알림 문구
import { describe, expect, it } from "vitest";
import {
  caseTransition,
  caseViewerActions,
  checkProposal,
  computeEvidence,
  createCase,
  DUE_HISTORY_MAX,
  effectiveDueForProposal,
  evidenceReadyAt,
  hiddenByArchive,
  nextDueHistory,
  referenceNotes,
  wasEvidenceWhenReleased,
  type EvidenceMeeting,
  type EvidenceTask,
  type ProposalContext,
} from "../../src/domain/case";
import { DAY, HOUR, MINUTE, formatMonthDay } from "../../src/domain/date";
import { describeInbox } from "../../src/domain/inbox";
import { ABSENCE_NOTICE_MS, absenceEvidenceAt, personalLockAt } from "../../src/domain/meeting";
import {
  CONFLICT_PERIOD,
  OVERSIGHT_REPEAT,
  REOPEN_GRACE,
  appendOversight,
  completionProofError,
  conflictUntil,
  disputeError,
  externalReopenRecord,
  isLateCompletion,
  leaderActionError,
  oversightRepeatUntil,
} from "../../src/domain/task";
import type { Case, TaskExternalReopen } from "../../src/domain/types";

const NOW = Date.UTC(2026, 11, 5, 5, 0);
const [P, S, O, T] = ["p", "s", "o", "t"];
const NAMES: Record<string, string> = { p: "민지", s: "서준", o: "하은", t: "도윤" };
const nameOf = (u: string | null | undefined) => (u ? (NAMES[u] ?? "나간 팀원") : "나간 팀원");
const DUE = NOW - 3 * DAY;

function task(over: Partial<EvidenceTask> = {}): EvidenceTask {
  return {
    id: "k1",
    title: "자료 조사 정리",
    status: "doing",
    assigneeUid: T,
    acceptance: "accepted",
    acceptedAt: NOW - 9 * DAY,
    dueAt: DUE,
    archived: false,
    createdAt: NOW - 20 * DAY,
    ...over,
  };
}
const ext = (at: number, kind: TaskExternalReopen["kind"] = "dispute", uids = [S, O], onTime = true): TaskExternalReopen => ({ kind, at, uids, onTime });
const ev = (t: EvidenceTask, now: number) => computeEvidence([t], [], [], now, T, nameOf);

describe("남이 완료를 취소한 일: 48시간 유예 (H1 · H2)", () => {
  it("근거 시각 = max(마감, 수락, 취소 시각) + 48시간 — 1ms 전엔 아님, 정확히 그 시각부터 근거", () => {
    const t = task({ externalReopen: ext(NOW) });
    expect(evidenceReadyAt(t, DUE, t.acceptedAt)).toBe(NOW + REOPEN_GRACE);
    expect(ev(t, NOW + REOPEN_GRACE - 1)).toHaveLength(0);
    expect(ev(t, NOW + REOPEN_GRACE)).toHaveLength(1);
  });
  it("마감 전에 취소됐으면 마감 + 48시간부터 (기본 24시간보다 길다)", () => {
    const due = NOW + 2 * DAY;
    const t = task({ dueAt: due, externalReopen: ext(NOW) });
    expect(ev(t, due + REOPEN_GRACE - 1)).toHaveLength(0);
    expect(ev(t, due + REOPEN_GRACE)).toHaveLength(1);
  });
  it("남이 취소한 기록이 없으면 그대로 마감 + 24시간", () => {
    expect(evidenceReadyAt(task(), DUE, NOW - 9 * DAY)).toBe(DUE + 24 * HOUR);
  });
  it("근거 문구: 이의 합의 → '이의 합의로 완료 취소(서준·하은, 날짜)' · 팀장 → '팀장이 완료 취소(민지, 날짜)'", () => {
    const a = ev(task({ externalReopen: ext(NOW) }), NOW + 3 * DAY);
    expect(a[0].detail).toContain(`미완료 · 이의 합의로 완료 취소 · 서준, 하은 · ${formatMonthDay(NOW)}`);
    const b = ev(task({ externalReopen: ext(NOW, "leader", [P]) }), NOW + 3 * DAY);
    expect(b[0].detail).toContain(`팀장이 완료 취소 · 민지 · ${formatMonthDay(NOW)}`);
  });
  it("유예 안의 다시 완료는 늦은 완료가 아니다(설명 · 링크 면제). 유예가 끝나거나 원래 완료가 늦었으면 그대로", () => {
    const base = { assigneeUid: T, acceptance: "accepted" as const, dueAt: DUE, status: "doing" as const, caseLock: null, links: [], acceptedAt: NOW - 9 * DAY };
    const inGrace = { ...base, externalReopen: ext(NOW) };
    expect(isLateCompletion(inGrace, NOW + REOPEN_GRACE - 1)).toBe(false);
    expect(completionProofError(inGrace, NOW + HOUR, undefined)).toBeNull();
    expect(isLateCompletion(inGrace, NOW + REOPEN_GRACE)).toBe(true);
    expect(isLateCompletion({ ...base, externalReopen: ext(NOW, "dispute", [S, O], false) }, NOW + HOUR)).toBe(true);
    // 경고 근거 카드(caseLock)는 유예 안이어도 링크 필요
    expect(completionProofError({ ...inGrace, caseLock: "c1" }, NOW + HOUR, undefined)).not.toBeNull();
  });
  it("취소 기록의 onTime: 완료가 마감 안이었는지", () => {
    expect(externalReopenRecord({ dueAt: DUE, completedAt: DUE - DAY }, "leader", [P], NOW).onTime).toBe(true);
    expect(externalReopenRecord({ dueAt: DUE, completedAt: DUE + 1 }, "leader", [P], NOW).onTime).toBe(false);
    expect(externalReopenRecord({ dueAt: null, completedAt: NOW }, "dispute", [S, O, S], NOW).uids).toEqual([S, O]);
  });
});

describe("반복 제한 · 이해충돌 (H1 · H2)", () => {
  it("참여 기록: 같은 사람 · 종류는 마지막 1건, 14일 지난 것은 버린다", () => {
    let log = appendOversight([], "dispute", S, NOW - 15 * DAY);
    log = appendOversight(log, "agree", O, NOW - DAY);
    log = appendOversight(log, "agree", O, NOW);
    expect(log).toEqual([{ kind: "agree", uid: O, at: NOW }]);
  });
  it("같은 카드 이의 합의 7일 1회 — 경계 포함", () => {
    const log = [{ kind: "agree" as const, uid: O, at: NOW }];
    expect(oversightRepeatUntil(log, "agree", NOW + OVERSIGHT_REPEAT - 1)).toBe(NOW + OVERSIGHT_REPEAT);
    expect(oversightRepeatUntil(log, "agree", NOW + OVERSIGHT_REPEAT)).toBeNull();
    const done = { status: "done" as const, assigneeUid: T, archived: false, completedBy: T, oversightLog: log };
    expect(disputeError(done, P, NOW + DAY)).toContain("7일에 한 번");
    expect(disputeError(done, P)).toBeNull(); // now를 안 주면(예전 호출) 제한 없이
    expect(disputeError(done, P, NOW + OVERSIGHT_REPEAT)).toBeNull();
  });
  it("같은 카드 팀장 완료 취소 7일 1회", () => {
    const t = { status: "done" as const, assigneeUid: T, acceptance: "accepted" as const, caseLock: null, archived: false, completedBy: T, oversightLog: [{ kind: "leader_reopen" as const, uid: P, at: NOW }] };
    const ctx = { leaderUid: P, evidenceLocked: false, caseTargets: [], caseParties: [] };
    expect(leaderActionError(t, P, "reopen", { ...ctx, now: NOW + DAY })).toContain("7일에 한 번");
    expect(leaderActionError(t, P, "reopen", { ...ctx, now: NOW + OVERSIGHT_REPEAT })).toBeNull();
  });
  it("이해충돌: 참여한 뒤 14일 동안 — 경계 포함", () => {
    const log = [{ kind: "dispute" as const, uid: S, at: NOW }];
    expect(conflictUntil(log, S, NOW + CONFLICT_PERIOD - 1)).toBe(NOW + CONFLICT_PERIOD);
    expect(conflictUntil(log, S, NOW + CONFLICT_PERIOD)).toBeNull();
    expect(conflictUntil(log, O, NOW)).toBeNull();
  });
  const evidence = [{ kind: "task_overdue" as const, key: "task:k1", refId: "k1", label: "자료", detail: "", at: DUE }];
  const tasks = [{ id: "k1", oversightLog: [{ kind: "agree" as const, uid: O, at: NOW }] }];
  const pctx = (proposerUid: string, now: number): ProposalContext => ({
    now,
    proposerUid,
    targetUid: T,
    team: { memberUids: [P, S, O, T], status: "active", dueAt: null },
    cases: [],
    evidence,
    tasks,
  });
  it("발의: 근거 카드의 완료 취소에 참여한 사람은 CASE_CONFLICT(풀리는 시각 포함), 다른 사람은 가능", () => {
    expect(checkProposal(pctx(O, NOW + DAY))).toEqual({ allowed: false, reasonCode: "CASE_CONFLICT", availableAt: NOW + CONFLICT_PERIOD });
    expect(checkProposal(pctx(P, NOW + DAY)).allowed).toBe(true);
    expect(checkProposal(pctx(O, NOW + CONFLICT_PERIOD)).allowed).toBe(true);
  });
  it("재청: 참여한 사람은 버튼이 꺼지고 이유 문구", () => {
    const c = createCase({ id: "c1", targetUid: T, targetNickname: "도윤", proposerUid: P, reason: "x".repeat(20), evidence, now: NOW + DAY, memberUids: [P, S, O, T] });
    const ctx = { now: NOW + DAY, memberUids: [P, S, O, T], tasks: [{ id: "k1", status: "doing" as const, completedAt: null, oversightLog: tasks[0].oversightLog }] };
    const o = caseViewerActions(c, O, ctx);
    expect(o.canSecond).toBe(false);
    expect(o.secondBlockedReason).toContain("동의할 수 없어요");
    const s = caseViewerActions(c, S, ctx);
    expect(s.canSecond).toBe(true);
    expect(s.secondBlockedReason).toBeNull();
  });
});

describe("재청 전 소멸 (M1)", () => {
  const evidence = [{ kind: "task_overdue" as const, key: "task:k1", refId: "k1", label: "자료", detail: "", at: DUE }];
  const mk = () => createCase({ id: "c1", targetUid: T, targetNickname: "도윤", proposerUid: P, reason: "x".repeat(20), evidence, now: NOW, memberUids: [P, S, O, T] });
  const team = { memberUids: [P, S, O, T], status: "active" as const, dueAt: null };
  it("재청 때 근거가 사라져 소멸 → evidence_gone → 발의자 쿨다운 없음", () => {
    const r = caseTransition(mk(), { type: "second", by: S, evidence: [] }, { now: NOW + HOUR, memberUids: team.memberUids, tasks: [] });
    expect(r.ok && r.case.status).toBe("lapsed");
    const c = (r.ok ? r.case : null) as Case;
    expect(c.lapseReason).toBe("evidence_gone");
    const check = checkProposal({ now: NOW + 2 * HOUR, proposerUid: P, targetUid: T, team, cases: [c], evidence });
    expect(check.allowed).toBe(true);
  });
  it("재청 기한이 지나 소멸: 근거 일을 대상자가 모두 끝냈으면 evidence_gone, 아니면 expired(발의자 7일)", () => {
    const done = caseTransition(mk(), { type: "tick" }, { now: NOW + 3 * DAY, memberUids: team.memberUids, tasks: [{ id: "k1", status: "done", completedAt: NOW + HOUR }] });
    expect(done.ok && done.case.lapseReason).toBe("evidence_gone");
    const open = caseTransition(mk(), { type: "tick" }, { now: NOW + 3 * DAY, memberUids: team.memberUids, tasks: [{ id: "k1", status: "doing", completedAt: null }] });
    const c = (open.ok ? open.case : null) as Case;
    expect(c.lapseReason).toBe("expired");
    expect(checkProposal({ now: NOW + 3 * DAY, proposerUid: P, targetUid: T, team, cases: [c], evidence }).reasonCode).toBe("CASE_COOLDOWN");
  });
});

describe("보관 · 지난 마감 연장 (M2)", () => {
  it("기한이 지난 뒤 담당자 아닌 사람이 보관하면 보관을 무시, 본인 보관 · 기한 전 보관 · 예전 문서는 그대로 뺀다", () => {
    expect(hiddenByArchive({ archived: true, archivedBy: P, archivedAt: DUE + 1 }, T, DUE)).toBe(false);
    expect(hiddenByArchive({ archived: true, archivedBy: T, archivedAt: DUE + 1 }, T, DUE)).toBe(true);
    expect(hiddenByArchive({ archived: true, archivedBy: P, archivedAt: DUE - 1 }, T, DUE)).toBe(true);
    expect(hiddenByArchive({ archived: true }, T, DUE)).toBe(true);
  });
  it("팀장이 넘겨받아 완료 → 보관해도 넘겨받음 근거가 남는다", () => {
    const t = task({ status: "done", assigneeUid: P, archived: true, archivedBy: P, archivedAt: NOW, handover: { uid: T, acceptedAt: NOW - 9 * DAY, dueAt: DUE, at: NOW - DAY } });
    expect(ev(t, NOW + HOUR)[0].detail).toContain("팀장이 넘겨받음");
  });
  it("팀장이 지난 마감을 바꾼 일은 참고 기록에 '팀장이 마감 연장(원래 기한 …)'", () => {
    const notes = referenceNotes(
      T,
      [{ title: "자료 조사", assigneeUid: T, acceptance: "accepted", assignedAt: NOW - 9 * DAY, archived: false, status: "doing", pastDueChange: { by: P, from: DUE, to: NOW + 30 * DAY, at: NOW } }],
      [],
      NOW,
    );
    expect(notes[0]).toContain(`원래 마감 ${formatMonthDay(DUE)}`);
    expect(notes[0]).toContain("팀장이 바꿨어요");
  });
});

describe("재가입 복원 유예 (M3)", () => {
  it("복원된 일은 max(마감, 복원 시각) + 24시간부터 근거", () => {
    const t = task({ restoredAt: NOW });
    expect(ev(t, NOW + 24 * HOUR - 1)).toHaveLength(0);
    expect(ev(t, NOW + 24 * HOUR)).toHaveLength(1);
  });
  it("나갈 때 이미 근거였으면 유예 없음(N1), 아니었거나 그 사이 마감이 과거로 바뀌었으면 유예", () => {
    const r = { acceptance: "accepted" as const, acceptedAt: NOW - 9 * DAY, at: DUE + 24 * HOUR };
    expect(wasEvidenceWhenReleased({ ...r, dueAt: DUE }, DUE)).toBe(true);
    expect(wasEvidenceWhenReleased({ ...r, at: DUE + 24 * HOUR - 1, dueAt: DUE }, DUE)).toBe(false);
    expect(wasEvidenceWhenReleased({ ...r, at: NOW - DAY, dueAt: NOW + 5 * DAY }, DUE)).toBe(false);
    expect(wasEvidenceWhenReleased({ ...r, acceptance: "pending" as const, dueAt: DUE }, DUE)).toBe(false);
    expect(wasEvidenceWhenReleased(r, DUE)).toBe(true); // 예전 문서: 지금 마감으로
  });
});

describe("불참 확인 알림 뒤 24시간 (M4)", () => {
  const held = NOW - 2 * DAY;
  const m: EvidenceMeeting = {
    id: "m",
    title: "회의",
    heldAt: held,
    attendanceLockAt: held + DAY,
    createdAt: held - 2 * DAY,
    createdBy: P,
    attendance: { [P]: "present", [S]: "present" },
    attendanceMarks: { [P]: { by: P, at: held }, [S]: { by: S, at: held } },
    absenceConfirms: { [T]: { [P]: held + 20 * HOUR, [S]: held + 23 * HOUR } },
  };
  it("근거 시각 = max(내 잠금, 마지막 확인 + 24시간)", () => {
    expect(personalLockAt(m, T)).toBe(held + 35 * HOUR);
    expect(absenceEvidenceAt(m, T)).toBe(held + 23 * HOUR + ABSENCE_NOTICE_MS);
  });
  it("회의 2개 연속 불참: 마지막 확인 + 24시간 전에는 근거 아님", () => {
    const m2 = { ...m, id: "m2", heldAt: held - DAY, attendanceLockAt: held, absenceConfirms: { [T]: { [P]: held - 10 * HOUR, [S]: held - 10 * HOUR } } };
    const at = absenceEvidenceAt(m, T);
    expect(computeEvidence([], [m, m2], [], at - 1, T)).toHaveLength(0);
    expect(computeEvidence([], [m, m2], [], at, T)).toHaveLength(2);
  });
});

describe("발표일 이력 (M5)", () => {
  it("최근 7일 안의 것은 개수와 관계없이 전부 유지 — 25번 바꿔도 원래 발표일로 판정", () => {
    let h = nextDueHistory([], NOW + 30 * DAY, NOW - 3 * DAY);
    for (let i = 0; i < 25; i += 1) h = nextDueHistory(h, NOW + 2 * DAY, NOW - 2 * DAY + i * MINUTE);
    expect(h).toHaveLength(26);
    expect(effectiveDueForProposal({ dueAt: NOW + 2 * DAY, dueAtHistory: h }, NOW)).toBe(NOW + 30 * DAY);
  });
  it("7일 지난 것은 버린다", () => {
    const h = nextDueHistory([{ dueAt: NOW + 30 * DAY, replacedAt: NOW - 8 * DAY }], NOW + 5 * DAY, NOW);
    expect(h).toEqual([{ dueAt: NOW + 5 * DAY, replacedAt: NOW }]);
  });
  it("안전 상한 200을 넘으면 가장 늦은 발표일 기록은 남기고 오래된 것부터 버린다", () => {
    let h = nextDueHistory([], NOW + 30 * DAY, NOW - DAY);
    for (let i = 0; i < 250; i += 1) h = nextDueHistory(h, NOW + 2 * DAY, NOW - DAY + (i + 1) * 1000);
    expect(h).toHaveLength(DUE_HISTORY_MAX);
    expect(h.some((x) => x.dueAt === NOW + 30 * DAY)).toBe(true);
  });
});

describe("알림 문구", () => {
  it("이의 합의 · 팀장 완료 취소 알림에 유예 기한, 복원 알림", () => {
    expect(describeInbox({ type: "task.dispute_agree", actorUid: O, targetLabel: "자료", data: { graceUntilText: "12/7 14:00" } }, nameOf)).toContain(
      "12/7 14:00까지 다시 완료하면 경고 근거가 되지 않아요.",
    );
    expect(describeInbox({ type: "task.leader_act", actorUid: P, targetLabel: "자료", data: { action: "reopen", reason: "부족", graceUntilText: "12/7 14:00" } }, nameOf)).toContain(
      "12/7 14:00까지 다시 완료하면",
    );
    expect(describeInbox({ type: "task.restored", actorUid: "system", targetLabel: "자료", data: { graceUntilText: "12/6 23:59" } }, nameOf)).toContain(
      "담당이 돌아왔어요. 마감이 지났다면 12/6 23:59까지 끝내면",
    );
  });
});
