"use client";

// 카드 기록 (접힌 영역 "기록 N건"). 의견은 따로 보이므로 의견 기록은 빼고 보여 준다.
import { useMemo } from "react";
import { formatShortDateTime } from "@/domain/date";
import { describeTaskLog } from "@/domain/task";
import type { Task } from "@/domain/types";
import { useTaskLogs } from "@/hooks/useTasks";
import { displayName, useTeam } from "@/hooks/useTeam";
import styles from "./Tasks.module.css";

export function TaskHistory({ task }: { task: Task }) {
  const { teamId, memberById } = useTeam();
  const logs = useTaskLogs(teamId, task.id);
  const items = useMemo(() => logs.data.filter((l) => !l.type.startsWith("comment.")), [logs.data]);
  const nameOf = (uid: string | null | undefined) => displayName(memberById(uid));
  return (
    <details className={styles.history}>
      <summary className={styles.historySummary}>{logs.status === "loading" ? "기록 불러오는 중" : `기록 ${items.length}건`}</summary>
      {logs.status === "error" ? (
        <p className={styles.fieldError}>
          기록을 불러오지 못했어요.{" "}
          <button type="button" className={styles.linkButton} onClick={logs.retry}>
            다시 시도
          </button>
        </p>
      ) : items.length === 0 ? (
        <p className={styles.muted}>아직 기록이 없어요.</p>
      ) : (
        <ol className={styles.historyList}>
          {[...items].reverse().map((l) => (
            <li key={l.id}>
              <time className={styles.historyTime} dateTime={new Date(l.createdAt).toISOString()}>
                {formatShortDateTime(l.createdAt)}
              </time>
              <span>{describeTaskLog(l, nameOf)}</span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}
