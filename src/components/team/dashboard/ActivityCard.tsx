"use client";

// ⑥ 최근 활동 (3.2 B6): 기록 최신 30건 + "이전 활동 더 보기"(30건씩). 내가 마지막으로 본 뒤 생긴 항목에 점.
// 화면에는 처음 FIRST_ROWS줄만 보여 준다(4.4 화면 2 목업은 5줄 + 더 보기). 30줄을 다 펼치면 대시보드가 너무 길어진다.
// 불러오기 실패는 이 카드 안에서만 "다시 시도" (화면 전체가 죽지 않음).
import { Activity } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { ACTIVITY_PAGE, describeLog, isUnread, logHref } from "@/domain/activity";
import { formatDateTime, formatRelativeDateTime } from "@/domain/date";
import { useActivityLogs, useLastSeenBaseline } from "@/hooks/useActivity";
import { useNow } from "@/hooks/useNow";
import { useTeam } from "@/hooks/useTeam";
import styles from "../Dashboard.module.css";
import { CardError, CardLoading } from "./CardStates";

const ICON = { size: 20, strokeWidth: 1.75 } as const;
const FIRST_ROWS = 8;

export function ActivityCard() {
  const { teamId, me, memberById } = useTeam();
  const now = useNow();
  const state = useActivityLogs(teamId);
  const uid = me?.uid ?? null;
  const lastSeen = useLastSeenBaseline(teamId, uid, me?.lastSeenAt ?? null, state.status === "ready");
  const [announce, setAnnounce] = useState("");
  const [shown, setShown] = useState(FIRST_ROWS);
  const base = `/teams/${teamId}`;
  // 팀원 문서가 없는 사람(계정 삭제)은 "탈퇴한 사용자" (A9)
  const nameOf = (u: string | null | undefined) => memberById(u)?.nickname ?? "탈퇴한 사용자";
  const unreadCount = state.logs.filter((l) => isUnread(l, lastSeen, uid)).length;

  return (
    <Card className={[styles.card, styles.full].join(" ")} aria-labelledby="card-activity">
      <CardHeader
        id="card-activity"
        title="최근 활동"
        icon={<Activity {...ICON} />}
        action={unreadCount > 0 ? <span className={styles.unreadSummary}>새 활동 {unreadCount}건</span> : undefined}
      />
      <p className="sr-only" role="status" aria-live="polite">
        {announce}
      </p>
      {state.status === "loading" ? (
        <CardLoading rows={5} />
      ) : state.status === "error" ? (
        <CardError onRetry={state.retry} />
      ) : state.logs.length === 0 ? (
        <div className={styles.cardBody}>
          <EmptyState compact title="활동이 생기면 여기에 쌓여요" />
        </div>
      ) : (
        <>
          <ol className={styles.activityList}>
            {state.logs.slice(0, shown).map((log) => {
              const text = describeLog(log, nameOf);
              const href = logHref(log, base);
              const unread = isUnread(log, lastSeen, uid);
              const time = (
                <time dateTime={new Date(log.createdAt).toISOString()} title={formatDateTime(log.createdAt)} className={styles.activityTime}>
                  {formatRelativeDateTime(log.createdAt, now)}
                </time>
              );
              const body = (
                <>
                  <span className={styles.dotSlot}>
                    {unread ? <span className={styles.unreadDot} aria-hidden="true" /> : null}
                  </span>
                  {time}
                  <span className={styles.activityText}>
                    {text}
                    {unread ? <span className="sr-only"> (새 활동)</span> : null}
                  </span>
                </>
              );
              return (
                <li key={log.id}>
                  {href ? (
                    <Link href={href} className={[styles.activityRow, styles.activityLink].join(" ")}>
                      {body}
                    </Link>
                  ) : (
                    <div className={styles.activityRow}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
          {state.hasMore || shown < state.logs.length ? (
            <div className={styles.moreRow}>
              <Button
                variant="ghost"
                loading={state.loadingMore}
                onClick={() => {
                  setAnnounce("이전 활동을 더 불러왔어요.");
                  const next = shown + ACTIVITY_PAGE;
                  if (next > state.logs.length && state.hasMore) state.loadMore();
                  setShown(next);
                }}
              >
                이전 활동 더 보기
              </Button>
            </div>
          ) : null}
        </>
      )}
    </Card>
  );
}
