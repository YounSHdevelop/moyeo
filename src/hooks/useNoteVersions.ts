"use client";

// 회의 메모 이전 버전 (2차 검수 N8): 서버가 저장할 때 바로 전 내용을 noteVersions에 보관한다(최근 30개). 열었을 때만 구독.
import { collection, orderBy, query } from "firebase/firestore";
import { useMemo } from "react";
import { noteVersionSchema } from "@/domain/schemas";
import type { NoteVersion } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { useCollection, type SubscriptionStatus } from "./useCollection";

export function useNoteVersions(teamId: string, meetingId: string, enabled: boolean): { versions: NoteVersion[]; status: SubscriptionStatus } {
  const db = getClientDb();
  const q = useMemo(
    () => (enabled ? query(collection(db, "teams", teamId, "meetings", meetingId, "noteVersions"), orderBy("version", "desc")) : null),
    [db, teamId, meetingId, enabled],
  );
  const { data, status } = useCollection(q, noteVersionSchema);
  return { versions: data, status };
}
