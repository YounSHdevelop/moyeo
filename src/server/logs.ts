import "server-only";
// 활동 기록 추가 (7.2 Log, 8.1 ⑥). 기록은 추가만 된다 — 수정 · 삭제 함수는 만들지 않는다.
// 서버 작업은 같은 트랜잭션(또는 batch) 안에서 appendLog를 불러 "변경 + 기록"을 한 묶음으로 저장한다.
import { Timestamp, type Transaction, type WriteBatch } from "firebase-admin/firestore";
import type { Log } from "@/domain/types";
import { adminDb } from "./admin";
import { serverNow } from "./clock";

export type LogInput = Omit<Log, "id" | "createdAt">;

/**
 * 트랜잭션 · batch에 기록 쓰기를 더하고 새 기록 ID를 돌려준다.
 * createdAt은 서버 시각(serverNow — 시연 시계를 켜면 그 시각, 실제 환경에서는 실제 시각)으로 저장된다.
 * 다른 서버 시각 필드와 같은 시계를 써야 한 화면에 날짜가 섞이지 않는다.
 */
export function appendLog(writer: Transaction | WriteBatch, teamId: string, log: LogInput): string {
  const ref = adminDb().collection("teams").doc(teamId).collection("logs").doc();
  const doc = {
    type: log.type,
    actorUid: log.actorUid,
    targetType: log.targetType,
    targetId: log.targetId,
    targetLabel: log.targetLabel,
    data: log.data,
    createdAt: Timestamp.fromMillis(serverNow()),
  };
  // Transaction.set과 WriteBatch.set은 모양이 같지만 타입이 달라 나눠 부른다
  if ("commit" in writer) (writer as WriteBatch).set(ref, doc);
  else (writer as Transaction).set(ref, doc);
  return ref.id;
}
