// 대시보드 쓰기 (6.8절) — 고정 공지(B2) · 공지 읽음 · 활동 확인 시각(B6).
// 보안 규칙(firestore.rules teams.noticeRule · members · logs)이 요구하는 형식을 그대로 지킨다:
//  - 공지 쓰기/바꾸기: pinnedNotice = {text 1~200, byUid 나, at serverTimestamp, readBy [나]} + notice.set 기록을 한 묶음
//  - 읽음 표시: 내용은 그대로, readBy에 나만 추가 (arrayUnion)
//  - 내 members 문서의 lastSeenAt만 serverTimestamp로
import { arrayUnion, collection, doc, serverTimestamp, updateDoc, writeBatch, type Firestore } from "firebase/firestore";
import type { Uid } from "@/domain/types";

export const NOTICE_MAX = 200;

function teamRef(db: Firestore, teamId: string) {
  return doc(db, "teams", teamId);
}

/** 공지 고정 · 바꾸기 (B2). 바꾸면 읽음은 나만 남는다 */
export function setPinnedNotice(db: Firestore, teamId: string, uid: Uid, text: string, teamName: string): Promise<void> {
  const body = text.trim();
  const batch = writeBatch(db);
  const logRef = doc(collection(db, "teams", teamId, "logs"));
  batch.update(teamRef(db, teamId), {
    pinnedNotice: { text: body, byUid: uid, at: serverTimestamp(), readBy: [uid] },
  });
  batch.set(logRef, {
    type: "notice.set",
    actorUid: uid,
    targetType: "team",
    targetId: teamId,
    targetLabel: teamName.slice(0, 100),
    data: { length: Array.from(body).length },
    createdAt: serverTimestamp(),
  });
  return batch.commit();
}

/** 공지 읽음 표시 (대시보드를 본 팀원) */
export function markNoticeRead(db: Firestore, teamId: string, uid: Uid): Promise<void> {
  return updateDoc(teamRef(db, teamId), { "pinnedNotice.readBy": arrayUnion(uid) });
}

/** 활동을 여기까지 봤다 (안 읽음 점 기준) */
export function touchLastSeen(db: Firestore, teamId: string, uid: Uid): Promise<void> {
  return updateDoc(doc(db, "teams", teamId, "members", uid), { lastSeenAt: serverTimestamp() });
}
