import { describe, expect, it } from "vitest";
import {
  COOLDOWN,
  type CaseAction,
  type CaseContext,
  caseStatusLabel,
  caseStep,
  caseTransition,
  caseViewerActions,
  checkProposal,
  computeEvidence,
  createCase,
  currentDeadline,
  defenseDueAt,
  groupEvidence,
  isValidReason,
  makeKickVote,
  proposalBlockMessage,
  referenceNotes,
  reviewDueAt,
  usedEvidenceKeys,
  voteAvailableAt,
  caseMembers,
  effectiveDueForProposal,
  isEvidenceMeeting,
} from "../../src/domain/case";
import { personalLockAt } from "../../src/domain/meeting";
import { DAY, HOUR, dueAtFromDateKey, formatRemaining, formatShortDateTime, kstMs } from "../../src/domain/date";
import type { Case, CaseStatus, Meeting, Task } from "../../src/domain/types";
import { NOW, PROPOSED_AT, SECONDED_AT, U, meetings, proposedCase, tasks, team, votes } from "./fixtures/webp3";

const members5 = [U.minji, U.seojun, U.haeun, U.me, U.doyun];
const ctx = (over: Partial<CaseContext> = {}): CaseContext => ({ now: NOW, memberUids: members5, tasks, vote: null, ...over });

const evidenceAt = (now: number) => computeEvidence(tasks, meetings, [], now, U.doyun);

/** 재청까지 끝난 c1 (4.4 예시의 현재 상태) */
function defenseCase(): Case {
  const r = caseTransition(
    proposedCase(evidenceAt(PROPOSED_AT)),
    { type: "second", by: U.seojun, evidence: evidenceAt(SECONDED_AT) },
    ctx({ now: SECONDED_AT }),
  );
  if (!r.ok) throw new Error(r.code);
  return r.case;
}

const T = (id: string): Task => tasks.find((t) => t.id === id) as Task;

describe("기한 계산", () => {
  it("소명 기한 = 재청 + 72시간이 속한 날 23:59:59 (11/25 13:40 → 11/28 23:59)", () => {
    const d = defenseDueAt(SECONDED_AT);
    expect(d).toBe(dueAtFromDateKey("2026-11-28"));
    expect(formatRemaining(d, NOW)).toBe("2일 9시간 남음");
    expect(voteAvailableAt({ defenseDueAt: d })).toBe(kstMs(2026, 11, 29, 0, 0));
    expect(reviewDueAt(d)).toBe(d + 7 * DAY);
  });

  it("72시간 뒤가 정확히 자정이면 그날 23:59까지 (72시간 이상 보장)", () => {
    const seconded = kstMs(2026, 11, 25, 0, 0);
    expect(defenseDueAt(seconded)).toBe(dueAtFromDateKey("2026-11-28"));
    const late = kstMs(2026, 11, 25, 23, 59);
    expect(defenseDueAt(late)).toBe(dueAtFromDateKey("2026-11-28"));
    expect(defenseDueAt(late) - late).toBeGreaterThanOrEqual(72 * HOUR);
  });
});

describe("computeEvidence (4.4 도윤 사례)", () => {
  it("근거 2종류: 자료 조사 정리(수락 · 기한 지남) + 회의 연속 불참(2 · 3 · 4차)", () => {
    const ev = evidenceAt(NOW);
    const groups = groupEvidence(ev);
    expect(groups.map((g) => g.title)).toEqual(["수락한 할 일 마감 지남", "회의 연속 불참"]);
    expect(groups[0].items.map((e) => e.refId)).toEqual(["k6"]);
    expect(groups[0].items[0]).toMatchObject({
      key: "task:k6",
      label: "자료 조사 정리",
      detail: "11/17 (화) 수락 · 마감 11/23 (월) · 미완료",
    });
    expect(groups[1].items.map((e) => e.refId)).toEqual(["m2", "m3", "m4"]);
  });

  it("수락 대기인 '발표 대본 초안'은 근거가 아니다", () => {
    expect(evidenceAt(NOW).some((e) => e.refId === "k1")).toBe(false);
    const accepted = tasks.map((t) => (t.id === "k1" ? { ...t, acceptance: "accepted" as const, acceptedAt: kstMs(2026, 11, 21) } : t));
    // 수락했다면: 11/25 마감 + 24시간 = 11/26 23:59:59.999 → 오늘 14:30에는 아직, 다음 날엔 근거
    expect(computeEvidence(accepted, [], [], NOW, U.doyun).map((e) => e.refId)).toEqual(["k6"]);
    expect(computeEvidence(accepted, [], [], NOW + DAY, U.doyun).map((e) => e.refId)).toEqual(["k6", "k1"]);
  });

  it("경고 시점(11/25 13:40)에도 같은 근거", () => {
    expect(evidenceAt(SECONDED_AT).map((e) => e.key)).toEqual(evidenceAt(NOW).map((e) => e.key));
  });

  it("마감 뒤 정확히 24시간이면 근거, 1ms 전이면 아님", () => {
    const due = T("k6").dueAt as number;
    expect(computeEvidence([T("k6")], [], [], due + 24 * HOUR, U.doyun)).toHaveLength(1);
    expect(computeEvidence([T("k6")], [], [], due + 24 * HOUR - 1, U.doyun)).toHaveLength(0);
  });

  it("마감 뒤에 수락했으면 수락 시각부터 24시간", () => {
    const due = T("k6").dueAt as number;
    const t = { ...T("k6"), acceptedAt: due + 10 * HOUR };
    expect(computeEvidence([t], [], [], due + 30 * HOUR, U.doyun)).toHaveLength(0);
    expect(computeEvidence([t], [], [], due + 34 * HOUR, U.doyun)).toHaveLength(1);
  });

  it("완료 · 보관 · 마감 없음 · 만들 때 이미 지난 마감은 근거가 아니다", () => {
    const base = T("k6");
    expect(computeEvidence([{ ...base, status: "done" }], [], [], NOW, U.doyun)).toHaveLength(0);
    expect(computeEvidence([{ ...base, archived: true }], [], [], NOW, U.doyun)).toHaveLength(0);
    expect(computeEvidence([{ ...base, dueAt: null }], [], [], NOW, U.doyun)).toHaveLength(0);
    expect(computeEvidence([{ ...base, createdAt: (base.dueAt as number) + 1 }], [], [], NOW, U.doyun)).toHaveLength(0);
  });

  it("스스로 맡은(self) 일도 근거", () => {
    const self = { ...T("k6"), acceptance: "self" as const };
    expect(computeEvidence([self], [], [], NOW, U.doyun)).toHaveLength(1);
  });

  it("잠기지 않은 회의는 세지 않는다 (4차 잠금 11/21 16:00 직전 → 2 · 3차만)", () => {
    const lock = meetings[3].attendanceLockAt;
    const before = computeEvidence([], meetings, [], lock - 1, U.doyun);
    expect(before.map((e) => e.refId)).toEqual(["m2", "m3"]);
    const twoOnly = meetings.filter((m) => m.id !== "m2");
    expect(computeEvidence([], twoOnly, [], lock - 1, U.doyun)).toHaveLength(0);
    expect(computeEvidence([], twoOnly, [], lock, U.doyun).map((e) => e.refId)).toEqual(["m3", "m4"]);
  });

  it("최근 회의에 참석했으면 연속이 끊긴다 (하은: 2차만 불참)", () => {
    expect(computeEvidence([], meetings, [], NOW, U.haeun)).toHaveLength(0);
    const m5: Meeting = { ...meetings[0], id: "m5", heldAt: kstMs(2026, 11, 24, 16), attendanceLockAt: kstMs(2026, 11, 25, 16), attendance: { [U.doyun]: "present" } };
    expect(computeEvidence([], [...meetings, m5], [], NOW, U.doyun)).toHaveLength(0);
  });

  it("이미 쓴 근거는 다시 못 쓴다 (규칙 12)", () => {
    const used = ["task:k6", "meeting:m2", "meeting:m3"];
    const ev = computeEvidence(tasks, meetings, used, NOW, U.doyun);
    expect(ev).toHaveLength(0); // 4차만 새것 → 연속 2회 미만
    const used2 = ["meeting:m2"];
    expect(computeEvidence([], meetings, used2, NOW, U.doyun).map((e) => e.refId)).toEqual(["m3", "m4"]);
  });

  it("usedEvidenceKeys는 같은 대상자의 사건만 모은다", () => {
    const c = defenseCase();
    expect([...usedEvidenceKeys([c], U.doyun)].sort()).toEqual(["meeting:m2", "meeting:m3", "meeting:m4", "task:k6"]);
    expect(usedEvidenceKeys([c], U.me).size).toBe(0);
  });

  it("참고 기록: 수락 대기 6일째 · 투표 참여 1/5", () => {
    expect(referenceNotes(U.doyun, tasks, votes, NOW)).toEqual([
      "발표 대본 초안 · 11/20 (금) 배정 · 수락 대기 6일째. 본인이 수락하지 않은 일이라 근거에 포함되지 않아요.",
      "투표 참여 1/5회",
    ]);
  });
});

describe("발의 가능 여부 checkProposal", () => {
  const base = {
    now: NOW,
    proposerUid: U.minji,
    targetUid: U.doyun,
    team,
    cases: [] as Case[],
    evidence: evidenceAt(NOW),
  };

  it("근거가 있으면 가능", () => {
    expect(checkProposal(base)).toEqual({ allowed: true, reasonCode: null, availableAt: null });
  });

  it("자기 자신 · 팀원이 아닌 대상 · 삭제 예정 팀", () => {
    expect(checkProposal({ ...base, targetUid: U.minji }).reasonCode).toBe("FORBIDDEN");
    expect(checkProposal({ ...base, targetUid: "u-x" }).reasonCode).toBe("NOT_FOUND");
    expect(checkProposal({ ...base, team: { ...team, status: "pendingDelete" } }).reasonCode).toBe("TEAM_PENDING_DELETE");
  });

  it("진행 중 사건이 있으면 1건 제한 (대상자의 맞발의도 막힘)", () => {
    const active = defenseCase();
    expect(checkProposal({ ...base, cases: [active] }).reasonCode).toBe("CASE_ACTIVE_EXISTS");
    expect(checkProposal({ ...base, proposerUid: U.doyun, targetUid: U.minji, cases: [active] }).reasonCode).toBe("CASE_ACTIVE_EXISTS");
  });

  it("쿨다운 경계: cooldownUntil 시각부터 가능", () => {
    const closed = { ...defenseCase(), status: "rejected" as const, cooldownUntil: NOW + 1 };
    expect(checkProposal({ ...base, cases: [closed] })).toEqual({ allowed: false, reasonCode: "CASE_COOLDOWN", availableAt: NOW + 1 });
    expect(checkProposal({ ...base, cases: [{ ...closed, cooldownUntil: NOW }] }).allowed).toBe(true);
    expect(checkProposal({ ...base, targetUid: U.me, cases: [closed], evidence: base.evidence }).reasonCode).toBeNull();
  });

  it("발표일(12/10) 3일 전인 12/7 00:00부터 막힘", () => {
    expect(checkProposal({ ...base, now: kstMs(2026, 12, 6, 23, 59) }).allowed).toBe(true);
    expect(checkProposal({ ...base, now: kstMs(2026, 12, 7, 0, 0) }).reasonCode).toBe("CASE_TOO_LATE");
    expect(checkProposal({ ...base, now: kstMs(2026, 12, 11, 0, 0) }).reasonCode).toBe("CASE_TOO_LATE");
  });

  it("근거 없음", () => {
    expect(checkProposal({ ...base, evidence: [] }).reasonCode).toBe("CASE_NO_EVIDENCE");
    expect(proposalBlockMessage("CASE_NO_EVIDENCE", null)).toContain("연속 2회 불참");
    expect(proposalBlockMessage("CASE_COOLDOWN", kstMs(2026, 12, 8, 9, 0))).toBe("12/8 (화) 09:00부터 새 경고를 올릴 수 있어요.");
  });

  it("사유 20~300자", () => {
    expect(isValidReason("가".repeat(19))).toBe(false);
    expect(isValidReason(`  ${"가".repeat(20)}  `)).toBe(true);
    expect(isValidReason("가".repeat(300))).toBe(true);
    expect(isValidReason("가".repeat(301))).toBe(false);
  });

  it("createCase: 재청 기한 = 발의 + 48시간", () => {
    const c = createCase({ id: "c9", targetUid: U.doyun, targetNickname: "도윤", proposerUid: U.minji, reason: "  사유  ", evidence: [], now: PROPOSED_AT });
    expect(c.status).toBe("proposed");
    expect(c.secondDueAt).toBe(PROPOSED_AT + 48 * HOUR);
    expect(c.reason).toBe("사유");
  });
});

describe("caseTransition — 재청", () => {
  it("다른 팀원 재청 → 소명 기간, 근거 고정, 근거 카드 잠금", () => {
    const r = caseTransition(proposedCase(), { type: "second", by: U.seojun, evidence: evidenceAt(SECONDED_AT) }, ctx({ now: SECONDED_AT }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.case.status).toBe("defense");
    expect(r.case.seconderUid).toBe(U.seojun);
    expect(r.case.defenseStartedAt).toBe(SECONDED_AT);
    expect(r.case.defenseDueAt).toBe(dueAtFromDateKey("2026-11-28"));
    expect(r.case.reviewDueAt).toBe((dueAtFromDateKey("2026-11-28") as number) + 7 * DAY);
    expect(r.case.evidence).toHaveLength(4);
    expect(r.logs).toEqual(["case.second"]);
    expect(r.lockTaskIds).toEqual(["k6"]);
  });

  it("발의자 · 대상자 · 팀원 아닌 사람은 재청 불가", () => {
    for (const by of [U.minji, U.doyun, "u-x"]) {
      const r = caseTransition(proposedCase(), { type: "second", by, evidence: evidenceAt(SECONDED_AT) }, ctx({ now: SECONDED_AT }));
      expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
    }
  });

  it("48시간 경계: 직전은 가능, 정확히 48시간이면 소멸(synced)", () => {
    const c = proposedCase();
    const ok = caseTransition(c, { type: "second", by: U.seojun, evidence: evidenceAt(c.secondDueAt) }, ctx({ now: c.secondDueAt - 1 }));
    expect(ok.ok).toBe(true);
    const late = caseTransition(c, { type: "second", by: U.seojun, evidence: evidenceAt(c.secondDueAt) }, ctx({ now: c.secondDueAt }));
    expect(late.ok).toBe(false);
    if (late.ok) return;
    expect(late.code).toBe("CASE_WRONG_STATE");
    // 재청 전에 끝난 사건은 대상자 쿨다운 없음 (보안 리뷰 H3)
    expect(late.synced?.case).toMatchObject({ status: "lapsed", closedAt: c.secondDueAt, cooldownUntil: null });
    expect(late.synced?.logs).toEqual(["case.lapsed"]);
  });

  it("재청 시점에 근거가 사라졌으면 소멸", () => {
    const r = caseTransition(proposedCase(), { type: "second", by: U.seojun, evidence: [] }, ctx({ now: SECONDED_AT }));
    expect(r.ok && r.case.status).toBe("lapsed");
  });
});

describe("caseTransition — 소명 · 검토 · 해소", () => {
  it("대상자만 소명 작성, 1~1000자", () => {
    const c = defenseCase();
    const r = caseTransition(c, { type: "defense", by: U.doyun, body: " 알바 일정이 겹쳐 연락이 늦었습니다. " }, ctx());
    expect(r.ok && r.case.defense).toEqual({ body: "알바 일정이 겹쳐 연락이 늦었습니다.", updatedAt: NOW });
    expect(caseTransition(c, { type: "defense", by: U.minji, body: "x" }, ctx())).toMatchObject({ code: "FORBIDDEN" });
    expect(caseTransition(c, { type: "defense", by: U.doyun, body: "   " }, ctx())).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(caseTransition(c, { type: "defense", by: U.doyun, body: "가".repeat(1001) }, ctx())).toMatchObject({ code: "VALIDATION_FAILED" });
    expect(caseTransition(c, { type: "defense", by: U.doyun, body: "가".repeat(1000) }, ctx()).ok).toBe(true);
  });

  it("소명 기한 23:59:59.999까지는 소명 기간, 그다음 순간부터 검토", () => {
    const c = defenseCase();
    const due = c.defenseDueAt as number;
    const at = caseTransition(c, { type: "tick" }, ctx({ now: due }));
    expect(at.ok && at.case.status).toBe("defense");
    expect(at.ok && at.changed).toBe(false);
    const after = caseTransition(c, { type: "tick" }, ctx({ now: due + 1 }));
    expect(after.ok && after.case.status).toBe("review");
    expect(caseTransition(c, { type: "defense", by: U.doyun, body: "늦은 소명" }, ctx({ now: due + 1 }))).toMatchObject({ code: "CASE_WRONG_STATE" });
  });

  it("근거 과제를 완료하면 해소 (완료 시각으로 종료, 쿨다운 7일, 잠금 해제)", () => {
    const c = defenseCase();
    const doneAt = kstMs(2026, 11, 27, 21, 10);
    const finished = tasks.map((t) => (t.id === "k6" ? { ...t, status: "done" as const, completedAt: doneAt } : t));
    const r = caseTransition(c, { type: "tick" }, ctx({ now: doneAt + 5 * 60_000, tasks: finished }));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.case).toMatchObject({ status: "resolved", closedAt: doneAt, cooldownUntil: doneAt + COOLDOWN });
    expect(r.logs).toEqual(["case.resolved"]);
    expect(r.unlockTaskIds).toEqual(["k6"]);
  });

  it("근거가 회의 불참뿐이면 자동 해소되지 않는다", () => {
    const c = { ...defenseCase(), evidence: defenseCase().evidence.filter((e) => e.kind === "meeting_absence") };
    const r = caseTransition(c, { type: "tick" }, ctx());
    expect(r.ok && r.case.status).toBe("defense");
  });

  it("검토 기간 끝(reviewDueAt)까지 유지, 그 뒤 소멸 (종료 시각 = 기한)", () => {
    const c = defenseCase();
    const rd = c.reviewDueAt as number;
    const at = caseTransition(c, { type: "tick" }, ctx({ now: rd }));
    expect(at.ok && at.case.status).toBe("review");
    const after = caseTransition(c, { type: "tick" }, ctx({ now: rd + 1 }));
    expect(after.ok && after.case).toMatchObject({ status: "lapsed", closedAt: rd, cooldownUntil: rd + COOLDOWN });
    expect(after.ok && after.logs).toEqual(["case.lapsed"]);
  });

  it("검토 기간에 발의자 · 재청자가 종결 → 해소됨", () => {
    const c = defenseCase();
    const t = kstMs(2026, 11, 30, 10, 0);
    const r = caseTransition(c, { type: "close", by: U.seojun }, ctx({ now: t }));
    expect(r.ok && r.case).toMatchObject({ status: "resolved", closedAt: t });
    expect(caseTransition(c, { type: "close", by: U.haeun }, ctx({ now: t }))).toMatchObject({ code: "FORBIDDEN" });
    expect(caseTransition(c, { type: "close", by: U.minji }, ctx())).toMatchObject({ code: "CASE_WRONG_STATE" });
  });
});

describe("caseTransition — 추방 투표", () => {
  const OPEN = kstMs(2026, 11, 29, 9, 0);

  it("소명 기간에는 못 열고, 11/29 00:00부터 발의자 · 재청자가 연다", () => {
    const c = defenseCase();
    expect(caseTransition(c, { type: "openVote", by: U.minji, voteId: "kv" }, ctx())).toMatchObject({ code: "CASE_WRONG_STATE" });
    const r = caseTransition(c, { type: "openVote", by: U.minji, voteId: "kv" }, ctx({ now: kstMs(2026, 11, 29, 0, 0) }));
    expect(r.ok && r.case).toMatchObject({ status: "voting", voteId: "kv" });
    expect(r.ok && r.logs).toEqual(["case.vote_open"]);
    expect(caseTransition(c, { type: "openVote", by: U.haeun, voteId: "kv" }, ctx({ now: OPEN }))).toMatchObject({ code: "FORBIDDEN" });
  });

  it("팀원 4명 미만이면 TEAM_TOO_SMALL (4명이면 가능)", () => {
    const c = defenseCase();
    const three = [U.minji, U.seojun, U.doyun];
    expect(caseTransition(c, { type: "openVote", by: U.minji, voteId: "kv" }, ctx({ now: OPEN, memberUids: three }))).toMatchObject({ code: "TEAM_TOO_SMALL" });
    const four = [U.minji, U.seojun, U.haeun, U.doyun];
    expect(caseTransition(c, { type: "openVote", by: U.minji, voteId: "kv" }, ctx({ now: OPEN, memberUids: four })).ok).toBe(true);
  });

  it("makeKickVote: 대상자 뺀 4명, 정족수 4, 익명, 48시간, 결과는 마감 뒤", () => {
    const v = makeKickVote(defenseCase(), members5, U.minji, OPEN);
    expect(v).toMatchObject({ type: "kick", anonymous: true, resultVisibility: "afterClose", quorum: 4, caseId: "c1", closesAt: kstMs(2026, 12, 1, 9, 0), tally: {} });
    expect(v.eligibleUids).toEqual([U.minji, U.seojun, U.haeun, U.me]);
    expect(v.options.map((o) => o.id)).toEqual(["yes", "no"]);
  });

  function voting(): Case {
    const r = caseTransition(defenseCase(), { type: "openVote", by: U.minji, voteId: "kv" }, ctx({ now: OPEN }));
    if (!r.ok) throw new Error(r.code);
    return r.case;
  }
  const CLOSE = kstMs(2026, 12, 1, 9, 0);

  it("가결 → passed, 쿨다운 없음", () => {
    const r = caseTransition(voting(), { type: "tick" }, ctx({ now: CLOSE + 1000, vote: { outcome: "passed", closedAt: CLOSE } }));
    expect(r.ok && r.case).toMatchObject({ status: "passed", closedAt: CLOSE, cooldownUntil: null });
    expect(r.ok && r.logs).toEqual(["case.passed"]);
    expect(r.ok && r.unlockTaskIds).toEqual(["k6"]);
  });

  it("부결 → 12/8 (화) 09:00까지 새 경고 불가", () => {
    const r = caseTransition(voting(), { type: "tick" }, ctx({ now: CLOSE + 1000, vote: { outcome: "rejected", closedAt: CLOSE } }));
    expect(r.ok && r.case.status).toBe("rejected");
    expect(r.ok && formatShortDateTime(r.case.cooldownUntil as number)).toBe("12/8 (화) 09:00");
  });

  it("투표 무효(투표권자 3명 미만) → 소멸", () => {
    const r = caseTransition(voting(), { type: "tick" }, ctx({ now: CLOSE, vote: { outcome: "void_quorum", closedAt: CLOSE } }));
    expect(r.ok && r.case.status).toBe("lapsed");
  });

  it("결과 전에는 그대로, 투표 중에는 철회 불가 · 근거 완료로도 해소 안 됨", () => {
    const v = voting();
    const r = caseTransition(v, { type: "tick" }, ctx({ now: CLOSE - 1 }));
    expect(r.ok && r.case.status).toBe("voting");
    expect(caseTransition(v, { type: "withdraw", by: U.minji }, ctx({ now: OPEN }))).toMatchObject({ code: "CASE_WRONG_STATE" });
    const finished = tasks.map((t) => (t.id === "k6" ? { ...t, status: "done" as const, completedAt: OPEN } : t));
    expect(caseTransition(v, { type: "tick" }, ctx({ now: OPEN + 1, tasks: finished })).ok).toBe(true);
    const still = caseTransition(v, { type: "tick" }, ctx({ now: OPEN + 1, tasks: finished }));
    expect(still.ok && still.case.status).toBe("voting");
  });
});

describe("caseTransition — 철회 · 대상자 탈퇴", () => {
  it("발의자는 투표 전 언제든 철회 (재청 뒤면 대상자 쿨다운 7일, 재청 전이면 없음 — 보안 리뷰 H3)", () => {
    for (const c of [proposedCase(), defenseCase()]) {
      const r = caseTransition(c, { type: "withdraw", by: U.minji }, ctx({ now: SECONDED_AT + HOUR }));
      const cooldown = c.seconderUid === null ? null : SECONDED_AT + HOUR + COOLDOWN;
      expect(r.ok && r.case).toMatchObject({ status: "withdrawn", cooldownUntil: cooldown });
      expect(caseTransition(c, { type: "withdraw", by: U.seojun }, ctx({ now: SECONDED_AT + HOUR }))).toMatchObject({ code: "FORBIDDEN" });
    }
  });

  it("대상자가 팀을 나가면 어느 단계든 target_left (쿨다운 없음)", () => {
    const left = members5.filter((u) => u !== U.doyun);
    for (const c of [proposedCase(), defenseCase()]) {
      const r = caseTransition(c, { type: "tick" }, ctx({ memberUids: left }));
      expect(r.ok && r.case).toMatchObject({ status: "target_left", cooldownUntil: null });
      expect(r.ok && r.logs).toEqual(["case.target_left"]);
    }
  });
});

describe("caseTransition — 상태 × 행동 표", () => {
  const terminal: CaseStatus[] = ["passed", "rejected", "resolved", "withdrawn", "lapsed", "target_left"];
  const actions: CaseAction[] = [
    { type: "second", by: U.seojun, evidence: evidenceAt(NOW) },
    { type: "defense", by: U.doyun, body: "소명" },
    { type: "withdraw", by: U.minji },
    { type: "close", by: U.minji },
    { type: "openVote", by: U.minji, voteId: "kv" },
  ];

  it("끝난 사건에는 어떤 행동도 CASE_WRONG_STATE, tick은 변화 없음", () => {
    for (const status of terminal) {
      const c: Case = { ...defenseCase(), status, closedAt: NOW, cooldownUntil: null };
      for (const a of actions) {
        expect(caseTransition(c, a, ctx()), `${status} × ${a.type}`).toMatchObject({ ok: false, code: "CASE_WRONG_STATE" });
      }
      const t = caseTransition(c, { type: "tick" }, ctx({ now: NOW + 100 * DAY }));
      expect(t.ok && t.changed).toBe(false);
    }
  });

  it("진행 중 단계별 허용 행동", () => {
    const table: [CaseStatus, CaseAction["type"], boolean][] = [
      ["proposed", "second", true], ["proposed", "defense", false], ["proposed", "withdraw", true], ["proposed", "close", false], ["proposed", "openVote", false],
      ["defense", "second", false], ["defense", "defense", true], ["defense", "withdraw", true], ["defense", "close", false], ["defense", "openVote", false],
      ["review", "second", false], ["review", "defense", false], ["review", "withdraw", true], ["review", "close", true], ["review", "openVote", true],
      ["voting", "second", false], ["voting", "defense", false], ["voting", "withdraw", false], ["voting", "close", false], ["voting", "openVote", false],
    ];
    const at: Record<string, Case> = {
      proposed: proposedCase(evidenceAt(PROPOSED_AT)),
      defense: defenseCase(),
      review: { ...defenseCase(), status: "review" },
      voting: { ...defenseCase(), status: "voting", voteId: "kv" },
    };
    for (const [status, type, allowed] of table) {
      const a = actions.find((x) => x.type === type) as CaseAction;
      const r = caseTransition(at[status], a, ctx({ now: SECONDED_AT + HOUR }));
      expect(r.ok, `${status} × ${type}`).toBe(allowed);
    }
  });
});

describe("화면용", () => {
  it("상태 배지 · 단계 · 남은 기한", () => {
    const c = defenseCase();
    expect(caseStatusLabel(c.status)).toBe("해명 기간");
    expect(caseStep(c.status)).toBe(3);
    expect(formatRemaining(currentDeadline(c) as number, NOW)).toBe("2일 9시간 남음");
    expect(caseStep("passed")).toBe(6);
  });

  it("보는 사람별 버튼 (화면 8)", () => {
    const c = defenseCase();
    const minji = caseViewerActions(c, U.minji, ctx());
    expect(minji).toMatchObject({ canWithdraw: true, canOpenVote: false, isDriver: true, openVoteAvailableAt: kstMs(2026, 11, 29, 0, 0) });
    expect(caseViewerActions(c, U.haeun, ctx())).toMatchObject({ isDriver: false, canWithdraw: false, canOpenVote: false });
    expect(caseViewerActions(c, U.doyun, ctx())).toMatchObject({ canWriteDefense: true, isDriver: false });
    expect(caseViewerActions(c, U.seojun, ctx({ now: kstMs(2026, 11, 29, 0, 0) }))).toMatchObject({ canOpenVote: true, canClose: true });
  });
});

describe("보안 리뷰 반영", () => {
  it("C1 지난 시각으로 만든(backdated) 회의는 연속 불참 근거에서 빠진다", () => {
    const absentTwice = meetings.map((m) => ({ ...m, attendance: { ...m.attendance, [U.doyun]: "absent" as const } }));
    const base = computeEvidence(tasks, absentTwice, [], NOW, U.doyun).filter((e) => e.kind === "meeting_absence");
    expect(base.length).toBeGreaterThanOrEqual(2);
    const backdated = absentTwice.map((m) => ({ ...m, backdated: true }));
    expect(computeEvidence(tasks, backdated, [], NOW, U.doyun).filter((e) => e.kind === "meeting_absence")).toEqual([]);
    // backdated 표시가 없는 예전 문서도 createdAt으로 판정
    const old = absentTwice.map((m) => ({ ...m, createdAt: m.heldAt + 2 * HOUR }));
    expect(old.every((m) => !isEvidenceMeeting(m))).toBe(true);
  });

  it("C1 남이 잠금 직전에 바꾼 참석은 본인 고침 시간(12시간)이 지나야 근거가 된다", () => {
    const m = meetings[0];
    const lastMinute = { ...m, attendance: { [U.doyun]: "absent" as const }, attendanceMarks: { [U.doyun]: { by: U.minji, at: m.attendanceLockAt - 60_000 } } };
    expect(personalLockAt(lastMinute, U.doyun)).toBe(m.attendanceLockAt - 60_000 + 12 * HOUR);
    expect(personalLockAt({ ...lastMinute, attendanceMarks: { [U.doyun]: { by: U.doyun, at: m.attendanceLockAt - 60_000 } } }, U.doyun)).toBe(m.attendanceLockAt);
  });

  it("H3 재청 전에 끝난 사건의 근거는 '이미 쓴 근거'가 아니고, 발의자 본인만 7일 쿨다운", () => {
    const ev = evidenceAt(PROPOSED_AT);
    const withdrawn = { ...proposedCase(ev), status: "withdrawn" as const, closedAt: PROPOSED_AT + HOUR, cooldownUntil: null };
    expect(usedEvidenceKeys([withdrawn], U.doyun).size).toBe(0);
    const seconded = { ...withdrawn, seconderUid: U.seojun };
    expect(usedEvidenceKeys([seconded], U.doyun).size).toBe(ev.length);
    const now = PROPOSED_AT + 2 * HOUR;
    const evidence = computeEvidence(tasks, meetings, [], now, U.doyun);
    const other = checkProposal({ now, proposerUid: U.seojun, targetUid: U.doyun, team, cases: [withdrawn], evidence });
    expect(other.allowed).toBe(true);
    const same = checkProposal({ now, proposerUid: withdrawn.proposerUid, targetUid: U.doyun, team, cases: [withdrawn], evidence });
    expect(same).toMatchObject({ allowed: false, reasonCode: "CASE_COOLDOWN", availableAt: PROPOSED_AT + HOUR + COOLDOWN });
  });

  it("H5 재청 · 투표권 · 4명 판정은 발의 시점 팀원 ∩ 지금 팀원", () => {
    const snap = [U.minji, U.seojun, U.doyun];
    const c = { ...proposedCase(evidenceAt(PROPOSED_AT)), memberSnapshot: snap };
    expect(caseMembers(c, [...snap, U.haeun])).toEqual(snap);
    const r = caseTransition(c, { type: "second", by: U.haeun, evidence: evidenceAt(SECONDED_AT) }, ctx({ now: SECONDED_AT, memberUids: [...snap, U.haeun] }));
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
    const vote = makeKickVote({ ...defenseCase(), memberSnapshot: [U.minji, U.seojun, U.haeun, U.doyun] }, members5, U.minji, NOW);
    expect(vote.eligibleUids).not.toContain(U.me);
  });

  it("H6 · N6 발표일을 당겨도 최근 7일 안에 있던 가장 늦은 발표일로 '3일 전'을 본다", () => {
    const now = NOW;
    const t = { dueAt: now + 2 * DAY, dueAtPrev: now + 20 * DAY, dueAtChangedAt: now - HOUR };
    expect(effectiveDueForProposal(t, now)).toBe(now + 20 * DAY);
    expect(effectiveDueForProposal({ ...t, dueAtChangedAt: now - 25 * HOUR }, now)).toBe(now + 20 * DAY); // 24시간 뒤에도 (N6)
    expect(effectiveDueForProposal({ ...t, dueAtChangedAt: now - 8 * DAY }, now)).toBe(now + 2 * DAY); // 7일이 지나면 지금 값
    expect(effectiveDueForProposal({ dueAt: now + 2 * DAY }, now)).toBe(now + 2 * DAY);
    // 30일 → 없음 → 모레: 이력의 "없음"은 건너뛰고 30일 기준
    const hist = { dueAt: now + 2 * DAY, dueAtHistory: [{ dueAt: now + 30 * DAY, replacedAt: now - 3 * DAY }, { dueAt: null, replacedAt: now - DAY }] };
    expect(effectiveDueForProposal(hist, now)).toBe(now + 30 * DAY);
    expect(effectiveDueForProposal({ ...hist, dueAt: null }, now)).toBeNull();
  });
});
