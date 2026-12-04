"use client";

// 알림함 구독 (2차 검수): teams/{t}/members/{나}/inbox — 서버만 쓰고, 나만 읽고, 읽음 표시만 내가 바꾼다(firestore.rules).
import { collection, doc, limit, orderBy, query, updateDoc, writeBatch } from "firebase/firestore";
import { useCallback, useMemo } from "react";
import { INBOX_PAGE } from "@/domain/inbox";
import { inboxItemSchema } from "@/domain/schemas";
import type { InboxItem } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useCollection, type SubscriptionStatus } from "./useCollection";

export interface InboxState {
  items: InboxItem[];
  unread: number;
  status: SubscriptionStatus;
  markRead: (id: string) => Promise<void>;
  markAllRead: () => Promise<void>;
}

export function useInbox(teamId: string | null, uid: string | null): InboxState {
  const db = getClientDb();
  const q = useMemo(
    () => (teamId && uid ? query(collection(db, "teams", teamId, "members", uid, "inbox"), orderBy("createdAt", "desc"), limit(INBOX_PAGE)) : null),
    [db, teamId, uid],
  );
  const { data, status } = useCollection(q, inboxItemSchema);
  const unread = data.filter((i) => !i.read).length;
  const markRead = useCallback(
    async (id: string) => {
      if (!teamId || !uid) return;
      await updateDoc(doc(db, "teams", teamId, "members", uid, "inbox", id), { read: true });
    },
    [db, teamId, uid],
  );
  const markAllRead = useCallback(async () => {
    if (!teamId || !uid) return;
    const batch = writeBatch(db);
    for (const i of data) if (!i.read) batch.update(doc(db, "teams", teamId, "members", uid, "inbox", i.id), { read: true });
    await batch.commit();
  }, [db, teamId, uid, data]);
  return { items: data, unread, status, markRead, markAllRead };
}
