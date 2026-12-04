import "server-only";
// 경고 사건 서버 로직 (API #19~27). 담당: 사건·리포트 에이전트.
// 아래 함수 시그니처는 투표 에이전트와의 계약이다. 이름·인자를 바꾸지 말 것.
import type { Transaction } from "firebase-admin/firestore";
import type { Vote } from "@/domain/types";
import type { Decision } from "@/domain/vote";

/**
 * 추방(kick) 투표가 마감될 때 투표 마감 함수(#17, server/votes.ts)가 같은 트랜잭션 안에서 부른다.
 * 사건 상태 갱신, 가결이면 팀에서 제거·담당 해제·caseLock 해제·팀장 위임까지 처리한다.
 * 주의: Firestore 트랜잭션은 모든 읽기가 쓰기보다 먼저여야 하므로, 이 함수는 호출자가 쓰기를 하기 전에 불러야 한다.
 */
export async function applyKickVoteResult(
  _tx: Transaction,
  _teamId: string,
  _vote: Vote,
  _decision: Decision,
  _now: number,
): Promise<void> {
  throw new Error("applyKickVoteResult: 사건 에이전트가 구현 예정");
}
