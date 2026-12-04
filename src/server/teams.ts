import "server-only";
// 팀 · 초대 · 계정 서버 로직 (8.4 #2~#13, 3.2 A, 9.1). Route Handler는 이 함수들을 부르기만 한다.
// 트랜잭션 안에서는 읽기를 모두 끝낸 뒤 쓴다 (Firestore 규칙).
import { randomInt } from "node:crypto";
import { Timestamp, type DocumentReference, type Transaction } from "firebase-admin/firestore";
import {
  DELETE_GRACE_MS,
  INVITE_ALPHABET,
  INVITE_LENGTH,
  INVITE_TTL_MS,
  TEAM_CAPACITY,
  TEAM_LIMIT_PER_USER,
  inviteCodeFromIndexes,
  normalizeInviteCode,
} from "@/domain/invite";
import { ACTIVE_CASE_STATUSES, COOLDOWN, DUE_CHANGE_GRACE, OVERDUE_GRACE, nextDueHistory, wasEvidenceWhenReleased } from "@/domain/case";
import { formatShortDateTime } from "@/domain/date";
import { restorableAssignment } from "@/domain/task";
import { KICK_DURATION } from "@/domain/vote";
import { caseSchema, inviteSchema, memberSchema, taskSchema } from "@/domain/schemas";
import type { CreateTeamBody, UpdateMyProfileBody, UpdateTeamBody } from "@/domain/schemas";
import type { Invite, Member, Team } from "@/domain/types";
import { adminAuth, adminDb } from "./admin";
import { serverNow } from "./clock";
import { assertTeamActive, requireLeader, requireMember } from "./auth";
import { memberToFirestore, readDoc, readMember, readTeam, snapToData, teamToFirestore, ts } from "./docs";
import { normalizeTimestamps } from "@/lib/normalize";
import { onMemberLeftCases, syncCases } from "./cases";
import { emailHash } from "./hash";
import { apiError, validationError } from "./http";
import { notify } from "./inbox";
import { appendLog } from "./logs";
import { onMemberLeftVotes, syncVotes } from "./votes";

/** 탈퇴한 사용자의 닉네임 (9.3) */
export const DELETED_USER_NAME = "탈퇴한 사용자";
/** 계정 삭제에 필요한 "최근 로그인" 기준 */
export const RECENT_LOGIN_MS = 5 * 60 * 1000;

const teams = () => adminDb().collection("teams");
const invites = () => adminDb().collection("invites");
const membersOf = (teamId: string) => teams().doc(teamId).collection("members");

/** 서버 난수로 초대 코드 8자리 */
export function generateInviteCode(): string {
  return inviteCodeFromIndexes(Array.from({ length: INVITE_LENGTH }, () => randomInt(INVITE_ALPHABET.length)));
}

async function readMembers(teamId: string, tx: Transaction): Promise<Member[]> {
  const snap = await tx.get(membersOf(teamId));
  return snap.docs.map((d) => snapToData(d, memberSchema)).filter((m): m is Member => m !== null);
}

async function countMyTeams(uid: string, tx: Transaction): Promise<number> {
  const snap = await tx.get(teams().where("memberUids", "array-contains", uid));
  return snap.size;
}

/** 아직 쓰이지 않은 초대 코드 (트랜잭션 안에서 확인) */
async function freshInviteCode(tx: Transaction): Promise<string> {
  for (let i = 0; i < 5; i += 1) {
    const code = generateInviteCode();
    const snap = await tx.get(invites().doc(code));
    if (!snap.exists) return code;
  }
  throw new Error("초대 코드를 만들지 못했어요 (충돌 반복)");
}

/** 비교용 닉네임: 호환 문자 통일(NFKC · 전각 → 반각) + 공백 · 보이지 않는 문자 제거 + 소문자 (보안 리뷰 M6 사칭 방지) */
export function nicknameKey(name: string): string {
  return name
    .normalize("NFKC")
    .replace(/[\s\u200B-\u200D\u2060\uFEFF\u3164\u115F\u1160]/g, "")
    .toLocaleLowerCase("ko");
}

function sameNickname(a: string, b: string): boolean {
  return nicknameKey(a) === nicknameKey(b);
}

function assertDueNotPast(dueAt: number | null | undefined, now: number) {
  if (dueAt !== null && dueAt !== undefined && dueAt < now) {
    throw validationError({ dueAt: "지난 날짜는 고를 수 없어요." });
  }
}

function writeUserDoc(tx: Transaction, uid: string, now: number) {
  tx.set(adminDb().collection("users").doc(uid), { uid, updatedAt: ts(now) }, { merge: true });
}

/* ── #2 초대 미리보기 ───────────────────────────────── */

export type InviteLookup =
  | { state: "notFound" }
  | { state: "expired"; teamName: string }
  | {
      state: "ok" | "full";
      teamId: string;
      teamName: string;
      course: string;
      memberCount: number;
      capacity: number;
      pendingDelete: boolean;
    };

/** 초대 코드 조회 (로그인 전에도 — 팀 이름 · 과목 · 인원만, 팀원 이름은 없음) */
export async function lookupInvite(rawCode: string, now = serverNow()): Promise<InviteLookup> {
  const code = normalizeInviteCode(rawCode);
  if (!code) return { state: "notFound" };
  const invite = await readDoc(invites().doc(code), inviteSchema);
  if (!invite) return { state: "notFound" };
  if (!invite.active || invite.expiresAt <= now) return { state: "expired", teamName: invite.teamName };
  const teamSnap = await teams().doc(invite.teamId).get();
  const memberUids = (teamSnap.get("memberUids") as string[] | undefined) ?? null;
  if (!teamSnap.exists || !memberUids) return { state: "notFound" };
  return {
    state: memberUids.length >= TEAM_CAPACITY ? "full" : "ok",
    teamId: invite.teamId,
    teamName: invite.teamName,
    course: invite.course,
    memberCount: memberUids.length,
    capacity: TEAM_CAPACITY,
    pendingDelete: teamSnap.get("status") === "pendingDelete",
  };
}

/* ── #4 팀 만들기 ──────────────────────────────────── */

export async function createTeam(uid: string, body: CreateTeamBody, now = serverNow()): Promise<{ teamId: string; inviteCode: string }> {
  assertDueNotPast(body.dueAt, now);
  const db = adminDb();
  const teamRef = teams().doc();
  return db.runTransaction(async (tx) => {
    if ((await countMyTeams(uid, tx)) >= TEAM_LIMIT_PER_USER) throw apiError("TEAM_LIMIT");
    const code = await freshInviteCode(tx);

    const team: Team = {
      id: teamRef.id,
      name: body.name,
      course: body.course,
      dueAt: body.dueAt,
      weeklyGoal: "",
      leaderUid: uid,
      memberUids: [uid],
      removedUids: [],
      inviteCode: code,
      inviteExpiresAt: now + INVITE_TTL_MS,
      pinnedNotice: null,
      status: "active",
      deleteAfter: null,
      deleteRequestedBy: null,
      createdBy: uid,
      createdAt: now,
    };
    const member: Member = {
      uid,
      nickname: body.nickname,
      roleLabel: "",
      role: "leader",
      status: "active",
      colorIndex: 0,
      joinedAt: now,
      leftAt: null,
      lastSeenAt: now,
    };
    const invite: Invite = { code, teamId: team.id, teamName: team.name, course: team.course, expiresAt: team.inviteExpiresAt, active: true };

    tx.set(teamRef, teamToFirestore(team));
    tx.set(membersOf(team.id).doc(uid), memberToFirestore(member));
    tx.set(invites().doc(code), { ...invite, expiresAt: ts(invite.expiresAt) });
    writeUserDoc(tx, uid, now);
    appendLog(tx, team.id, {
      type: "team.create",
      actorUid: uid,
      targetType: "team",
      targetId: team.id,
      targetLabel: team.name,
      data: { course: team.course },
    });
    return { teamId: team.id, inviteCode: code };
  });
}

/* ── #3 초대로 가입 ────────────────────────────────── */

export async function joinTeam(
  uid: string,
  rawCode: string,
  nickname: string,
  now = serverNow(),
  email: string | null = null,
): Promise<{ teamId: string; joined: boolean }> {
  const myHash = emailHash(email);
  const code = normalizeInviteCode(rawCode);
  if (!code) throw apiError("NOT_FOUND");
  // 마지막 자리에 여러 명이 동시에 들어오면 트랜잭션 경합(ABORTED)이 날 수 있다.
  // 다시 실행하면 이미 찬 팀을 읽고 TEAM_FULL(409)로 끝나므로, 경합일 때만 몇 번 더 시도한다.
  for (let attempt = 1; ; attempt++) {
    try {
      return await joinTx(code, uid, nickname, now, myHash);
    } catch (error) {
      const c = (error as { code?: unknown } | null)?.code;
      if ((c === 10 || c === "aborted") && attempt < 4) {
        await new Promise((r) => setTimeout(r, 50 * attempt + Math.floor(Math.random() * 50)));
        continue;
      }
      throw error;
    }
  }
}

function joinTx(
  code: string,
  uid: string,
  nickname: string,
  now: number,
  myHash: ReturnType<typeof emailHash>,
): Promise<{ teamId: string; joined: boolean }> {
  return adminDb().runTransaction(async (tx) => {
    // ① 초대
    const invite = await readDoc(invites().doc(code), inviteSchema, tx);
    if (!invite) throw apiError("NOT_FOUND");
    if (!invite.active || invite.expiresAt <= now) throw apiError("INVITE_EXPIRED");
    // ② 팀
    const teamRef = teams().doc(invite.teamId);
    const team = await readTeam(teamRef, tx);
    if (!team) throw apiError("NOT_FOUND");
    if (team.removedUids.includes(uid)) throw apiError("REMOVED_MEMBER");
    // 추방된 사람이 계정을 지우고 같은 이메일로 다시 가입한 경우 (보안 리뷰 H8)
    if (myHash && (team.removedEmailHashes ?? []).includes(myHash)) throw apiError("REMOVED_MEMBER");
    if (team.memberUids.includes(uid)) return { teamId: team.id, joined: false }; // 중복 초대 (9.1 #11)
    if (team.deleting) throw apiError("TEAM_PENDING_DELETE"); // 삭제 실행 중 (보안 리뷰 M7)
    assertTeamActive(team);
    // 진행 중 경고의 대상자가 나간 뒤 바로 다시 들어오는 것 (보안 리뷰 H4)
    const blockedUntil = team.rejoinBlockedUntil?.[uid];
    if (blockedUntil !== undefined && now < blockedUntil) throw apiError("REJOIN_BLOCKED");
    // ③ 정원 (동시 가입은 트랜잭션이 다시 확인 — 9.1 #12)
    if (team.memberUids.length >= TEAM_CAPACITY) throw apiError("TEAM_FULL");
    if ((await countMyTeams(uid, tx)) >= TEAM_LIMIT_PER_USER) throw apiError("TEAM_LIMIT");
    // ④ 닉네임 중복
    const members = await readMembers(team.id, tx);
    // 나갈 때 풀린 내 담당 (2차 검수 N1) — 다시 들어오는 사람만, 쓰기 전에 읽는다
    const previousMember = members.some((m) => m.uid === uid);
    const releasedSnap = previousMember ? await tx.get(teamRef.collection("tasks").where("releasedFrom.uid", "==", uid)) : null;
    const active = members.filter((m) => team.memberUids.includes(m.uid));
    if (active.some((m) => sameNickname(m.nickname, nickname))) throw apiError("NICKNAME_TAKEN");
    // ⑤ 가입 (전에 나갔던 사람이면 문서를 되살린다)
    const previous = members.find((m) => m.uid === uid);
    const member: Member = {
      uid,
      nickname,
      roleLabel: previous?.roleLabel ?? "",
      role: "member",
      status: "active",
      colorIndex: previous?.colorIndex ?? members.length % 8,
      joinedAt: now,
      leftAt: null,
      lastSeenAt: now,
    };
    tx.update(teamRef, { memberUids: [...team.memberUids, uid] });
    tx.set(membersOf(team.id).doc(uid), memberToFirestore(member));
    writeUserDoc(tx, uid, now);
    // ⑥ 기록
    appendLog(tx, team.id, {
      type: "member.join",
      actorUid: uid,
      targetType: "member",
      targetId: uid,
      targetLabel: nickname,
      data: { rejoin: Boolean(previous) },
    });
    // ⑦ 다시 들어온 사람: 그 사이 아무도 맡지 않았고 끝나지 않은 카드는 원래 담당 · 수락 상태로 (기록, N1)
    for (const doc of releasedSnap?.docs ?? []) {
      const parsed = taskSchema.safeParse(normalizeTimestamps({ id: doc.id, ...doc.data() }));
      if (!parsed.success) continue;
      const r = restorableAssignment(parsed.data, uid);
      if (!r) continue;
      // 나갈 때 근거가 아니던 일은 복원 시각부터 24시간 유예 + 알림 (3차 확인 M3: 나간 사이 마감을 과거로 바꿔 두는 것 방지)
      const grace = !wasEvidenceWhenReleased(r, parsed.data.dueAt);
      const logId = appendLog(tx, team.id, {
        type: "task.assign",
        actorUid: "system",
        targetType: "task",
        targetId: doc.id,
        targetLabel: parsed.data.title.slice(0, 100),
        data: { from: null, to: uid, restored: true, acceptance: r.acceptance },
      });
      tx.update(doc.ref, {
        assigneeUid: uid,
        acceptance: r.acceptance,
        acceptedAt: ts(r.acceptedAt),
        assignedBy: r.assignedBy,
        assignedAt: ts(r.assignedAt),
        releasedFrom: null,
        restoredAt: grace ? ts(now) : null,
        updatedAt: ts(now),
        lastLogId: logId,
      });
      const due = parsed.data.dueAt;
      const graceUntil = grace && due !== null ? Math.max(due, now) + OVERDUE_GRACE : null;
      notify(
        tx,
        team.id,
        [uid],
        {
          type: "task.restored",
          actorUid: "system",
          targetType: "task",
          targetId: doc.id,
          targetLabel: parsed.data.title,
          data: { dueAt: due, graceUntil, graceUntilText: graceUntil !== null && due !== null && due < now + OVERDUE_GRACE ? formatShortDateTime(graceUntil) : null },
        },
        now,
      );
    }
    return { teamId: team.id, joined: true };
  });
}

/* ── #5 팀 정보 수정 ───────────────────────────────── */

export async function updateTeam(uid: string, teamId: string, body: UpdateTeamBody, now = serverNow()): Promise<{ teamId: string }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireLeader(teamId, uid, tx);
    assertTeamActive(team);
    if (body.dueAt !== undefined && body.dueAt !== team.dueAt) assertDueNotPast(body.dueAt, now);
    const patch: Record<string, unknown> = {};
    const changed: string[] = [];
    if (body.name !== undefined && body.name !== team.name) {
      patch.name = body.name;
      changed.push("name");
    }
    if (body.course !== undefined && body.course !== team.course) {
      patch.course = body.course;
      changed.push("course");
    }
    const logData: Record<string, string | number | null> = {};
    if (body.dueAt !== undefined && body.dueAt !== team.dueAt) {
      patch.dueAt = ts(body.dueAt);
      changed.push("dueAt");
      // 바꾼 뒤 24시간은 이전 발표일로 "3일 전" 판정 (보안 리뷰 H6). 24시간 안에 또 바꾸면 처음 값을 유지
      const withinGrace = team.dueAtChangedAt != null && now - team.dueAtChangedAt < DUE_CHANGE_GRACE && team.dueAtPrev !== undefined;
      patch.dueAtPrev = ts(withinGrace ? (team.dueAtPrev ?? null) : team.dueAt);
      patch.dueAtChangedAt = ts(now);
      // 2차 검수 N6: 바뀌기 전 값을 이력으로 (최근 7일 중 가장 늦은 값으로 판정, 최근 20개)
      const history = nextDueHistory(team.dueAtHistory ?? [], team.dueAt, now);
      patch.dueAtHistory = history.map((h) => ({ dueAt: ts(h.dueAt), replacedAt: ts(h.replacedAt) }));
      logData.from = team.dueAt;
      logData.to = body.dueAt;
    }
    if (changed.length === 0) return { teamId }; // 바뀐 것이 없으면 그대로 (멱등)
    tx.update(teamRef, patch);
    if (patch.name !== undefined || patch.course !== undefined) {
      tx.set(
        invites().doc(team.inviteCode),
        { teamName: body.name ?? team.name, course: body.course ?? team.course },
        { merge: true },
      );
    }
    appendLog(tx, teamId, {
      type: "team.edit",
      actorUid: uid,
      targetType: "team",
      targetId: teamId,
      targetLabel: body.name ?? team.name,
      data: { fields: changed.join(","), ...logData },
    });
    return { teamId };
  });
}

/* ── #6 초대 링크 재발급 ───────────────────────────── */

export async function rotateInvite(uid: string, teamId: string, now = serverNow()): Promise<{ inviteCode: string; inviteExpiresAt: number }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireLeader(teamId, uid, tx);
    assertTeamActive(team); // 삭제 유예 중에는 새 초대 불가 (보안 리뷰 L6)
    const code = await freshInviteCode(tx);
    const expiresAt = now + INVITE_TTL_MS;
    // 이전 코드는 즉시 무효 (9.1 #13)
    tx.set(invites().doc(team.inviteCode), { active: false }, { merge: true });
    tx.set(invites().doc(code), { code, teamId, teamName: team.name, course: team.course, expiresAt: ts(expiresAt), active: true });
    tx.update(teamRef, { inviteCode: code, inviteExpiresAt: ts(expiresAt) });
    appendLog(tx, teamId, {
      type: "invite.rotate",
      actorUid: uid,
      targetType: "team",
      targetId: teamId,
      targetLabel: team.name,
      data: {},
    });
    return { inviteCode: code, inviteExpiresAt: expiresAt };
  });
}

/* ── #7 내 닉네임 · 역할 이름 ──────────────────────── */

export async function updateMyProfile(uid: string, teamId: string, body: UpdateMyProfileBody): Promise<{ uid: string }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    const members = await readMembers(teamId, tx);
    const me = members.find((m) => m.uid === uid);
    const renaming = body.nickname !== undefined && body.nickname !== me?.nickname;
    if (renaming) {
      const taken = members.some((m) => m.uid !== uid && team.memberUids.includes(m.uid) && sameNickname(m.nickname, body.nickname ?? ""));
      if (taken) throw apiError("NICKNAME_TAKEN");
      // 진행 중 경고의 당사자(대상자 · 발의자 · 재청자)는 이름을 바꿀 수 없다 — 사칭 · 혼동 방지 (보안 리뷰 M6)
      const active = await tx.get(teamRef.collection("cases").where("status", "in", [...ACTIVE_CASE_STATUSES]));
      const party = active.docs.some((d) => [d.get("targetUid"), d.get("proposerUid"), d.get("seconderUid")].includes(uid));
      if (party) throw apiError("CASE_WRONG_STATE", "경고 절차가 진행 중일 때는 당사자가 이름을 바꿀 수 없어요.");
    }
    const patch: Record<string, string> = {};
    if (renaming && body.nickname !== undefined) patch.nickname = body.nickname;
    if (body.roleLabel !== undefined) patch.roleLabel = body.roleLabel;
    if (Object.keys(patch).length === 0) return { uid };
    tx.update(membersOf(teamId).doc(uid), patch);
    if (renaming && body.nickname !== undefined) {
      appendLog(tx, teamId, {
        type: "member.rename",
        actorUid: uid,
        targetType: "member",
        targetId: uid,
        targetLabel: body.nickname,
        data: { from: me?.nickname ?? "", to: body.nickname },
      });
    }
    return { uid };
  });
}

/* ── #8 팀장 위임 ──────────────────────────────────── */

export async function transferLeader(uid: string, teamId: string, toUid: string): Promise<{ leaderUid: string }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireLeader(teamId, uid, tx);
    assertTeamActive(team); // 삭제 유예 중에는 위임 불가 (보안 리뷰 L6)
    if (toUid === uid) return { leaderUid: uid };
    const target = await readMember(membersOf(teamId).doc(toUid), tx);
    if (!target) throw apiError("NOT_FOUND");
    if (!team.memberUids.includes(toUid)) throw apiError("MEMBER_LEFT"); // 그 사이 나감 (3.2 A6)
    // 팀장은 한 명만: 세 값을 한 트랜잭션에서 바꾼다
    tx.update(teamRef, { leaderUid: toUid });
    tx.update(membersOf(teamId).doc(uid), { role: "member" });
    tx.update(membersOf(teamId).doc(toUid), { role: "leader" });
    appendLog(tx, teamId, {
      type: "leader.transfer",
      actorUid: uid,
      targetType: "member",
      targetId: toUid,
      targetLabel: target.nickname,
      data: { from: uid, to: toUid, auto: false },
    });
    return { leaderUid: toUid };
  });
}

/* ── 팀원이 빠진 뒤 후속 처리 (나가기 · 계정 삭제 · 추방 가결 공통) ── */

/**
 * 나간 사람이 이미 memberUids에서 빠진 뒤(트랜잭션 커밋 후) 부른다. 두 함수 모두 여러 번 불러도 결과가 같다.
 * ① 사건 먼저: 대상자가 나갔으면 "대상자 탈퇴로 종료" + 열린 추방 투표 취소(9.1 #8), 재청 전 발의자면 철회
 * ② 그다음 투표: 진행 중 투표의 투표권자에서 빼고 정족수 재계산 · 남은 전원 투표했으면 자동 마감(9.1 #6 · #7)
 *    (①에서 취소된 추방 투표는 open이 아니므로 ②가 다시 건드리지 않는다)
 * 나가기 자체는 이미 끝났으므로 여기서 실패해도 요청은 성공으로 두고, 다음 팀 동기화(#12)가 다시 맞춘다.
 */
async function afterMemberLeft(teamId: string, uid: string, now: number): Promise<void> {
  try {
    await onMemberLeftCases(teamId, uid, now);
    await onMemberLeftVotes(teamId, uid, now);
  } catch (e) {
    console.error(`[teams] ${teamId} 팀원 ${uid} 나간 뒤 처리 실패 — 다음 동기화에서 다시 맞춤`, e);
  }
}

/**
 * 동기화 때 확인: 팀에 없는 사람이 아직 진행 중 투표의 투표권자이거나 진행 중 사건의 대상자 · 발의자면
 * (나간 뒤 처리가 중간에 실패한 경우) 후속 처리를 다시 한다.
 */
async function repairDepartedMembers(teamId: string, memberUids: readonly string[], now: number): Promise<void> {
  const teamRef = teams().doc(teamId);
  const [votesSnap, casesSnap] = await Promise.all([
    teamRef.collection("votes").where("status", "==", "open").get(),
    teamRef.collection("cases").where("status", "in", [...ACTIVE_CASE_STATUSES]).get(),
  ]);
  const gone = new Set<string>();
  for (const d of votesSnap.docs) {
    for (const u of (d.get("eligibleUids") as string[] | undefined) ?? []) if (!memberUids.includes(u)) gone.add(u);
  }
  for (const d of casesSnap.docs) {
    const target = d.get("targetUid") as string | undefined;
    if (target && !memberUids.includes(target)) gone.add(target);
    const proposer = d.get("proposerUid") as string | undefined;
    if (proposer && !memberUids.includes(proposer) && d.get("status") === "proposed") gone.add(proposer);
  }
  for (const u of gone) await afterMemberLeft(teamId, u, now);
}

/* ── #9 나가기 (계정 삭제에서도 쓴다) ─────────────── */

interface LeaveOptions {
  successorUid?: string;
  reason?: "leave" | "account_deleted";
}

/** 트랜잭션 안에서 나가기 처리. 마지막 한 명이면 LAST_MEMBER */
async function leaveInTx(
  tx: Transaction,
  uid: string,
  teamId: string,
  now: number,
  opts: LeaveOptions,
): Promise<{ newLeaderUid: string | null }> {
  // 읽기 ──
  const { team, teamRef } = await requireMember(teamId, uid, tx);
  const members = await readMembers(teamId, tx);
  const tasksSnap = await tx.get(teamRef.collection("tasks").where("assigneeUid", "==", uid));
  const myCasesSnap = await tx.get(teamRef.collection("cases").where("targetUid", "==", uid));
  const myActiveCases = myCasesSnap.docs
    .map((d) => caseSchema.safeParse(normalizeTimestamps({ id: d.id, ...d.data() })))
    .flatMap((r) => (r.success && (ACTIVE_CASE_STATUSES as readonly string[]).includes(r.data.status) ? [r.data] : []));
  const voteSnaps = await Promise.all(
    myActiveCases.filter((c) => c.voteId).map((c) => tx.get(teamRef.collection("votes").doc(c.voteId as string))),
  );
  const me = members.find((m) => m.uid === uid);
  const others = members
    .filter((m) => m.uid !== uid && team.memberUids.includes(m.uid))
    .sort((a, b) => a.joinedAt - b.joinedAt);
  if (others.length === 0) throw apiError("LAST_MEMBER");

  // 팀장이면 위임: 직접 고른 사람 또는 가장 먼저 들어온 팀원 (9.1 #14)
  let newLeaderUid: string | null = null;
  if (team.leaderUid === uid) {
    if (opts.successorUid) {
      const chosen = others.find((m) => m.uid === opts.successorUid);
      if (!chosen) throw apiError("NOT_FOUND");
      newLeaderUid = chosen.uid;
    } else {
      newLeaderUid = others[0].uid;
    }
  }

  // 쓰기 ──
  const nickname = opts.reason === "account_deleted" ? DELETED_USER_NAME : (me?.nickname ?? "");
  const leaveLogId = appendLog(tx, teamId, {
    type: "member.leave",
    actorUid: uid,
    targetType: "member",
    targetId: uid,
    targetLabel: me?.nickname ?? "",
    data: { reason: opts.reason ?? "leave", newLeaderUid },
  });

  const teamPatch: Record<string, unknown> = { memberUids: team.memberUids.filter((u) => u !== uid) };
  if (newLeaderUid) teamPatch.leaderUid = newLeaderUid;
  // 진행 중 경고의 대상자가 나가면 재가입을 막는다 (보안 리뷰 H4): 종료(지금) + 7일, 원래 추방 투표 마감이 더 늦으면 그때까지
  if (myActiveCases.length > 0) {
    let until = now + COOLDOWN;
    for (const c of myActiveCases) {
      const vote = voteSnaps.find((v) => v.id === c.voteId);
      const closesAt = vote?.get("closesAt") as Timestamp | undefined;
      const voteEnd = closesAt ? closesAt.toMillis() : (c.reviewDueAt ?? c.defenseDueAt ?? c.secondDueAt) + KICK_DURATION;
      until = Math.max(until, voteEnd);
    }
    teamPatch[`rejoinBlockedUntil.${uid}`] = until;
  }
  tx.update(teamRef, teamPatch);
  tx.update(membersOf(teamId).doc(uid), { status: "left", leftAt: ts(now), role: "member", nickname });
  if (newLeaderUid) {
    tx.update(membersOf(teamId).doc(newLeaderUid), { role: "leader" });
    const heir = others.find((m) => m.uid === newLeaderUid);
    appendLog(tx, teamId, {
      type: "leader.transfer",
      actorUid: uid,
      targetType: "member",
      targetId: newLeaderUid,
      targetLabel: heir?.nickname ?? "",
      data: { from: uid, to: newLeaderUid, auto: !opts.successorUid },
    });
  }

  // 맡던 미완료 일은 "담당자 없음" + 수락 상태 초기화 (9.1 #23). 완료한 일은 이름이 남는다
  for (const doc of tasksSnap.docs) {
    const parsed = taskSchema.safeParse(normalizeTimestamps({ id: doc.id, ...doc.data() }));
    const status = parsed.success ? parsed.data.status : (doc.get("status") as string | undefined);
    const archived = parsed.success ? parsed.data.archived : Boolean(doc.get("archived"));
    if (status === "done" || archived) continue;
    // 풀린 담당을 남겨 둔다 — 같은 사람이 다시 들어오면 그대로 되돌린다 (2차 검수 N1: 나갔다 들어와 근거 지우기 방지)
    const raw = doc.data();
    tx.update(doc.ref, {
      assigneeUid: null,
      acceptance: "none",
      assignedBy: null,
      assignedAt: null,
      acceptedAt: null,
      releasedFrom: {
        uid,
        acceptance: (raw.acceptance as string | undefined) ?? "none",
        acceptedAt: raw.acceptedAt ?? null,
        assignedBy: (raw.assignedBy as string | undefined) ?? null,
        assignedAt: raw.assignedAt ?? null,
        at: Timestamp.fromMillis(now),
        dueAt: raw.dueAt ?? null, // 나갈 때의 마감 (3차 확인 M3)
      },
      updatedAt: Timestamp.fromMillis(now),
      lastLogId: leaveLogId,
    });
  }
  return { newLeaderUid };
}

export async function leaveTeam(
  uid: string,
  teamId: string,
  successorUid: string | undefined,
  now = serverNow(),
): Promise<{ left: true; newLeaderUid: string | null }> {
  const result = await adminDb().runTransaction((tx) => leaveInTx(tx, uid, teamId, now, { successorUid }));
  await afterMemberLeft(teamId, uid, now);
  return { left: true, newLeaderUid: result.newLeaderUid };
}

/* ── #10 팀 삭제 요청 · #11 취소 · #12 동기화 ──────── */

/** 팀과 모든 하위 문서 · 초대 코드를 지운다 (복구 불가 — 9.3) */
export async function deleteTeamNow(teamId: string): Promise<void> {
  const db = adminDb();
  const teamRef: DocumentReference = teams().doc(teamId);
  const inviteSnap = await invites().where("teamId", "==", teamId).get();
  const batch = db.batch();
  inviteSnap.docs.forEach((d) => batch.delete(d.ref));
  await batch.commit();
  await db.recursiveDelete(teamRef);
}

export async function requestDeleteTeam(
  uid: string,
  teamId: string,
  confirmName: string,
  now = serverNow(),
): Promise<{ status: "pendingDelete"; deleteAfter: number } | { status: "deleted" }> {
  const outcome = await adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireLeader(teamId, uid, tx);
    if (confirmName.trim() !== team.name) throw validationError({ confirmName: "팀 이름이 맞지 않아요." });
    // 진행 중 경고가 있으면 삭제로 절차를 없애지 못하게 막는다 (보안 리뷰 H6 · M7)
    const active = await tx.get(teamRef.collection("cases").where("status", "in", [...ACTIVE_CASE_STATUSES]).limit(1));
    if (!active.empty) throw apiError("CASE_ACTIVE_EXISTS", "진행 중인 경고가 끝난 뒤에 팀을 삭제할 수 있어요.");
    if (team.memberUids.length <= 1) {
      tx.update(teamRef, { deleting: true }); // 삭제 실행 중 표시 — 그사이 가입 · 복구 거부 (M7)
      return { kind: "now" as const }; // 혼자인 팀은 즉시 삭제
    }
    if (team.status === "pendingDelete" && team.deleteAfter !== null) {
      return { kind: "pending" as const, deleteAfter: team.deleteAfter }; // 이미 요청됨 (멱등)
    }
    const deleteAfter = now + DELETE_GRACE_MS;
    tx.update(teamRef, { status: "pendingDelete", deleteAfter: ts(deleteAfter), deleteRequestedBy: uid });
    appendLog(tx, teamId, {
      type: "team.delete_request",
      actorUid: uid,
      targetType: "team",
      targetId: teamId,
      targetLabel: team.name,
      data: { deleteAfter },
    });
    return { kind: "pending" as const, deleteAfter };
  });
  if (outcome.kind === "now") {
    await deleteTeamNow(teamId);
    return { status: "deleted" };
  }
  return { status: "pendingDelete", deleteAfter: outcome.deleteAfter };
}

/** 유예 중 삭제 취소 — 팀원 누구나 (3.2 A8, 팀장 단독 파괴 방지) */
export async function restoreTeam(uid: string, teamId: string): Promise<{ status: "active" }> {
  return adminDb().runTransaction(async (tx) => {
    const { team, teamRef } = await requireMember(teamId, uid, tx);
    if (team.deleting) throw apiError("NOT_FOUND"); // 이미 삭제 실행 중 (M7)
    if (team.status !== "pendingDelete") throw apiError("CASE_WRONG_STATE");
    tx.update(teamRef, { status: "active", deleteAfter: null, deleteRequestedBy: null });
    appendLog(tx, teamId, {
      type: "team.delete_cancel",
      actorUid: uid,
      targetType: "team",
      targetId: teamId,
      targetLabel: team.name,
      data: {},
    });
    return { status: "active" as const };
  });
}

/**
 * 시간이 지나서 생기는 일을 처리한다 (팀 화면에 들어올 때 호출, 여러 번 불러도 결과가 같다).
 * ① 팀 삭제 유예 만료 → 삭제 ② 나간 사람 후속 처리가 빠진 것 보충 ③ 마감 지난 투표 확정(#17과 같은 함수,
 * 추방 투표면 사건 결과까지 같은 트랜잭션) ④ 사건 기한 경과(#26과 같은 함수). ③이 ④보다 먼저여야
 * 마감된 추방 투표의 결과가 사건에 바로 반영된다.
 */
export async function syncTeam(uid: string, teamId: string, now = serverNow()): Promise<{ status: "active" | "pendingDelete" | "deleted" }> {
  const { team } = await requireMember(teamId, uid);
  if (team.status === "pendingDelete" && team.deleteAfter !== null && now >= team.deleteAfter) {
    // 복구(#11)와 겹치지 않게: 아직 유예 만료 상태인지 트랜잭션에서 다시 보고 deleting 표시 (보안 리뷰 M7)
    const go = await adminDb().runTransaction(async (tx) => {
      const fresh = await readTeam(teams().doc(teamId), tx);
      if (!fresh || fresh.status !== "pendingDelete" || fresh.deleteAfter === null || now < fresh.deleteAfter) return false;
      tx.update(teams().doc(teamId), { deleting: true });
      return true;
    });
    if (go) {
      await deleteTeamNow(teamId);
      return { status: "deleted" };
    }
  }
  await repairDepartedMembers(teamId, team.memberUids, now);
  await syncVotes(teamId, now);
  await syncCases(teamId, now);
  return { status: team.status };
}

/* ── #13 계정 삭제 ─────────────────────────────────── */

export async function deleteAccount(uid: string, authTimeMs: number, now = serverNow()): Promise<{ deleted: true }> {
  // 로그인 시각(토큰)은 실제 시계라 실제 지금과 비교한다 (시연 시계 MOYEO_DEMO_NOW와 섞지 않음)
  if (Date.now() - authTimeMs > RECENT_LOGIN_MS) throw apiError("RECENT_LOGIN_REQUIRED");
  const db = adminDb();

  // 0) 컬렉션 그룹 조회를 먼저 — 인덱스 문제 등으로 실패하면 아무것도 바꾸기 전에 멈춘다 (보안 리뷰 H7).
  //    순서: 조회 → 모든 팀 나가기 → 이름 바꾸기 → Auth 삭제. 중간에 실패해도 Auth 계정이 남아 다시 시도할 수 있다
  //    (이미 나간 팀은 memberUids 조회에 안 나오므로 다시 시도해도 결과가 같다).
  const old = await db.collectionGroup("members").where("uid", "==", uid).get();

  // 1) 참여 중인 팀마다 나가기 (팀장이면 자동 위임). 혼자인 팀은 바로 삭제
  const mine = await teams().where("memberUids", "array-contains", uid).get();
  for (const doc of mine.docs) {
    const memberUids = (doc.get("memberUids") as string[] | undefined) ?? [];
    if (memberUids.length <= 1) {
      await deleteTeamNow(doc.id);
      continue;
    }
    await db.runTransaction((tx) => leaveInTx(tx, uid, doc.id, now, { reason: "account_deleted" }));
    await afterMemberLeft(doc.id, uid, now);
  }

  // 2) 예전에 나간 팀의 이름도 "탈퇴한 사용자"로 (9.3). 그사이 지워진 팀의 문서는 건너뛴다
  const batch = db.batch();
  const stillThere = old.docs.length ? await db.getAll(...old.docs.map((d) => d.ref)) : [];
  stillThere.filter((d) => d.exists).forEach((d) => batch.update(d.ref, { nickname: DELETED_USER_NAME }));
  batch.delete(db.collection("users").doc(uid));
  await batch.commit();

  // 3) Auth 계정 삭제
  await adminAuth()
    .deleteUser(uid)
    .catch((e: unknown) => {
      if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
    });
  return { deleted: true };
}
