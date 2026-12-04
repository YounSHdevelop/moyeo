import "server-only";
// 인증 · 권한 확인 (8.1 ②④). 권한은 토큰이 아니라 DB(memberUids · leaderUid)로 판단한다 (8.2).
import type { DocumentReference, Transaction } from "firebase-admin/firestore";
import type { Team } from "@/domain/types";
import { adminAuth, adminDb } from "./admin";
import { readTeam } from "./docs";
import { apiError } from "./http";

export interface AuthedUser {
  uid: string;
  email: string | null;
  /** 마지막으로 로그인한 시각(ms) — 계정 삭제처럼 최근 로그인이 필요한 작업에 쓴다 */
  authTimeMs: number;
}

/** Authorization: Bearer <ID 토큰> 검증. 없거나 만료 · 위조면 401 */
export async function requireUser(req: Request): Promise<AuthedUser> {
  const header = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  if (!match) throw apiError("UNAUTHENTICATED");
  try {
    const decoded = await adminAuth().verifyIdToken(match[1]);
    return { uid: decoded.uid, email: decoded.email ?? null, authTimeMs: decoded.auth_time * 1000 };
  } catch (error) {
    // 토큰 자체가 잘못된 경우(auth/…)만 401. 인증 서버에 닿지 못한 일시적 문제를 "로그인 만료"로 보여 주지 않는다.
    const code = String((error as { code?: unknown } | null)?.code ?? "");
    if (code.startsWith("auth/") && code !== "auth/internal-error" && code !== "auth/network-request-failed") {
      throw apiError("UNAUTHENTICATED");
    }
    if (code === "auth/internal-error" || code === "auth/network-request-failed" || code === "app/network-error") {
      console.error("[auth] 토큰 확인 중 인증 서버 오류", error);
      throw apiError("UNAVAILABLE");
    }
    throw apiError("UNAUTHENTICATED");
  }
}

export interface MemberContext {
  team: Team;
  teamRef: DocumentReference;
}

/**
 * 팀원인지 확인. 팀이 없거나 팀원이 아니면 404 (남의 팀인지 없는 팀인지 알려 주지 않는다 — 8.3).
 * 트랜잭션 안에서 부를 때는 tx를 넘긴다 (읽기가 쓰기보다 먼저여야 한다).
 */
export async function requireMember(teamId: string, uid: string, tx?: Transaction): Promise<MemberContext> {
  const teamRef = adminDb().collection("teams").doc(teamId);
  const team = await readTeam(teamRef, tx);
  if (!team || !team.memberUids.includes(uid)) throw apiError("NOT_FOUND");
  return { team, teamRef };
}

/** 팀장만 (팀원이 아니면 404, 팀원이지만 팀장이 아니면 403) */
export async function requireLeader(teamId: string, uid: string, tx?: Transaction): Promise<MemberContext> {
  const ctx = await requireMember(teamId, uid, tx);
  if (ctx.team.leaderUid !== uid) throw apiError("FORBIDDEN");
  return ctx;
}

/** 삭제 유예 중인 팀이면 409 (새 투표 · 사건 · 가입 · 수정 차단 — 9.1 #16) */
export function assertTeamActive(team: Team): void {
  if (team.status !== "active") throw apiError("TEAM_PENDING_DELETE");
}
