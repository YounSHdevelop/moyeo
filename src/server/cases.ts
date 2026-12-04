import "server-only";
// 경고 사건 서버 로직 (API #19~27, 기획서 3.4 · 8.4 · 9.1). Route Handler는 이 함수들을 부르기만 한다.
// 규칙 판정은 전부 domain/case.ts의 순수 함수(computeEvidence · checkProposal · caseTransition)가 하고,
// 여기서는 트랜잭션 안에서 읽기 → 판정 → 저장 + 기록만 한다. 트랜잭션은 모든 읽기가 쓰기보다 먼저다.
//
// 투표 에이전트와의 계약: applyKickVoteResult(tx, teamId, vote, decision, now) — 시그니처 고정.
import type { DocumentReference, QuerySnapshot, Transaction } from "firebase-admin/firestore";
import type { z } from "zod";
import {
  ACTIVE_CASE_STATUSES,
  caseTransition,
  checkProposal,
  computeEvidence,
  createCase,
  evidenceTaskIds,
  isCaseActive,
  makeKickVote,
  proposalBlockMessage,
  referenceNotes,
  usedEvidenceKeys,
  type CaseAction,
  type CaseContext,
  type CaseLogType,
  type CaseTransitionOk,
  type ProposalBlock,
} from "@/domain/case";
import { caseSchema, meetingSchema, memberSchema, taskSchema, voteSchema } from "@/domain/schemas";
import type { Case, CaseEvidence, CaseStatus, Member, Ms, Task, Team, Uid, Vote, VoteOutcome } from "@/domain/types";
import type { Decision } from "@/domain/vote";
import { normalizeTimestamps } from "@/lib/normalize";
import { adminDb } from "./admin";
import { assertTeamActive, requireMember } from "./auth";
import { readDoc, readTeam, snapToData, toFirestore, ts } from "./docs";
import { apiError, validationError, type ErrorCode } from "./http";
import { appendLog } from "./logs";

/* ── 경로 · 변환 ─────────────────────────────────────────── */

const teamRefOf = (teamId: string) => adminDb().collection("teams").doc(teamId);
const casesOf = (teamRef: DocumentReference) => teamRef.collection("cases");

/** 컬렉션 조회 결과 → 검증된 값. 형식이 틀린 문서는 건너뛴다(다른 기능의 문서 하나 때문에 사건 처리가 멈추지 않게) */
function parseDocs<T>(snap: QuerySnapshot, schema: z.ZodType<T>): T[] {
  const out: T[] = [];
  for (const d of snap.docs) {
    const r = schema.safeParse(normalizeTimestamps({ id: d.id, ...d.data() }));
    if (r.success) out.push(r.data);
    else console.warn(`[cases] ${d.ref.path} 문서 형식이 맞지 않아 건너뛰었어요.`, r.error.issues[0]);
  }
  return out;
}

/** Case → Firestore 문서 (ms → Timestamp, 중첩 포함) */
export function caseToFirestore(c: Case): Record<string, unknown> {
  const out = toFirestore(c, ["proposedAt", "secondDueAt", "defenseStartedAt", "defenseDueAt", "reviewDueAt", "closedAt", "cooldownUntil"]);
  out.evidence = c.evidence.map((e) => ({ ...e, at: ts(e.at) }));
  out.defense = c.defense ? { body: c.defense.body, updatedAt: ts(c.defense.updatedAt) } : null;
  return out;
}

/** 추방 투표 문서 → Firestore */
export function voteToFirestore(v: Omit<Vote, "id">): Record<string, unknown> {
  const out = toFirestore(v as Vote, ["closesAt", "createdAt"]);
  out.result = v.result ? { ...v.result, finalizedAt: ts(v.result.finalizedAt) } : null;
  return out;
}

/** 기록의 대상 이름: "도윤님에 대한 경고" (활동 기록 · 리포트에서 그대로 쓴다) */
export function caseLabel(c: Pick<Case, "targetNickname">): string {
  return `${c.targetNickname}님에 대한 경고`;
}

/* ── 사건 하나를 판정하는 데 필요한 것 (트랜잭션 읽기) ───── */

interface CaseWorld {
  teamId: string;
  teamRef: DocumentReference;
  team: Team;
  /** 나간 · 추방된 사람 포함 */
  members: Member[];
  c: Case;
  /** 근거가 된 할 일 중 지금 있는 것 */
  evidenceTasks: Task[];
  /** 대상자가 담당인 할 일 (가결 시 담당 해제) */
  targetTasks: Task[];
  /** 추방 투표 문서 (voteId가 있고 readVote일 때) */
  vote: Vote | null;
}

async function readCaseWorld(
  tx: Transaction,
  teamId: string,
  caseId: string,
  opts: { readVote?: boolean } = {},
): Promise<CaseWorld | null> {
  const teamRef = teamRefOf(teamId);
  const team = await readTeam(teamRef, tx);
  if (!team) return null;
  const c = await readDoc(casesOf(teamRef).doc(caseId), caseSchema, tx);
  if (!c) return null;
  const members = parseDocs(await tx.get(teamRef.collection("members")), memberSchema);
  const ids = evidenceTaskIds(c);
  const evidenceSnaps = ids.length ? await tx.getAll(...ids.map((id) => teamRef.collection("tasks").doc(id))) : [];
  const evidenceTasks: Task[] = [];
  for (const s of evidenceSnaps) {
    if (!s.exists) continue;
    const r = taskSchema.safeParse(normalizeTimestamps({ id: s.id, ...s.data() }));
    if (r.success) evidenceTasks.push(r.data);
  }
  const targetTasks = parseDocs(await tx.get(teamRef.collection("tasks").where("assigneeUid", "==", c.targetUid)), taskSchema);
  let vote: Vote | null = null;
  if (opts.readVote !== false && c.voteId) {
    vote = await readDoc(teamRef.collection("votes").doc(c.voteId), voteSchema, tx);
  }
  return { teamId, teamRef, team, members, c, evidenceTasks, targetTasks, vote };
}

/** 확정된 투표 → 사건 상태 기계에 넣을 결과. 아직 확정 전이면 null. 취소된 추방 투표는 무효로 본다 */
function voteOutcomeOf(v: Vote | null, now: Ms): { outcome: VoteOutcome; closedAt: Ms } | null {
  if (!v) return null;
  if (v.status === "cancelled") return { outcome: "void_quorum", closedAt: Math.min(now, v.closesAt) };
  if ((v.status !== "closed" && v.status !== "void") || !v.result) return null;
  return { outcome: v.result.outcome, closedAt: Math.min(v.result.finalizedAt, v.closesAt) };
}

function contextOf(w: CaseWorld, now: Ms): CaseContext {
  return { now, memberUids: w.team.memberUids, tasks: w.evidenceTasks, vote: voteOutcomeOf(w.vote, now) };
}

/* ── 저장 (사건 문서 · 근거 카드 잠금 · 기록 · 추방 효과) ── */

const LOG_DATA_STATUS = (c: Case) => ({ status: c.status, targetUid: c.targetUid });

/**
 * 전이 결과를 저장한다.
 * actorFrom: r.logs 중 이 인덱스부터는 actor가 한 일(그 앞은 시간 경과 → "system")
 */
function writeTransition(
  tx: Transaction,
  w: CaseWorld,
  r: CaseTransitionOk,
  now: Ms,
  actor: Uid | null,
  actorFrom: number,
  extraLogData: Record<string, string | number | boolean | null> = {},
): void {
  const next = r.case;
  const caseRef = casesOf(w.teamRef).doc(next.id);

  // 1) 기록 (가결이면 팀에서 제외 기록도)
  r.logs.forEach((type, i) => {
    appendLog(tx, w.teamId, {
      type,
      actorUid: actor !== null && i >= actorFrom ? actor : "system",
      targetType: "case",
      targetId: next.id,
      targetLabel: caseLabel(next),
      data: { ...LOG_DATA_STATUS(next), ...(i >= actorFrom ? extraLogData : {}) },
    });
  });

  // 2) 사건 문서
  tx.set(caseRef, caseToFirestore(next));

  // 3) 할 일 수정 (같은 문서는 한 번에)
  const patches = new Map<string, Record<string, unknown>>();
  const patch = (id: string, p: Record<string, unknown>) => patches.set(id, { ...(patches.get(id) ?? {}), ...p });
  const byId = new Map(w.evidenceTasks.map((t) => [t.id, t]));
  for (const id of r.lockTaskIds) if (byId.has(id)) patch(id, { caseLock: next.id });
  for (const id of r.unlockTaskIds) if (byId.get(id)?.caseLock === next.id) patch(id, { caseLock: null });

  // 4) 가결 (규칙 15 · 19): 팀에서 제외, 맡던 미완료 일 담당 해제, 팀장이면 가장 먼저 들어온 팀원에게 위임
  if (next.status === "passed" && w.c.status !== "passed") {
    const target = next.targetUid;
    const remaining = w.team.memberUids.filter((u) => u !== target);
    const nickname = w.members.find((m) => m.uid === target)?.nickname ?? next.targetNickname;
    const removedLogId = appendLog(tx, w.teamId, {
      type: "member.removed",
      actorUid: "system",
      targetType: "member",
      targetId: target,
      targetLabel: nickname,
      data: { caseId: next.id, voteId: next.voteId },
    });
    let newLeader: Uid | null = null;
    if (w.team.leaderUid === target) {
      newLeader =
        w.members
          .filter((m) => remaining.includes(m.uid))
          .sort((a, b) => a.joinedAt - b.joinedAt)[0]?.uid ?? null;
    }
    const teamPatch: Record<string, unknown> = {
      memberUids: remaining,
      removedUids: [...new Set([...w.team.removedUids, target])],
    };
    if (newLeader) teamPatch.leaderUid = newLeader;
    tx.update(w.teamRef, teamPatch);
    tx.update(w.teamRef.collection("members").doc(target), { status: "removed", leftAt: ts(now), role: "member" });
    if (newLeader) {
      tx.update(w.teamRef.collection("members").doc(newLeader), { role: "leader" });
      appendLog(tx, w.teamId, {
        type: "leader.transfer",
        actorUid: "system",
        targetType: "member",
        targetId: newLeader,
        targetLabel: w.members.find((m) => m.uid === newLeader)?.nickname ?? "",
        data: { from: target, to: newLeader, auto: true },
      });
    }
    for (const t of w.targetTasks) {
      if (t.status === "done" || t.archived) continue;
      patch(t.id, {
        assigneeUid: null,
        acceptance: "none",
        assignedBy: null,
        assignedAt: null,
        acceptedAt: null,
        updatedAt: ts(now),
        lastLogId: removedLogId,
      });
      if (t.caseLock === next.id) patch(t.id, { caseLock: null });
    }
  }

  for (const [id, p] of patches) tx.update(w.teamRef.collection("tasks").doc(id), p);
}

/* ── #26 · syncCases: 시간 경과 · 근거 해소 · 투표 결과 반영 ─ */

async function syncCaseInTx(tx: Transaction, teamId: string, caseId: string, now: Ms): Promise<CaseStatus | null> {
  const w = await readCaseWorld(tx, teamId, caseId);
  if (!w) return null;
  const r = caseTransition(w.c, { type: "tick" }, contextOf(w, now));
  if (r.ok && r.changed) writeTransition(tx, w, r, now, null, 0);
  return r.ok ? r.case.status : w.c.status;
}

/**
 * 팀의 진행 중 사건을 지금 시각에 맞춘다 (기한 경과 → 소멸 · 검토 진입, 근거 과제 완료 → 해소,
 * 확정된 추방 투표 결과 반영). 여러 번 불러도 결과가 같다(트랜잭션). 팀 동기화(#12)에서 부른다.
 * 마감이 지났지만 아직 확정 전인 추방 투표의 확정은 투표 쪽(#17)이 하고, 그 안에서 applyKickVoteResult가 불린다.
 */
export async function syncCases(teamId: string, now: Ms): Promise<{ changed: number }> {
  const snap = await casesOf(teamRefOf(teamId)).where("status", "in", [...ACTIVE_CASE_STATUSES]).get();
  let changed = 0;
  for (const d of snap.docs) {
    const before = d.get("status") as CaseStatus;
    const after = await adminDb().runTransaction((tx) => syncCaseInTx(tx, teamId, d.id, now));
    if (after !== null && after !== before) changed += 1;
  }
  return { changed };
}

/** #26 POST …/cases/{caseId}/sync — 팀원 */
export async function syncCase(uid: string, teamId: string, caseId: string, now: Ms): Promise<{ status: CaseStatus }> {
  return adminDb().runTransaction(async (tx) => {
    await requireMember(teamId, uid, tx);
    const status = await syncCaseInTx(tx, teamId, caseId, now);
    if (status === null) throw apiError("NOT_FOUND");
    return { status };
  });
}

/* ── 투표 ↔ 사건 계약 ─────────────────────────────────────── */

/** 트랜잭션별로 미리 읽어 둔 사건 (prepareKickVoteResult → applyKickVoteResult) */
const prepared = new WeakMap<Transaction, Map<string, CaseWorld | null>>();

/**
 * applyKickVoteResult가 쓸 문서를 미리 읽는다. 투표 마감 함수가 **자기 읽기를 하는 단계에서** 부르면,
 * applyKickVoteResult는 더 읽지 않고 쓰기만 한다(트랜잭션: 읽기 → 쓰기 순서).
 * 읽는 것: 팀 · 팀원 전체 · 사건 · 근거 할 일 · 대상자 담당 할 일. (투표 문서는 호출자가 이미 가지고 있으므로 읽지 않음)
 */
export async function prepareKickVoteResult(tx: Transaction, teamId: string, vote: Pick<Vote, "id" | "type" | "caseId">): Promise<void> {
  if (vote.type !== "kick" || !vote.caseId) return;
  const w = await readCaseWorld(tx, teamId, vote.caseId, { readVote: false });
  const map = prepared.get(tx) ?? new Map<string, CaseWorld | null>();
  map.set(vote.id, w);
  prepared.set(tx, map);
}

/**
 * 추방(kick) 투표가 마감될 때 투표 마감 함수(#17, server/votes.ts)가 같은 트랜잭션 안에서 부른다.
 * 사건 상태 갱신(가결 · 부결 · 무효 → 소멸), 가결이면 memberUids 제거 · removedUids 추가 ·
 * members/{uid}.status="removed" · 맡던 미완료 일 담당 해제 · 근거 카드 caseLock 해제 · 팀장이면 위임 · 기록.
 *
 * 읽기: 같은 tx로 prepareKickVoteResult를 먼저 불렀으면 이 함수는 **읽지 않는다**.
 *       부르지 않았으면 여기서 읽으므로, 그때는 호출자가 아직 아무것도 쓰지 않은 상태여야 한다.
 * 멱등: 사건이 이미 voting이 아니거나 다른 투표의 사건이면 아무것도 하지 않는다.
 * 종료 시각 = min(now, 투표 마감 시각) — 부결 쿨다운이 "마감 + 7일"이 되도록.
 */
export async function applyKickVoteResult(
  tx: Transaction,
  teamId: string,
  vote: Vote,
  decision: Decision,
  now: number,
): Promise<void> {
  if (vote.type !== "kick" || !vote.caseId) return;
  const cached = prepared.get(tx)?.get(vote.id);
  const w = cached !== undefined ? cached : await readCaseWorld(tx, teamId, vote.caseId, { readVote: false });
  if (!w || w.c.status !== "voting" || w.c.voteId !== vote.id) return;
  const ctx: CaseContext = {
    now,
    memberUids: w.team.memberUids,
    tasks: w.evidenceTasks,
    vote: { outcome: decision.outcome, closedAt: Math.min(now, vote.closesAt) },
  };
  const r = caseTransition(w.c, { type: "tick" }, ctx);
  if (r.ok && r.changed) writeTransition(tx, w, r, now, null, 0, { voteId: vote.id });
}

/* ── 공통: 사건에 대한 행동 (#21 ~ #25) ──────────────────── */

interface ActionOk {
  case: Case;
  voteId?: string;
  closesAt?: Ms;
}

const ACTION_ERRORS: Record<string, ErrorCode> = {
  FORBIDDEN: "FORBIDDEN",
  CASE_WRONG_STATE: "CASE_WRONG_STATE",
  TEAM_TOO_SMALL: "TEAM_TOO_SMALL",
  VALIDATION_FAILED: "VALIDATION_FAILED",
};

/**
 * 행동 하나를 트랜잭션으로 처리한다. 행동 전에 시간 경과로 바뀐 것이 있으면(예: 재청 기한이 지남)
 * 그것은 저장하고 409를 돌려준다 (9.1 #26: 먼저 반영된 쪽이 이긴다).
 */
async function runCaseAction(
  uid: string,
  teamId: string,
  caseId: string,
  now: Ms,
  build: (w: CaseWorld, tx: Transaction) => Promise<CaseAction>,
  after?: (tx: Transaction, w: CaseWorld, r: CaseTransitionOk) => Partial<ActionOk>,
): Promise<ActionOk> {
  type Outcome = { kind: "error"; code: ErrorCode } | { kind: "ok"; ok: ActionOk };
  const outcome = await adminDb().runTransaction(async (tx): Promise<Outcome> => {
    await requireMember(teamId, uid, tx);
    const w = await readCaseWorld(tx, teamId, caseId);
    if (!w) throw apiError("NOT_FOUND");
    const action = await build(w, tx); // 추가 읽기(재청의 근거 재계산)는 여기서
    const ctx = contextOf(w, now);
    const pre = caseTransition(w.c, { type: "tick" }, ctx);
    const r = caseTransition(w.c, action, ctx);
    if (!r.ok) {
      if (r.synced?.changed) writeTransition(tx, w, r.synced, now, null, 0);
      return { kind: "error", code: ACTION_ERRORS[r.code] ?? "CASE_WRONG_STATE" };
    }
    const extra = after ? after(tx, w, r) : {};
    writeTransition(tx, w, r, now, uid, pre.ok ? pre.logs.length : 0);
    return { kind: "ok", ok: { case: r.case, ...extra } };
  });
  if (outcome.kind === "error") {
    if (outcome.code === "VALIDATION_FAILED") throw validationError({ body: "소명은 1~1000자로 적어 주세요." });
    throw apiError(outcome.code);
  }
  return outcome.ok;
}

/* ── #19 경고 올리기 가능 여부 ─────────────────────────────── */

export interface Eligibility {
  allowed: boolean;
  reasonCode: string | null;
  availableAt: Ms | null;
  evidence: CaseEvidence[];
  notes: string[];
}

/** 시간 경과를 반영한 사건 목록 (읽기 전용 판정용 — 저장하지 않는다) */
function syncedView(cases: Case[], team: Team, tasks: Task[], votes: Vote[], now: Ms): Case[] {
  return cases.map((c) => {
    if (!isCaseActive(c.status)) return c;
    const vote = c.voteId ? (votes.find((v) => v.id === c.voteId) ?? null) : null;
    const r = caseTransition(c, { type: "tick" }, { now, memberUids: team.memberUids, tasks, vote: voteOutcomeOf(vote, now) });
    return r.ok ? r.case : c;
  });
}

export async function checkEligibility(uid: string, teamId: string, targetUid: string, now: Ms): Promise<Eligibility> {
  const { team, teamRef } = await requireMember(teamId, uid);
  if (!team.memberUids.includes(targetUid)) throw apiError("NOT_FOUND");
  const [casesSnap, tasksSnap, meetingsSnap, votesSnap] = await Promise.all([
    casesOf(teamRef).get(),
    teamRef.collection("tasks").get(),
    teamRef.collection("meetings").get(),
    teamRef.collection("votes").get(),
  ]);
  const tasks = parseDocs(tasksSnap, taskSchema);
  const votes = parseDocs(votesSnap, voteSchema);
  const cases = syncedView(parseDocs(casesSnap, caseSchema), team, tasks, votes, now);
  const meetings = parseDocs(meetingsSnap, meetingSchema);
  const evidence = computeEvidence(tasks, meetings, usedEvidenceKeys(cases, targetUid), now, targetUid);
  const check = checkProposal({ now, proposerUid: uid, targetUid, team, cases, evidence });
  if (check.reasonCode === "NOT_FOUND") throw apiError("NOT_FOUND");
  return {
    allowed: check.allowed,
    reasonCode: check.reasonCode,
    availableAt: check.availableAt,
    evidence,
    notes: referenceNotes(targetUid, tasks, votes, now),
  };
}

/* ── #20 발의 ─────────────────────────────────────────────── */

const BLOCK_ERROR: Record<ProposalBlock, ErrorCode> = {
  NOT_FOUND: "NOT_FOUND",
  FORBIDDEN: "FORBIDDEN",
  TEAM_PENDING_DELETE: "TEAM_PENDING_DELETE",
  CASE_ACTIVE_EXISTS: "CASE_ACTIVE_EXISTS",
  CASE_COOLDOWN: "CASE_COOLDOWN",
  CASE_TOO_LATE: "CASE_TOO_LATE",
  CASE_NO_EVIDENCE: "CASE_NO_EVIDENCE",
};

export async function proposeCase(
  uid: string,
  teamId: string,
  body: { targetUid: string; reason: string },
  now: Ms,
): Promise<{ caseId: string; status: "proposed"; secondDueAt: Ms }> {
  await requireMember(teamId, uid); // 팀원이 아니면 다른 일을 하기 전에 404
  await syncCases(teamId, now); // 기한이 지난 사건이 "진행 중"으로 남아 막지 않게 먼저 정리
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    const cases = parseDocs(await tx.get(casesOf(teamRef)), caseSchema);
    const targetSnap = await tx.get(teamRef.collection("members").doc(body.targetUid));
    const target = targetSnap.exists ? snapToData(targetSnap, memberSchema) : null;
    const tasks = parseDocs(await tx.get(teamRef.collection("tasks").where("assigneeUid", "==", body.targetUid)), taskSchema);
    const meetings = parseDocs(await tx.get(teamRef.collection("meetings")), meetingSchema);

    const evidence = computeEvidence(tasks, meetings, usedEvidenceKeys(cases, body.targetUid), now, body.targetUid);
    const check = checkProposal({ now, proposerUid: uid, targetUid: body.targetUid, team, cases, evidence });
    if (!check.allowed && check.reasonCode) {
      throw apiError(BLOCK_ERROR[check.reasonCode], proposalBlockMessage(check.reasonCode, check.availableAt));
    }
    if (!target) throw apiError("NOT_FOUND");

    const ref = casesOf(teamRef).doc();
    const c = createCase({
      id: ref.id,
      targetUid: body.targetUid,
      targetNickname: target.nickname,
      proposerUid: uid,
      reason: body.reason,
      evidence,
      now,
    });
    appendLog(tx, teamId, {
      type: "case.propose",
      actorUid: uid,
      targetType: "case",
      targetId: c.id,
      targetLabel: caseLabel(c),
      data: { status: c.status, targetUid: c.targetUid, evidence: evidence.length },
    });
    tx.set(ref, caseToFirestore(c));
    return { caseId: c.id, status: "proposed" as const, secondDueAt: c.secondDueAt };
  });
}

/* ── #21 재청 ─────────────────────────────────────────────── */

export async function secondCase(uid: string, teamId: string, caseId: string, now: Ms): Promise<{ status: "defense"; defenseDueAt: Ms }> {
  const r = await runCaseAction(uid, teamId, caseId, now, async (w, tx) => {
    // 근거를 다시 계산해 고정한다 (#21 ②③). 이 사건의 미리보기 근거는 "이미 쓴 근거"에서 뺀다
    const others = parseDocs(await tx.get(casesOf(w.teamRef)), caseSchema).filter((c) => c.id !== w.c.id);
    const meetings = parseDocs(await tx.get(w.teamRef.collection("meetings")), meetingSchema);
    const evidence = computeEvidence(w.targetTasks, meetings, usedEvidenceKeys(others, w.c.targetUid), now, w.c.targetUid);
    // 재청으로 잠글 근거 카드도 읽어 둔다 (새로 생긴 근거 카드 포함)
    const fresh = evidence.filter((e) => e.kind === "task_overdue" && !w.evidenceTasks.some((t) => t.id === e.refId));
    for (const e of fresh) {
      const t = w.targetTasks.find((x) => x.id === e.refId);
      if (t) w.evidenceTasks.push(t);
    }
    return { type: "second", by: uid, evidence };
  });
  if (r.case.status !== "defense" || r.case.defenseDueAt === null) {
    throw apiError("CASE_WRONG_STATE", "그 사이 근거가 사라져 경고가 소멸됐어요.");
  }
  return { status: "defense", defenseDueAt: r.case.defenseDueAt };
}

/* ── #22 소명 ─────────────────────────────────────────────── */

export async function saveDefense(uid: string, teamId: string, caseId: string, body: string, now: Ms): Promise<{ updatedAt: Ms }> {
  const r = await runCaseAction(uid, teamId, caseId, now, async () => ({ type: "defense", by: uid, body }));
  return { updatedAt: r.case.defense?.updatedAt ?? now };
}

/* ── #23 철회 ─────────────────────────────────────────────── */

export async function withdrawCase(uid: string, teamId: string, caseId: string, now: Ms): Promise<{ status: "withdrawn"; cooldownUntil: Ms }> {
  const r = await runCaseAction(uid, teamId, caseId, now, async () => ({ type: "withdraw", by: uid }));
  return { status: "withdrawn", cooldownUntil: r.case.cooldownUntil ?? now };
}

/* ── #24 종결 (검토 기간) ─────────────────────────────────── */

export async function closeCase(uid: string, teamId: string, caseId: string, now: Ms): Promise<{ status: "resolved"; cooldownUntil: Ms }> {
  const r = await runCaseAction(uid, teamId, caseId, now, async () => ({ type: "close", by: uid }));
  return { status: "resolved", cooldownUntil: r.case.cooldownUntil ?? now };
}

/* ── #25 추방 투표 열기 ───────────────────────────────────── */

export async function openKickVote(uid: string, teamId: string, caseId: string, now: Ms): Promise<{ voteId: string; closesAt: Ms }> {
  const voteRef = teamRefOf(teamId).collection("votes").doc();
  const r = await runCaseAction(
    uid,
    teamId,
    caseId,
    now,
    async (w) => {
      assertTeamActive(w.team); // 삭제 유예 중에는 새 투표 불가 (9.1 #16)
      return { type: "openVote", by: uid, voteId: voteRef.id };
    },
    (tx, w, res) => {
      const vote = makeKickVote(res.case, w.team.memberUids, uid, now);
      tx.set(voteRef, voteToFirestore(vote));
      appendLog(tx, w.teamId, {
        type: "vote.create",
        actorUid: uid,
        targetType: "vote",
        targetId: voteRef.id,
        targetLabel: vote.title,
        data: { type: "kick", caseId: res.case.id },
      });
      return { voteId: voteRef.id, closesAt: vote.closesAt };
    },
  );
  return { voteId: r.voteId ?? voteRef.id, closesAt: r.closesAt ?? now };
}

/* ── 팀원이 나갔을 때 (3.2 A7, 9.1 #8) ────────────────────── */

/**
 * 나가기(#9) · 계정 삭제(#13)가 **커밋된 뒤** 부른다 (그 사람은 이미 memberUids에서 빠져 있어야 한다).
 * - 대상자가 나감 → 어느 단계든 "대상자 탈퇴로 종료", 열려 있던 추방 투표는 취소 (재가입 제한 없음)
 * - 발의자가 재청 전에 나감 → 철회로 처리 (쿨다운 7일 — 발의하고 나가는 식의 악용 방지)
 *   재청 뒤에는 재청자가 이어서 진행할 수 있으므로 그대로 둔다
 */
export async function onMemberLeftCases(teamId: string, uid: string, now: Ms): Promise<{ changed: number }> {
  const snap = await casesOf(teamRefOf(teamId)).where("status", "in", [...ACTIVE_CASE_STATUSES]).get();
  let changed = 0;
  for (const d of snap.docs) {
    const targetUid = d.get("targetUid") as string;
    const proposerUid = d.get("proposerUid") as string;
    if (targetUid !== uid && proposerUid !== uid) continue;
    const did = await adminDb().runTransaction(async (tx) => {
      const w = await readCaseWorld(tx, teamId, d.id);
      if (!w || !isCaseActive(w.c.status)) return false;
      const ctx = contextOf(w, now);
      if (w.c.targetUid === uid) {
        const r = caseTransition(w.c, { type: "tick" }, ctx);
        if (!r.ok || !r.changed) return false;
        if (w.vote && w.vote.status === "open") {
          tx.update(w.teamRef.collection("votes").doc(w.vote.id), { status: "cancelled" });
          appendLog(tx, teamId, {
            type: "vote.cancel",
            actorUid: "system",
            targetType: "vote",
            targetId: w.vote.id,
            targetLabel: w.vote.title,
            data: { reason: "target_left", caseId: w.c.id },
          });
        }
        writeTransition(tx, w, r, now, null, 0);
        return true;
      }
      if (w.c.status !== "proposed") return false;
      const pre = caseTransition(w.c, { type: "tick" }, ctx);
      const r = caseTransition(w.c, { type: "withdraw", by: uid }, ctx);
      if (r.ok) {
        writeTransition(tx, w, r, now, uid, pre.ok ? pre.logs.length : 0, { reason: "proposer_left" });
        return true;
      }
      if (r.synced?.changed) writeTransition(tx, w, r.synced, now, null, 0);
      return Boolean(r.synced?.changed);
    });
    if (did) changed += 1;
  }
  return { changed };
}

/* ── #27 내 사건 기록 (추방 · 탈퇴 뒤에도) ────────────────── */

export interface MyCaseRecord {
  case: Case;
  teamName: string;
  voteOutcome: VoteOutcome | null;
  /** 발의자 · 재청자 · 대상자의 팀 안 이름 (규칙 18) */
  names: Record<string, string>;
}

/** 그 사건의 대상자만. 아니면(또는 없으면) 404 — 사건이 있는지조차 알려 주지 않는다 */
export async function getMyCase(uid: string, teamId: string, caseId: string): Promise<MyCaseRecord> {
  const teamRef = teamRefOf(teamId);
  const c = await readDoc(casesOf(teamRef).doc(caseId), caseSchema);
  if (!c || c.targetUid !== uid) throw apiError("NOT_FOUND");
  const teamSnap = await teamRef.get();
  if (!teamSnap.exists) throw apiError("NOT_FOUND");
  const uids = [...new Set([c.targetUid, c.proposerUid, c.seconderUid].filter((u): u is string => Boolean(u)))];
  const memberSnaps = await adminDb().getAll(...uids.map((u) => teamRef.collection("members").doc(u)));
  const names: Record<string, string> = {};
  for (const s of memberSnaps) {
    const nick = s.get("nickname");
    if (typeof nick === "string") names[s.id] = nick;
  }
  names[c.targetUid] ??= c.targetNickname;
  let voteOutcome: VoteOutcome | null = null;
  if (c.voteId) {
    const v = await readDoc(teamRef.collection("votes").doc(c.voteId), voteSchema);
    voteOutcome = v?.result?.outcome ?? null;
  }
  return { case: c, teamName: String(teamSnap.get("name") ?? ""), voteOutcome, names };
}

export interface MyCaseListItem {
  caseId: string;
  teamId: string;
  teamName: string;
  status: CaseStatus;
  proposedAt: Ms;
  closedAt: Ms | null;
  /** 아직 그 팀의 팀원인가 */
  member: boolean;
}

/** 나에 대한 사건 목록 (/me 에서 "내 사건 기록"으로 — 팀에 더 이상 들어갈 수 없어도 찾을 수 있게) */
export async function listMyCases(uid: string): Promise<MyCaseListItem[]> {
  const snap = await adminDb().collectionGroup("cases").where("targetUid", "==", uid).get();
  const teamIds = [...new Set(snap.docs.map((d) => d.ref.parent.parent?.id).filter((x): x is string => Boolean(x)))];
  const teamSnaps = teamIds.length ? await adminDb().getAll(...teamIds.map((id) => teamRefOf(id))) : [];
  const teams = new Map(teamSnaps.filter((s) => s.exists).map((s) => [s.id, s]));
  const out: MyCaseListItem[] = [];
  for (const d of snap.docs) {
    const teamId = d.ref.parent.parent?.id;
    const team = teamId ? teams.get(teamId) : undefined;
    if (!teamId || !team) continue;
    const r = caseSchema.safeParse(normalizeTimestamps({ id: d.id, ...d.data() }));
    if (!r.success) continue;
    const memberUids = (team.get("memberUids") as string[] | undefined) ?? [];
    out.push({
      caseId: d.id,
      teamId,
      teamName: String(team.get("name") ?? ""),
      status: r.data.status,
      proposedAt: r.data.proposedAt,
      closedAt: r.data.closedAt,
      member: memberUids.includes(uid),
    });
  }
  return out.sort((a, b) => b.proposedAt - a.proposedAt);
}

/* ── 기록 종류 (테스트 · 화면 참고용) ───────────────────── */

export const CASE_LOG_TYPES: readonly CaseLogType[] = [
  "case.propose",
  "case.second",
  "case.defense",
  "case.withdraw",
  "case.resolved",
  "case.lapsed",
  "case.vote_open",
  "case.passed",
  "case.rejected",
  "case.target_left",
];
