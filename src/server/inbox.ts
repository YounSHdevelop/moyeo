import "server-only";
// 앱 안 알림함 (2차 검수: "모든 예외 처리는 기록과 당사자 알림이 남는다").
// teams/{teamId}/members/{uid}/inbox/{id} — 서버만 쓴다. 본인만 읽고, 읽음 표시(read: true)만 본인 브라우저가 바꾼다.
// 활동 기록(logs)과 같은 트랜잭션에서 부른다 → 변경 · 기록 · 알림이 한 묶음.
import { Timestamp, type Transaction, type WriteBatch } from "firebase-admin/firestore";
import type { InboxItem, Ms, Uid } from "@/domain/types";
import { adminDb } from "./admin";

export type InboxInput = Omit<InboxItem, "id" | "createdAt" | "read">;

/** 받는 사람마다 알림 한 건씩. 행동한 사람 본인에게는 보내지 않는다 */
export function notify(writer: Transaction | WriteBatch, teamId: string, to: readonly (Uid | null | undefined)[], item: InboxInput, now: Ms): number {
  const targets = Array.from(new Set(to.filter((u): u is Uid => typeof u === "string" && u !== "" && u !== item.actorUid)));
  for (const uid of targets) {
    const ref = adminDb().collection("teams").doc(teamId).collection("members").doc(uid).collection("inbox").doc();
    const doc = { ...item, targetLabel: item.targetLabel.slice(0, 100), createdAt: Timestamp.fromMillis(now), read: false };
    if ("commit" in writer) (writer as WriteBatch).set(ref, doc);
    else (writer as Transaction).set(ref, doc);
  }
  return targets.length;
}
