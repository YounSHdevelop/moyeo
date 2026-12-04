// 대시보드 쓰기 (6.8절) — 고정 공지(B2) · 공지 읽음 · 활동 확인 시각(B6).
// 보안 리뷰(C3) 뒤로 공지 걸기 · 바꾸기 · 내리기는 서버 API(기록 notice.set · notice.clear와 함께).
// 브라우저가 직접 쓰는 것은 둘뿐 (firestore.rules):
//  - 읽음 표시: 내용은 그대로, readBy에 나만 추가 (arrayUnion)
//  - 내 members 문서의 lastSeenAt (서버 시계 기준 — 기록 시각과 같은 시계라야 안 읽음 점이 맞다)
import { Timestamp, arrayUnion, doc, updateDoc, type Firestore } from "firebase/firestore";
import { noticeResponse } from "@/domain/schemas";
import type { Uid } from "@/domain/types";
import { api } from "./apiClient";
import { nowMs } from "./serverClock";

export const NOTICE_MAX = 200;

function teamRef(db: Firestore, teamId: string) {
  return doc(db, "teams", teamId);
}

/** 공지 고정 · 바꾸기 (B2). 바꾸면 읽음은 나만 남는다 */
export async function setPinnedNotice(_db: Firestore, teamId: string, _uid: Uid, text: string): Promise<void> {
  await api("PUT", `/api/teams/${encodeURIComponent(teamId)}/notice`, { text: text.trim() }, noticeResponse);
}

/** 공지 내리기 */
export async function clearPinnedNotice(teamId: string): Promise<void> {
  await api("DELETE", `/api/teams/${encodeURIComponent(teamId)}/notice`, undefined, noticeResponse);
}

/** 공지 읽음 표시 (대시보드를 본 팀원) */
export function markNoticeRead(db: Firestore, teamId: string, uid: Uid): Promise<void> {
  return updateDoc(teamRef(db, teamId), { "pinnedNotice.readBy": arrayUnion(uid) });
}

/**
 * 활동을 여기까지 봤다 (안 읽음 점 기준). 기록 시각(서버 시계 serverNow)과 같은 시계로 적는다.
 * 규칙이 "요청 시각(실제 시각) 이하"만 받으므로 실제 시각을 넘지 않게, 1초 앞당겨 보낸다 (시계 오차 여유).
 */
export function touchLastSeen(db: Firestore, teamId: string, uid: Uid): Promise<void> {
  const at = Math.min(nowMs(), Date.now()) - 1000;
  return updateDoc(doc(db, "teams", teamId, "members", uid), { lastSeenAt: Timestamp.fromMillis(at) });
}
