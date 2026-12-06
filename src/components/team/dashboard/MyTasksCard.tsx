"use client";

// ③ 내 할 일 (3.2 B3): 수락 대기 맨 위(수락 / 거절 버튼), 그다음 마감 가까운 순, 완료는 뒤.
import { Check, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge, type BadgeKind } from "@/components/ui/StatusBadge";
import { quoted } from "@/domain/josa";
import { formatMonthDay } from "@/domain/date";
import { DECLINE_REASONS, dueBadge, myTasks, type DueTone } from "@/domain/task";
import type { Task } from "@/domain/types";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import type { TasksState } from "@/hooks/useTasks";
import { useTaskActions } from "@/hooks/useTaskActions";
import { displayName, useTeam } from "@/hooks/useTeam";
import styles from "../Dashboard.module.css";
import { CardError, CardLoading } from "./CardStates";

/** 카드에 보여 줄 최대 줄 수 (나머지는 "전체 보기") */
const MAX_ROWS = 5;

const TONE_BADGE: Record<DueTone, BadgeKind> = { neutral: "neutral", soon: "soon", overdue: "overdue", done: "done" };

/** hideEmptyAction: 시작하기 카드가 보이면 빈 상태 버튼은 숨기고 문장만 */
export function MyTasksCard({ tasks, hideEmptyAction = false }: { tasks: TasksState; hideEmptyAction?: boolean }) {
  const { teamId, team, me, memberById } = useTeam();
  const base = `/teams/${teamId}`;
  const now = useNow();
  const actions = useTaskActions(teamId);
  const online = useOnline();
  const [busy, setBusy] = useState<string | null>(null);
  const [declineTask, setDeclineTask] = useState<Task | null>(null);
  const [message, setMessage] = useState("");

  const uid = me?.uid ?? null;
  const mine = uid ? myTasks(tasks.all, uid) : [];
  const shown = mine.slice(0, MAX_ROWS);
  const canWrite = team.status === "active" && online;

  const accept = async (t: Task) => {
    setBusy(t.id);
    const ok = await actions.accept(t);
    setBusy(null);
    if (ok) setMessage(`${quoted(t.title, "을/를")} 수락했어요.`);
  };

  return (
    <Card className={styles.card} aria-labelledby="card-mytasks">
      <CardHeader
        id="card-mytasks"
        title="내 할 일"
        action={
          mine.length > 0 ? (
            <ButtonLink href={`${base}/tasks?assignee=me`} variant="ghost" className={styles.headerLink}>
              전체 보기
            </ButtonLink>
          ) : undefined
        }
      />
      <p className="sr-only" role="status" aria-live="polite">
        {message}
      </p>
      {tasks.status === "loading" ? (
        <CardLoading rows={4} />
      ) : tasks.status === "error" ? (
        <CardError onRetry={tasks.retry} />
      ) : shown.length === 0 ? (
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="아직 맡은 일이 없어요"
            description={hideEmptyAction ? "위 시작하기에서 할 일을 만들어 나눠 보세요." : undefined}
            action={
              hideEmptyAction ? undefined : (
                <ButtonLink href={`${base}/tasks`} variant="secondary">
                  역할분담 열기
                </ButtonLink>
              )
            }
          />
        </div>
      ) : (
        <ul className={styles.rowList}>
          {shown.map((t) => {
            const href = `${base}/tasks/${encodeURIComponent(t.id)}`;
            if (t.acceptance === "pending") {
              return (
                <li key={t.id} className={styles.pendingRow}>
                  <div className={styles.pendingTop}>
                    <Link href={href} className={styles.rowTitleLink}>
                      {t.title}
                    </Link>
                    <StatusBadge kind="pending">수락 대기</StatusBadge>
                  </div>
                  <p className={styles.rowMeta}>
                    {t.assignedBy ? `${displayName(memberById(t.assignedBy))}님이 배정` : "배정됨"}
                    {t.assignedAt ? ` · ${formatMonthDay(t.assignedAt)}` : ""}
                    {(() => {
                      const b = dueBadge(t, now);
                      return b ? ` · ${b.tone === "overdue" ? b.label : `마감 ${b.label}`}` : "";
                    })()}
                  </p>
                  <div className={styles.rowActions}>
                    <Button
                      variant="secondary"
                      icon={<Check size={16} strokeWidth={1.75} aria-hidden="true" />}
                      loading={busy === t.id}
                      disabled={!canWrite}
                      onClick={() => void accept(t)}
                      aria-label={`${t.title} 수락`}
                    >
                      수락
                    </Button>
                    <Button variant="ghost" disabled={!canWrite || busy === t.id} onClick={() => setDeclineTask(t)} aria-label={`${t.title} 거절`}>
                      거절
                    </Button>
                  </div>
                </li>
              );
            }
            const badge = t.status === "done" ? { tone: "done" as const, label: "완료" } : dueBadge(t, now);
            return (
              <li key={t.id}>
                <Link href={href} className={styles.taskRow}>
                  <span className={styles.taskTitle}>{t.title}</span>
                  {badge?.tone === "overdue" ? (
                    <StatusBadge kind={TONE_BADGE[badge.tone]}>{badge.label}</StatusBadge>
                  ) : (
                    <span className={styles.rowMetaInline}>{badge ? badge.label : "마감 없음"}</span>
                  )}
                  <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" className={styles.rowChevron} />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {mine.length > MAX_ROWS ? <p className={styles.moreHint}>외 {mine.length - MAX_ROWS}개는 전체 보기에서 볼 수 있어요</p> : null}
      <DeclineDialog
        task={declineTask}
        onClose={() => setDeclineTask(null)}
        onDecline={async (t, reason) => {
          const ok = await actions.decline(t, reason);
          if (ok) {
            setDeclineTask(null);
            setMessage("배정을 거절했어요. 담당 없음으로 바뀌었어요.");
          }
          return ok;
        }}
      />
    </Card>
  );

}

function DeclineDialog({
  task,
  onClose,
  onDecline,
}: {
  task: Task | null;
  onClose: () => void;
  onDecline: (t: Task, reason: string) => Promise<boolean>;
}) {
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0]);
  const [pending, setPending] = useState(false);
  return (
    <Dialog
      open={task !== null}
      onClose={onClose}
      title="배정을 거절할까요?"
      description={task ? `“${task.title}” 배정을 거절하면 담당 없음으로 바뀌어요.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button
            loading={pending}
            onClick={async () => {
              if (!task) return;
              setPending(true);
              await onDecline(task, reason);
              setPending(false);
            }}
          >
            거절하기
          </Button>
        </>
      }
    >
      <fieldset className={styles.declineBox}>
        <legend className={styles.declineLegend}>거절하는 이유</legend>
        {DECLINE_REASONS.map((r) => (
          <label key={r} className={styles.radioRow}>
            <input type="radio" name="dash-decline" value={r} checked={reason === r} onChange={() => setReason(r)} />
            {r}
          </label>
        ))}
      </fieldset>
    </Dialog>
  );
}
