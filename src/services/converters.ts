// Firestore 문서 ↔ 앱 값 변환 (6.8절).
// 읽기: Timestamp → ms, { id, ...data }, zod 검증 (실패한 문서는 건너뛰고 콘솔 경고 — 8.5절)
// 쓰기: ms → Timestamp
import { Timestamp, type DocumentSnapshot } from "firebase/firestore";
import type { z } from "zod";
import { normalizeTimestamps } from "@/lib/normalize";

export { normalizeTimestamps };

/** 문서 → 검증된 값. 검증에 실패하면 null (화면 전체가 죽지 않게) */
export function parseDoc<T>(snap: DocumentSnapshot, schema: z.ZodType<T>): T | null {
  if (!snap.exists()) return null;
  const raw = normalizeTimestamps({ id: snap.id, ...snap.data({ serverTimestamps: "estimate" }) });
  const result = schema.safeParse(raw);
  if (!result.success) {
    console.warn(`[converters] ${snap.ref.path} 문서 형식이 맞지 않아 건너뛰었어요.`, result.error.issues);
    return null;
  }
  return result.data;
}

/** ms → Firestore Timestamp (null은 그대로) */
export function toTimestamp(value: number): Timestamp;
export function toTimestamp(value: number | null): Timestamp | null;
export function toTimestamp(value: number | null): Timestamp | null {
  return value === null ? null : Timestamp.fromMillis(value);
}
