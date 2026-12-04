"use client";

// 대시보드 "최근 활동"(3.2 B6) · 고정 공지 읽음(B2) 훅.
import { limit, onSnapshot, orderBy, query, type FirestoreError } from "firebase/firestore";
import { useCallback, useEffect, useRef, useState } from "react";
import { ACTIVITY_PAGE } from "@/domain/activity";
import { logSchema } from "@/domain/schemas";
import type { Log, Ms, PinnedNotice, Uid } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { parseDoc } from "@/services/converters";
import { markNoticeRead, touchLastSeen } from "@/services/dashboardService";
import { logsCol } from "@/services/taskService";
import type { SubscriptionStatus } from "./useCollection";

export interface ActivityState {
  logs: Log[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  /** 더 불러올 기록이 있는가 */
  hasMore: boolean;
  /** "더 보기"를 눌러 불러오는 중 (이미 보이는 목록은 그대로 둔다) */
  loadingMore: boolean;
  loadMore: () => void;
  retry: () => void;
}

interface Snap {
  logs: Log[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  hasMore: boolean;
  /** 이 결과를 만든 구독 (팀 · 개수 · 다시 시도 횟수) */
  key: string;
}

/**
 * 팀 활동 기록 최신 순 구독. 처음 30건, loadMore()마다 30건 더 (B6).
 * 한 건 더(n + 1) 받아서 "더 보기"가 필요한지 판단한다. 더 불러오는 동안 이전 목록을 유지해 화면이 비지 않는다.
 */
export function useActivityLogs(teamId: string, pageSize = ACTIVITY_PAGE): ActivityState {
  const [count, setCount] = useState(pageSize);
  const [attempt, setAttempt] = useState(0);
  const [snap, setSnap] = useState<Snap>({ logs: [], status: "loading", error: null, hasMore: false, key: "" });
  const key = `${teamId}|${count}|${attempt}`;

  useEffect(() => {
    const q = query(logsCol(getClientDb(), teamId), orderBy("createdAt", "desc"), limit(count + 1));
    const k = `${teamId}|${count}|${attempt}`;
    return onSnapshot(
      q,
      (qs) => {
        const logs: Log[] = [];
        for (const d of qs.docs) {
          const l = parseDoc(d, logSchema);
          if (l) logs.push(l);
        }
        setSnap({ logs: logs.slice(0, count), status: "ready", error: null, hasMore: qs.size > count, key: k });
      },
      (error) => {
        // 권한 없음은 나가기 · 추방 · 없는 주소에서 생기는 정상 상태 (화면이 찾을 수 없음으로 처리)
        if (error.code !== "permission-denied") console.warn("[useActivityLogs] 구독 오류", error.code);
        setSnap({ logs: [], status: "error", error, hasMore: false, key: k });
      },
    );
  }, [teamId, count, attempt]);

  const loadMore = useCallback(() => setCount((n) => n + pageSize), [pageSize]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  const sameTeam = snap.key.startsWith(`${teamId}|`);
  const fresh = snap.key === key;
  // 더 보기 중: 같은 팀의 이전 결과를 계속 보여 준다
  if (!fresh && sameTeam && snap.status === "ready") {
    return { logs: snap.logs, status: "ready", error: null, hasMore: snap.hasMore, loadingMore: true, loadMore, retry };
  }
  if (!fresh) return { logs: [], status: "loading", error: null, hasMore: false, loadingMore: false, loadMore, retry };
  return { logs: snap.logs, status: snap.status, error: snap.error, hasMore: snap.hasMore, loadingMore: false, loadMore, retry };
}

/**
 * 안 읽음 점의 기준 시각. 대시보드에 들어온 순간의 내 lastSeenAt을 붙잡아 두고(보는 동안 점이 사라지지 않게),
 * 목록을 한 번 본 뒤와 화면을 떠날 때(다른 화면으로 이동 · 탭 숨김) lastSeenAt을 서버 시계(기록 시각과 같은 시계) 기준으로 갱신한다.
 */
export function useLastSeenBaseline(teamId: string, uid: Uid | null, lastSeenAt: Ms | null, ready: boolean): Ms | null {
  const [baseline, setBaseline] = useState<{ key: string; at: Ms } | null>(null);
  const key = `${teamId}|${uid ?? ""}`;
  if (uid && lastSeenAt !== null && baseline?.key !== key) {
    setBaseline({ key, at: lastSeenAt });
  }

  // 본 뒤 한 번
  const touched = useRef<string | null>(null);
  useEffect(() => {
    if (!uid || !ready || touched.current === key) return;
    touched.current = key;
    touchLastSeen(getClientDb(), teamId, uid).catch(() => undefined); // 실패해도 다음에 다시 (화면은 그대로)
  }, [teamId, uid, ready, key]);

  // 떠날 때 (보는 동안 새로 생긴 활동까지 읽은 것으로)
  useEffect(() => {
    if (!uid) return;
    const touch = () => {
      touchLastSeen(getClientDb(), teamId, uid).catch(() => undefined);
    };
    const onHide = () => {
      if (document.visibilityState === "hidden") touch();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => {
      document.removeEventListener("visibilitychange", onHide);
      touch();
    };
  }, [teamId, uid]);

  return baseline?.key === key ? baseline.at : null;
}

/** 고정 공지를 본 팀원은 읽음에 내 이름을 더한다 (B2). 팀이 삭제 유예 중이면 규칙상 쓸 수 없어 건너뛴다 */
export function useMarkNoticeRead(teamId: string, uid: Uid | null, notice: PinnedNotice | null, teamActive: boolean): void {
  const done = useRef<string | null>(null);
  const needs = notice !== null && uid !== null && teamActive && !notice.readBy.includes(uid);
  const key = notice ? `${teamId}|${notice.at}|${notice.byUid}` : null;
  useEffect(() => {
    if (!needs || !uid || key === null || done.current === key) return;
    done.current = key;
    markNoticeRead(getClientDb(), teamId, uid).catch((e: unknown) => {
      done.current = null; // 다음 변경 때 다시 시도
      console.warn("[useMarkNoticeRead] 읽음 표시 실패", (e as { code?: string }).code);
    });
  }, [needs, uid, key, teamId]);
}
