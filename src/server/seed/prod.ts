import "server-only";
// 실제 Firebase 프로젝트에 시연용 예시 팀을 넣을 때 쓰는 도구 (scripts/seed-prod.mjs가 부른다).
// 예시 팀 ID(t1 · t2) · 시드 계정(u-*) 밖의 문서는 읽기만 하고 절대 쓰거나 지우지 않는다.
import { Timestamp } from "firebase-admin/firestore";
import { normalizeInviteCode } from "@/domain/invite";
import { adminDb } from "../admin";
import { ts } from "../docs";
import { generateInviteCode } from "../teams";
import { SEED_USERS, TEAM_ID } from "./context";

export { runSeed } from "./index";
export { seedUsers } from "./users";
export { EXAMPLE_NOW, TEAM_ID, shiftDaysFor } from "./context";

const SEED_TEAM_IDS: string[] = Object.values(TEAM_ID);
const SEED_UIDS: string[] = SEED_USERS.map((u) => u.uid);

/** 예시 팀 ID 자리에 예시가 아닌 팀이 있으면 멈춘다 (실제 팀은 자동 ID라 겹칠 일은 없지만 한 번 더 확인) */
export async function assertSeedSlotsFree(): Promise<void> {
  for (const id of SEED_TEAM_IDS) {
    const snap = await adminDb().collection("teams").doc(id).get();
    if (!snap.exists) continue;
    const createdBy = snap.get("createdBy") as unknown;
    if (typeof createdBy !== "string" || !SEED_UIDS.includes(createdBy)) {
      throw new Error(`teams/${id}는 예시 팀이 아니에요 (만든 사람 ${String(createdBy)}). 지우지 않고 멈춰요.`);
    }
  }
}

/** 예시가 아닌 팀: 문서 ID → 마지막 수정 시각 (시드 전후 비교용) */
export async function snapshotOtherTeams(): Promise<Record<string, string>> {
  const snap = await adminDb().collection("teams").get();
  const out: Record<string, string> = {};
  for (const d of snap.docs) if (!SEED_TEAM_IDS.includes(d.id)) out[d.id] = d.updateTime.toDate().toISOString();
  return out;
}

/** 지금 팀에 걸린 초대 코드가 원하는 만료 시각이면 그 코드 (다시 넣어도 링크가 바뀌지 않게) */
export async function currentDemoInvite(teamId: string, expiresAt: number): Promise<string | null> {
  const team = await adminDb().collection("teams").doc(teamId).get();
  const code = team.exists ? normalizeInviteCode(String(team.get("inviteCode") ?? "")) : null;
  if (!code) return null;
  const invite = await adminDb().collection("invites").doc(code).get();
  const exp = invite.get("expiresAt") as Timestamp | undefined;
  return invite.exists && invite.get("teamId") === teamId && exp?.toMillis() === expiresAt ? code : null;
}

/**
 * 예시 팀의 초대 코드를 시연용 코드로 바꾼다 (형식은 rotateInvite와 같다: invites/{code} + 팀 문서의 inviteCode · inviteExpiresAt).
 * 원고의 예시 코드(WEB37KQ2)는 저장소에 적혀 있으므로 지운다. 사용 횟수 제한 필드는 없고, 정원(TEAM_CAPACITY)이 한도다.
 */
export async function setDemoInvite(teamId: string, expiresAt: number, preferred: string | null): Promise<string> {
  const db = adminDb();
  if (!SEED_TEAM_IDS.includes(teamId)) throw new Error("예시 팀에만 쓸 수 있어요");
  const teamRef = db.collection("teams").doc(teamId);
  const team = await teamRef.get();
  if (!team.exists) throw new Error(`teams/${teamId}가 없어요`);
  let code = preferred;
  for (let i = 0; !code && i < 5; i += 1) {
    const candidate = generateInviteCode();
    if (!(await db.collection("invites").doc(candidate).get()).exists) code = candidate;
  }
  if (!code) throw new Error("초대 코드를 만들지 못했어요");
  const oldCode = String(team.get("inviteCode") ?? "");
  const batch = db.batch();
  if (oldCode && oldCode !== code) {
    const old = await db.collection("invites").doc(oldCode).get();
    if (old.exists && old.get("teamId") === teamId) batch.delete(old.ref);
  }
  batch.set(db.collection("invites").doc(code), {
    code,
    teamId,
    teamName: team.get("name") as string,
    course: team.get("course") as string,
    expiresAt: ts(expiresAt),
    active: true,
  });
  batch.update(teamRef, { inviteCode: code, inviteExpiresAt: ts(expiresAt) });
  await batch.commit();
  return code;
}

export interface TeamSummary {
  name: string;
  members: number;
  inviteCode: string;
  inviteExpiresAt: string;
  dueAt: string;
  counts: Record<string, number>;
}

/** 넣은 뒤 확인: 팀 문서와 하위 컬렉션 문서 수 */
export async function summarizeTeam(teamId: string): Promise<TeamSummary | null> {
  const ref = adminDb().collection("teams").doc(teamId);
  const snap = await ref.get();
  if (!snap.exists) return null;
  const counts: Record<string, number> = {};
  for (const col of await ref.listCollections()) counts[col.id] = (await col.count().get()).data().count;
  const iso = (v: unknown) => (v instanceof Timestamp ? v.toDate().toISOString() : String(v));
  return {
    name: String(snap.get("name")),
    members: ((snap.get("memberUids") as string[] | undefined) ?? []).length,
    inviteCode: String(snap.get("inviteCode")),
    inviteExpiresAt: iso(snap.get("inviteExpiresAt")),
    dueAt: iso(snap.get("dueAt")),
    counts,
  };
}
