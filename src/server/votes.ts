import "server-only";
// 투표 서버 로직 (8.4 #14~#18, 3.3 투표 엔진, 9.1 #1~#10). Route Handler는 이 함수들을 부르기만 한다.
// 규칙 판정은 domain/vote.ts의 순수 함수가 하고, 여기서는 트랜잭션 · 저장 · 기록만 맡는다.
// Firestore 트랜잭션은 모든 읽기가 쓰기보다 먼저여야 한다 — 함수마다 "읽기 ──" / "쓰기 ──" 순서를 지킨다.
import { randomBytes, randomInt } from "node:crypto";
import { type DocumentReference, type Transaction } from "firebase-admin/firestore";
import { z } from "zod";
import { ballotSchema, caseSchema, voteSchema, type AddOptionBody, type CreateVoteBody } from "@/domain/schemas";
import type { Uid, Vote, VoteOption, VoteResult, VoteStatus } from "@/domain/types";
import {
  KICK_MIN_ELIGIBLE,
  VOTE_MAX_OPTIONS,
  applyBallotChange,
  decide,
  emptyTally,
  isValidClosesAt,
  isVoteEnded,
  makeRunoff,
  quorumFor,
  shouldAutoClose,
  statusAfter,
  usesPrivateTally,
  sharesTallyAfterVote,
  effectiveResultVisibility,
  validateBallot,
  type Decision,
} from "@/domain/vote";
import { adminDb } from "./admin";
import { serverNow } from "./clock";
import { assertTeamActive, requireMember } from "./auth";
import { applyKickVoteResult, onMemberLeftCases, prepareKickVoteResult } from "./cases";
import { readDoc, ts } from "./docs";
import { apiError, validationError } from "./http";
import { appendLog } from "./logs";

const votesOf = (teamId: string) => adminDb().collection("teams").doc(teamId).collection("votes");
const tallySchema = z.record(z.string(), z.number());

/** 선택지 ID (문서 안에서만 유일하면 된다) */
function newOptionId(): string {
  return `o${randomBytes(5).toString("base64url")}`;
}

function sameLabel(a: string, b: string): boolean {
  return a.trim().toLocaleLowerCase("ko") === b.trim().toLocaleLowerCase("ko");
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

/** Vote(ms) → Firestore 문서 (시각은 Timestamp, id는 빼고) */
export function voteToFirestore(vote: Omit<Vote, "id"> & { id?: string }): Record<string, unknown> {
  const out: Record<string, unknown> = { ...vote };
  delete out.id;
  out.closesAt = ts(vote.closesAt);
  out.createdAt = ts(vote.createdAt);
  out.result = vote.result ? { ...vote.result, finalizedAt: ts(vote.result.finalizedAt) } : null;
  return out;
}

function resultToFirestore(result: VoteResult): Record<string, unknown> {
  return { ...result, finalizedAt: ts(result.finalizedAt) };
}

/**
 * 비공개 집계 쓰기 + ("투표한 뒤 공개" 기명 투표면) 공유 사본 (보안 리뷰 M1).
 * 사본은 규칙이 "내 용지가 있거나 마감 시각이 지난 팀원"에게만 읽기를 허용한다.
 */
function setPrivateTally(
  tx: Transaction,
  voteRef: DocumentReference,
  vote: Pick<Vote, "type" | "resultVisibility" | "anonymous">,
  tally: Record<string, number>,
): void {
  tx.set(voteRef.collection("private").doc("tally"), tally);
  if (sharesTallyAfterVote(vote)) tx.set(voteRef.collection("shared").doc("tally"), tally);
}

/* ── 읽기 도우미 ────────────────────────────────────── */

interface LoadedVote {
  ref: DocumentReference;
  vote: Vote;
  /** 판정 · 집계에 쓰는 실제 득표 (비공개 집계면 private/tally 값) */
  tally: Record<string, number>;
  /** 비공개 집계 문서 (공개 집계 투표면 null) */
  privateRef: DocumentReference | null;
}

/** 투표 + (비공개면) 비공개 집계를 읽는다. 없으면 404 */
async function loadVote(tx: Transaction, teamId: string, voteId: string): Promise<LoadedVote> {
  const ref = votesOf(teamId).doc(voteId);
  const vote = await readDoc(ref, voteSchema, tx);
  if (!vote) throw apiError("NOT_FOUND");
  if (!usesPrivateTally(vote)) return { ref, vote, tally: { ...vote.tally }, privateRef: null };
  const privateRef = ref.collection("private").doc("tally");
  const snap = await tx.get(privateRef);
  const parsed = tallySchema.safeParse(snap.data() ?? {});
  const tally = { ...emptyTally(vote.options), ...(parsed.success ? parsed.data : {}) };
  return { ref, vote, tally, privateRef };
}

/* ── 마감 · 결과 확정 (#17과 같은 함수) ─────────────── */

export interface CloseResult {
  status: VoteStatus;
  result: VoteResult | null;
  runoffVoteId: string | null;
}

function storedResult(vote: Vote): CloseResult {
  return { status: vote.status, result: vote.result, runoffVoteId: vote.runoffVoteId };
}

/** 서버 난수 추첨 (결선도 동점일 때) */
const serverPick = (n: number) => randomInt(n);

/**
 * 결과를 판정하고 저장한다. 호출자는 읽기를 모두 끝낸 뒤 부른다.
 * - kick이면 호출자가 읽기 단계에서 prepareKickVoteResult를 불러 두고, 여기서 판정 뒤 applyKickVoteResult(사건 쪽 계약)를
 *   같은 트랜잭션에서 부른다 (미리 읽어 두지 않았으면 그 함수가 읽으므로, 그래도 쓰기보다 앞에 둔다)
 * - `next`는 이번 요청에서 바뀐 값(투표권자 · 참여자)을 반영한 투표, `extra`는 같은 update에 함께 쓸 필드
 */
async function finalizeInTx(
  tx: Transaction,
  teamId: string,
  loaded: LoadedVote,
  next: Vote,
  tally: Record<string, number>,
  now: number,
  extra: Record<string, unknown> = {},
): Promise<CloseResult> {
  const decision: Decision = decide(next, tally, serverPick);
  if (next.type === "kick") {
    await applyKickVoteResult(tx, teamId, next, decision, now);
  }

  // 쓰기 ──
  let runoffVoteId: string | null = null;
  if (decision.outcome === "tie_runoff") {
    const draft = makeRunoff(next, decision.tiedOptionIds, now);
    if (draft) {
      const runoffRef = votesOf(teamId).doc();
      runoffVoteId = runoffRef.id;
      tx.set(runoffRef, voteToFirestore(draft));
      if (usesPrivateTally(draft)) setPrivateTally(tx, runoffRef, draft, emptyTally(draft.options));
      appendLog(tx, teamId, {
        type: "vote.create",
        actorUid: "system",
        targetType: "vote",
        targetId: runoffRef.id,
        targetLabel: draft.title.slice(0, 100),
        data: { voteType: draft.type, round: 2, parentVoteId: next.id, options: draft.options.length },
      });
    }
  }

  const result: VoteResult = { outcome: decision.outcome, winnerOptionIds: decision.winnerOptionIds, finalizedAt: now };
  const status = statusAfter(decision.outcome);
  const update: Record<string, unknown> = { ...extra, status, result: resultToFirestore(result), runoffVoteId };
  // 비공개 집계였던 일반 투표는 마감과 함께 득표수를 공개한다. 추방 투표는 끝까지 가결 · 부결만 (3.3)
  if (loaded.privateRef) update.tally = next.type === "kick" ? {} : tally;
  tx.update(loaded.ref, update);

  const winnerLabels = next.options
    .filter((o) => decision.winnerOptionIds.includes(o.id))
    .map((o) => o.label)
    .join(", ");
  appendLog(tx, teamId, {
    type: "vote.close",
    actorUid: "system",
    targetType: "vote",
    targetId: next.id,
    targetLabel: next.title.slice(0, 100),
    data: {
      outcome: decision.outcome,
      participants: decision.participants,
      eligible: decision.eligible,
      quorum: decision.quorum,
      winner: decision.outcome === "tie_runoff" || next.type === "kick" ? null : winnerLabels || null,
      drawn: decision.outcome === "draw",
      runoffVoteId,
    },
  });
  return { status, result, runoffVoteId };
}

/**
 * #17 마감 처리 — 트랜잭션 안에서 부른다 (여러 화면에서 동시에 와도 결과는 하나: 9.1 #5).
 * ① 이미 open이 아니면 저장된 결과 그대로 ② 마감 전이면 전원 투표한 일반 투표만 허용, 아니면 409 VOTE_NOT_ENDED
 * ③ decide() ④ 동점이면 결선 생성 / 결선 동점이면 서버 추첨 ⑤ kick이면 사건 쪽 처리 ⑥ vote.close 기록
 */
export async function closeVoteTx(tx: Transaction, teamId: string, voteId: string, now: number): Promise<CloseResult> {
  const loaded = await loadVote(tx, teamId, voteId);
  const { vote } = loaded;
  if (vote.status !== "open") return storedResult(vote);
  if (now < vote.closesAt && !shouldAutoClose(vote)) throw apiError("VOTE_NOT_ENDED");
  // 추방 투표: 사건 쪽 문서(사건 · 팀 · 팀원 · 할 일)도 읽기 단계에서 읽어 둔다 → applyKickVoteResult는 쓰기만
  await prepareKickVoteResult(tx, teamId, vote);
  return finalizeInTx(tx, teamId, loaded, vote, loaded.tally, now);
}

/* ── #14 투표 만들기 ───────────────────────────────── */

export async function createVote(uid: Uid, teamId: string, body: CreateVoteBody, now = serverNow()): Promise<{ voteId: string }> {
  if (!isValidClosesAt(now, body.closesAt)) {
    throw validationError({ closesAt: "마감은 1시간 뒤부터 14일 뒤까지 고를 수 있어요." });
  }
  const labels = body.options.map((o) => o.label);
  const dup = labels.findIndex((l, i) => labels.findIndex((m) => sameLabel(l, m)) !== i);
  if (dup >= 0) throw validationError({ [`options.${dup}.label`]: "같은 선택지가 이미 있어요." });

  const ref = votesOf(teamId).doc();
  return adminDb().runTransaction(async (tx) => {
    // 읽기 ──
    const { team } = await requireMember(teamId, uid, tx);
    assertTeamActive(team);

    // 쓰기 ──
    const options: VoteOption[] = body.options.map((o) => ({
      id: newOptionId(),
      label: o.label,
      note: o.note,
      url: o.url,
      addedBy: uid,
    }));
    const role = body.type === "role"; // 역할 투표: 기명 · 단일 · 후보 추가 불가 (3.3)
    const draft: Omit<Vote, "id"> = {
      type: body.type,
      title: body.title,
      description: body.description,
      options,
      multiple: role ? false : body.multiple,
      anonymous: role ? false : body.anonymous,
      allowAddOption: role ? false : body.allowAddOption,
      // 익명 투표는 마감 뒤 공개로 고정 (보안 리뷰 M2)
      resultVisibility: role ? "always" : effectiveResultVisibility(body.anonymous, body.resultVisibility),
      quorum: quorumFor(body.type, team.memberUids.length),
      eligibleUids: [...team.memberUids], // 만들 때의 팀원 (3.3 투표권자 고정)
      votedUids: [],
      tally: {},
      closesAt: body.closesAt,
      status: "open",
      result: null,
      round: 1,
      parentVoteId: null,
      runoffVoteId: null,
      caseId: null,
      createdBy: uid,
      createdAt: now,
    };
    if (usesPrivateTally(draft)) {
      setPrivateTally(tx, ref, draft, emptyTally(options));
    } else {
      draft.tally = emptyTally(options);
    }
    tx.set(ref, voteToFirestore(draft));
    appendLog(tx, teamId, {
      type: "vote.create",
      actorUid: uid,
      targetType: "vote",
      targetId: ref.id,
      targetLabel: draft.title.slice(0, 100),
      data: { voteType: draft.type, round: 1, options: options.length, anonymous: draft.anonymous },
    });
    return { voteId: ref.id };
  });
}

/* ── #15 투표하기 ──────────────────────────────────── */

export async function castBallot(
  uid: Uid,
  teamId: string,
  voteId: string,
  optionIds: string[],
  now = serverNow(),
): Promise<{ voteId: string; optionIds: string[]; autoClosed: boolean }> {
  return adminDb().runTransaction(async (tx) => {
    // 읽기 ──
    await requireMember(teamId, uid, tx);
    const loaded = await loadVote(tx, teamId, voteId);
    const ballotRef = loaded.ref.collection("ballots").doc(uid);
    const prev = await readDoc(ballotRef, ballotSchema, tx);
    const { vote } = loaded;

    // ① 마감(서버 시각) ② 투표권 ③ 선택 검증
    if (isVoteEnded(vote, now)) throw apiError("VOTE_CLOSED");
    if (!vote.eligibleUids.includes(uid)) throw apiError("NOT_ELIGIBLE");
    if (validateBallot(vote, optionIds) !== null) throw apiError("INVALID_OPTION");

    // 같은 선택을 다시 보냄(두 번 누름 · 재시도) → 그대로 (멱등, 9.1 #2 · #19)
    const prevIds = prev?.optionIds ?? null;
    if (prevIds && sameSet(prevIds, optionIds) && vote.votedUids.includes(uid)) {
      return { voteId, optionIds: prevIds, autoClosed: false };
    }

    // ④ 이전 선택을 빼고 새 선택을 더함
    const tally = applyBallotChange(loaded.tally, prevIds, optionIds);
    const votedUids = vote.votedUids.includes(uid) ? vote.votedUids : [...vote.votedUids, uid];
    const next: Vote = { ...vote, votedUids, tally: loaded.privateRef ? vote.tally : tally };
    const voteFields: Record<string, unknown> = { votedUids };
    if (!loaded.privateRef) voteFields.tally = tally;

    // ⑥ 전원 투표한 일반 투표는 바로 마감 (#17과 같은 함수. kick은 조기 마감 없음)
    let autoClosed = false;
    if (shouldAutoClose(next)) {
      await finalizeInTx(tx, teamId, loaded, next, tally, now, voteFields);
      autoClosed = true;
    } else {
      tx.update(loaded.ref, voteFields);
      if (loaded.privateRef) setPrivateTally(tx, loaded.ref, vote, tally);
    }
    // ⑤ 용지 (문서 ID = 사용자 ID → 1인 1표)
    tx.set(ballotRef, { uid, optionIds, updatedAt: ts(now) });
    if (autoClosed && loaded.privateRef) setPrivateTally(tx, loaded.ref, vote, tally);
    return { voteId, optionIds, autoClosed };
  });
}

/* ── #16 후보 추가 ─────────────────────────────────── */

export async function addOption(uid: Uid, teamId: string, voteId: string, body: AddOptionBody, now = serverNow()): Promise<{ optionId: string }> {
  return adminDb().runTransaction(async (tx) => {
    // 읽기 ──
    await requireMember(teamId, uid, tx);
    const loaded = await loadVote(tx, teamId, voteId);
    const { vote } = loaded;
    if (vote.type === "kick" || !vote.allowAddOption) throw apiError("FORBIDDEN");
    if (isVoteEnded(vote, now)) throw apiError("VOTE_CLOSED");
    if (vote.options.length >= VOTE_MAX_OPTIONS) throw validationError({ label: "선택지는 10개까지예요." });
    if (vote.options.some((o) => sameLabel(o.label, body.label))) throw validationError({ label: "같은 선택지가 이미 있어요." });

    // 쓰기 ── (선택지 글은 고치지 않고 추가만: 3.3)
    const option: VoteOption = { id: newOptionId(), label: body.label, note: body.note, url: body.url, addedBy: uid };
    const update: Record<string, unknown> = { options: [...vote.options, option] };
    if (loaded.privateRef) setPrivateTally(tx, loaded.ref, vote, { ...loaded.tally, [option.id]: 0 });
    else update.tally = { ...vote.tally, [option.id]: 0 };
    tx.update(loaded.ref, update);
    appendLog(tx, teamId, {
      type: "vote.option_add",
      actorUid: uid,
      targetType: "vote",
      targetId: voteId,
      targetLabel: vote.title.slice(0, 100),
      data: { optionId: option.id, label: option.label },
    });
    return { optionId: option.id };
  });
}

/* ── #17 마감 (API) ────────────────────────────────── */

export async function closeVote(uid: Uid, teamId: string, voteId: string, now = serverNow()): Promise<CloseResult> {
  const result = await adminDb().runTransaction(async (tx) => {
    await requireMember(teamId, uid, tx);
    return closeVoteTx(tx, teamId, voteId, now);
  });
  await afterVoteClosed(teamId, voteId, result, now);
  return result;
}

/**
 * 추방이 가결돼 팀원이 빠졌으면(트랜잭션 커밋 뒤) 나가기와 같은 후속 처리를 한다:
 * 진행 중인 다른 투표의 투표권자에서 빼고 정족수 재계산(onMemberLeftVotes), 그 사람이 발의한 재청 전 사건 정리.
 * 여러 번 불러도 결과가 같다. 실패해도 마감 자체는 끝났으므로 기록만 남기고, 다음 팀 동기화가 다시 맞춘다.
 */
async function afterVoteClosed(teamId: string, voteId: string, closed: CloseResult, now: number): Promise<void> {
  if (closed.result?.outcome !== "passed") return;
  try {
    const vote = await readDoc(votesOf(teamId).doc(voteId), voteSchema);
    if (!vote || vote.type !== "kick" || !vote.caseId) return;
    const c = await readDoc(adminDb().collection("teams").doc(teamId).collection("cases").doc(vote.caseId), caseSchema);
    if (!c || c.status !== "passed") return;
    await onMemberLeftCases(teamId, c.targetUid, now);
    await onMemberLeftVotes(teamId, c.targetUid, now);
  } catch (e) {
    console.error(`[votes] ${teamId}/${voteId} 추방 가결 뒤 처리 실패 — 다음 동기화에서 다시 맞춤`, e);
  }
}

/* ── #18 취소 ──────────────────────────────────────── */

export async function cancelVote(uid: Uid, teamId: string, voteId: string, now = serverNow()): Promise<{ status: "cancelled" }> {
  return adminDb().runTransaction(async (tx) => {
    // 읽기 ──
    await requireMember(teamId, uid, tx);
    const ref = votesOf(teamId).doc(voteId);
    const vote = await readDoc(ref, voteSchema, tx);
    if (!vote) throw apiError("NOT_FOUND");
    // 만든 사람만. 추방 투표 · 결선은 사람이 취소하지 않는다
    if (vote.createdBy !== uid || vote.type === "kick" || vote.round === 2) throw apiError("FORBIDDEN");
    if (vote.status === "cancelled") return { status: "cancelled" as const }; // 멱등
    if (isVoteEnded(vote, now)) throw apiError("VOTE_CLOSED");
    if (vote.votedUids.length > 0) throw apiError("VOTE_HAS_BALLOTS");

    // 쓰기 ──
    tx.update(ref, { status: "cancelled" });
    appendLog(tx, teamId, {
      type: "vote.cancel",
      actorUid: uid,
      targetType: "vote",
      targetId: voteId,
      targetLabel: vote.title.slice(0, 100),
      data: {},
    });
    return { status: "cancelled" as const };
  });
}

/* ── 병합 때 teams.ts에 연결할 함수 ─────────────────── */

export interface SyncVotesResult {
  closed: string[];
  failed: string[];
}

/**
 * 마감 시각이 지난 open 투표를 확정한다 (#12 팀 동기화에서 호출, 9.1 #4).
 * 각 투표를 자기 트랜잭션으로 처리하므로 여러 번 · 동시에 불러도 결과는 같다. 하나가 실패해도 나머지는 계속한다.
 */
export async function syncVotes(teamId: string, now = serverNow()): Promise<SyncVotesResult> {
  const snap = await votesOf(teamId).where("status", "==", "open").get();
  const due = snap.docs.filter((d) => {
    const closesAt = d.get("closesAt") as { toMillis?: () => number } | undefined;
    return typeof closesAt?.toMillis === "function" && closesAt.toMillis() <= now;
  });
  const result: SyncVotesResult = { closed: [], failed: [] };
  for (const doc of due) {
    try {
      const closed = await adminDb().runTransaction((tx) => closeVoteTx(tx, teamId, doc.id, now));
      result.closed.push(doc.id);
      await afterVoteClosed(teamId, doc.id, closed, now);
    } catch (e) {
      console.error(`[votes] ${teamId}/${doc.id} 마감 처리 실패`, e);
      result.failed.push(doc.id);
    }
  }
  return result;
}

export interface MemberLeftVotesResult {
  updated: string[];
  closed: string[];
}

/**
 * 팀원이 나갔을 때 (9.1 #6 · #7). 진행 중 투표의 투표권자에서 빼고 정족수를 다시 계산한다. 이미 던진 표는 유지.
 * - 남은 전원이 투표한 일반 투표는 자동 마감
 * - 추방 투표의 투표권자가 3명 미만이 되면 바로 마감(무효 → 사건 쪽에서 소멸 처리)
 * leaveTeam 트랜잭션이 끝난 뒤 부른다 (투표마다 따로 트랜잭션).
 */
export async function onMemberLeftVotes(teamId: string, uid: Uid, now = serverNow()): Promise<MemberLeftVotesResult> {
  const snap = await votesOf(teamId).where("eligibleUids", "array-contains", uid).get();
  const out: MemberLeftVotesResult = { updated: [], closed: [] };
  for (const doc of snap.docs) {
    if (doc.get("status") !== "open") continue;
    const closed = await adminDb().runTransaction(async (tx): Promise<CloseResult | false | null> => {
      // 읽기 ──
      const loaded = await loadVote(tx, teamId, doc.id);
      const { vote } = loaded;
      if (vote.status !== "open" || !vote.eligibleUids.includes(uid)) return null;
      // 추방 투표: 나간 사람의 표는 집계에서 뺀다 — 투표권자에서 빠졌는데 표만 남아 결과를 바꾸지 않게 (보안 리뷰 L7)
      const ballotRef = loaded.ref.collection("ballots").doc(uid);
      const ballot = vote.type === "kick" && vote.votedUids.includes(uid) ? await readDoc(ballotRef, ballotSchema, tx) : null;
      await prepareKickVoteResult(tx, teamId, vote); // 추방 투표가 여기서 마감될 수 있으므로 사건 쪽도 미리 읽기
      const eligibleUids = vote.eligibleUids.filter((u) => u !== uid);
      const quorum = quorumFor(vote.type, eligibleUids.length);
      const tally = ballot ? applyBallotChange(loaded.tally, ballot.optionIds, []) : loaded.tally;
      const votedUids = ballot ? vote.votedUids.filter((u) => u !== uid) : vote.votedUids;
      const next: Vote = { ...vote, eligibleUids, quorum, votedUids };
      const fields: Record<string, unknown> = { eligibleUids, quorum };
      if (ballot) {
        fields.votedUids = votedUids;
        tx.delete(ballotRef);
        if (loaded.privateRef) setPrivateTally(tx, loaded.ref, vote, tally);
      }
      const kickTooSmall = vote.type === "kick" && eligibleUids.length < KICK_MIN_ELIGIBLE;
      if (kickTooSmall || shouldAutoClose(next) || now >= vote.closesAt) {
        return finalizeInTx(tx, teamId, loaded, next, tally, now, fields);
      }
      // 쓰기 ──
      tx.update(loaded.ref, fields);
      return false;
    });
    if (closed === null) continue;
    out.updated.push(doc.id);
    if (closed) {
      out.closed.push(doc.id);
      await afterVoteClosed(teamId, doc.id, closed, now);
    }
  }
  return out;
}
