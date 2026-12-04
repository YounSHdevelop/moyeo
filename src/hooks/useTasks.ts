"use client";

// 할 일 구독 (6.7 useTasks · useMyTasks · useComments) — 팀의 할 일 컬렉션을 통째로 구독하고 화면에서 걸러 낸다(6.9).
// 카드마다 "저장 중" 점을 보여 주려고 문서별 hasPendingWrites도 모은다(6.10).
import {
  limit,
  onSnapshot,
  orderBy,
  query,
  where,
  type FirestoreError,
} from "firebase/firestore";
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { teamProgress, type Progress } from "@/domain/report";
import { logSchema, taskCommentSchema, taskSchema } from "@/domain/schemas";
import { groupByStatus, myTasks } from "@/domain/task";
import type { Log, Task, TaskStatus } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import { applyOptimistic, optimisticVersion, subscribeOptimistic } from "@/lib/optimistic";
import { parseDoc } from "@/services/converters";
import { commentsCol, logsCol, tasksCol } from "@/services/taskService";
import { useCollection, type SubscriptionStatus } from "./useCollection";

export interface TaskListState {
  /** 보관 포함 전체 */
  all: Task[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  /** 아직 서버에 저장되지 않은 카드 ID */
  pendingIds: ReadonlySet<string>;
  retry: () => void;
}

interface Snap {
  all: Task[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  pendingIds: ReadonlySet<string>;
  key: string | null;
  attempt: number;
}

const EMPTY_SET: ReadonlySet<string> = new Set();

/** 팀 할 일 전체 구독 (teamId가 null이면 구독하지 않음) */
export function useTaskList(teamId: string | null): TaskListState {
  const [attempt, setAttempt] = useState(0);
  const [snap, setSnap] = useState<Snap>({ all: [], status: "loading", error: null, pendingIds: EMPTY_SET, key: null, attempt: 0 });

  useEffect(() => {
    if (!teamId) return;
    const unsubscribe = onSnapshot(
      tasksCol(getClientDb(), teamId),
      { includeMetadataChanges: true },
      (qs) => {
        const all: Task[] = [];
        const pending = new Set<string>();
        for (const d of qs.docs) {
          const t = parseDoc(d, taskSchema);
          if (!t) continue;
          all.push(t);
          if (d.metadata.hasPendingWrites) pending.add(t.id);
        }
        setSnap({ all, status: "ready", error: null, pendingIds: pending, key: teamId, attempt });
      },
      (error) => {
        // 권한 없음은 나가기 · 추방 · 없는 주소에서 생기는 정상 상태 (화면이 찾을 수 없음으로 처리)
        if (error.code !== "permission-denied") console.warn("[useTaskList] 구독 오류", error.code);
        setSnap({ all: [], status: "error", error, pendingIds: EMPTY_SET, key: teamId, attempt });
      },
    );
    return unsubscribe;
  }, [teamId, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // 서버로 보낸 쓰기의 낙관적 반영 (보안 리뷰 뒤 SDK 지연 보정 대신)
  const optimistic = useSyncExternalStore(subscribeOptimistic, optimisticVersion, optimisticVersion);
  const overlaid = useMemo(() => {
    if (!teamId) return null;
    const o = applyOptimistic(`teams/${teamId}/tasks`, snap.all);
    if (o.pendingIds.size === 0) return { all: snap.all, pendingIds: snap.pendingIds };
    return { all: o.docs, pendingIds: new Set([...snap.pendingIds, ...o.pendingIds]) as ReadonlySet<string> };
    // optimistic(version)이 바뀌면 다시 계산
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, snap.all, snap.pendingIds, optimistic]);
  if (!teamId || snap.key !== teamId || snap.attempt !== attempt || !overlaid) {
    return { all: [], status: "loading", error: null, pendingIds: EMPTY_SET, retry };
  }
  return { all: overlaid.all, status: snap.status, error: snap.error, pendingIds: overlaid.pendingIds, retry };
}

export interface TasksState extends TaskListState {
  /** 보관 안 된 카드 */
  tasks: Task[];
  archived: Task[];
  byStatus: Record<TaskStatus, Task[]>;
  progress: Progress;
}

/** 보드용: 보관 안 된 카드 · 열별 · 진행률 (파생 값은 저장하지 않고 계산, 6.7) */
export function useTasks(teamId: string | null): TasksState {
  const list = useTaskList(teamId);
  const derived = useMemo(() => {
    const tasks = list.all.filter((t) => !t.archived);
    const archived = list.all.filter((t) => t.archived).sort((a, b) => b.updatedAt - a.updatedAt);
    return { tasks, archived, byStatus: groupByStatus(tasks), progress: teamProgress(list.all) };
  }, [list.all]);
  return { ...list, ...derived };
}

export interface MyTasksState {
  /** 수락 대기 먼저, 그다음 마감 가까운 순, 완료는 맨 뒤 (B3) */
  tasks: Task[];
  /** 수락 대기 중인 배정 */
  pending: Task[];
  status: SubscriptionStatus;
  error: FirestoreError | null;
  retry: () => void;
}

/**
 * 대시보드 "내 할 일" 카드용 (3.2 B3). 수락 · 거절 버튼은 useTaskActions(teamId)의 accept / decline을 쓰면 된다.
 * 예: const { tasks, pending, status } = useMyTasks(teamId, user.uid)
 */
export function useMyTasks(teamId: string | null, uid: string | null): MyTasksState {
  const list = useTaskList(teamId);
  const tasks = useMemo(() => (uid ? myTasks(list.all, uid) : []), [list.all, uid]);
  const pending = useMemo(() => tasks.filter((t) => t.acceptance === "pending"), [tasks]);
  return { tasks, pending, status: list.status, error: list.error, retry: list.retry };
}

/** 카드 의견 (패널이 열렸을 때만 구독, 6.9) */
export function useComments(teamId: string, taskId: string | null) {
  const q = useMemo(
    () => (taskId ? query(commentsCol(getClientDb(), teamId, taskId), orderBy("createdAt", "asc")) : null),
    [teamId, taskId],
  );
  return useCollection(q, taskCommentSchema, taskId ? `teams/${teamId}/tasks/${taskId}/comments` : undefined);
}

/** 카드 기록 (최신 순 50건) */
export function useTaskLogs(teamId: string, taskId: string | null) {
  const q = useMemo(
    () => (taskId ? query(logsCol(getClientDb(), teamId), where("targetId", "==", taskId), orderBy("createdAt", "desc"), limit(50)) : null),
    [teamId, taskId],
  );
  const state = useCollection(q, logSchema);
  const logs = useMemo<Log[]>(() => state.data.filter((l) => l.targetType === "task"), [state.data]);
  return { ...state, data: logs };
}

