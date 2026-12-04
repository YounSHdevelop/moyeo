import "server-only";
// 서버용 문서 읽기 · 쓰기 변환. 읽기: Timestamp → ms + zod 검증. 쓰기: ms → Timestamp.
import { Timestamp, type DocumentReference, type DocumentSnapshot, type Transaction } from "firebase-admin/firestore";
import type { z } from "zod";
import { memberSchema, teamSchema } from "@/domain/schemas";
import type { Member, Team } from "@/domain/types";
import { normalizeTimestamps } from "@/lib/normalize";

/** 스냅샷 → 검증된 값 (없으면 null, 형식이 틀리면 예외 → 500: 서버가 쓴 문서가 틀린 것은 버그) */
export function snapToData<T>(snap: DocumentSnapshot, schema: z.ZodType<T>): T | null {
  if (!snap.exists) return null;
  const raw = normalizeTimestamps({ id: snap.id, ...snap.data() });
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw new Error(`문서 형식 오류: ${snap.ref.path} ${JSON.stringify(result.error.issues)}`);
  }
  return result.data;
}

export async function readDoc<T>(ref: DocumentReference, schema: z.ZodType<T>, tx?: Transaction): Promise<T | null> {
  const snap = tx ? await tx.get(ref) : await ref.get();
  return snapToData(snap, schema);
}

export const readTeam = (ref: DocumentReference, tx?: Transaction): Promise<Team | null> => readDoc(ref, teamSchema, tx);
export const readMember = (ref: DocumentReference, tx?: Transaction): Promise<Member | null> => readDoc(ref, memberSchema, tx);

/** ms → Timestamp */
export function ts(ms: number): Timestamp;
export function ts(ms: number | null): Timestamp | null;
export function ts(ms: number | null): Timestamp | null {
  return ms === null ? null : Timestamp.fromMillis(ms);
}

type TimestampKeys<T> = { [K in keyof T]: T[K] extends number | null ? K : never }[keyof T];

/** 객체의 지정한 ms 필드를 Timestamp로 바꾼 사본 (id 필드는 빼고 저장) */
export function toFirestore<T extends object>(data: T, msKeys: readonly TimestampKeys<T>[]): Record<string, unknown> {
  const out: Record<string, unknown> = { ...(data as Record<string, unknown>) };
  delete out.id;
  for (const key of msKeys) {
    const v = out[key as string];
    out[key as string] = typeof v === "number" ? Timestamp.fromMillis(v) : v;
  }
  return out;
}

/** Team → Firestore 문서 */
export function teamToFirestore(team: Team): Record<string, unknown> {
  const out = toFirestore(team, ["dueAt", "inviteExpiresAt", "deleteAfter", "createdAt"]);
  out.pinnedNotice = team.pinnedNotice ? { ...team.pinnedNotice, at: ts(team.pinnedNotice.at) } : null;
  return out;
}

/** Member → Firestore 문서 */
export function memberToFirestore(member: Member): Record<string, unknown> {
  return toFirestore(member, ["joinedAt", "leftAt", "lastSeenAt"]);
}
