"use client";

// 보관함 (C9): 실제로 지우지 않고 보관한 할 일. 만든 사람 · 담당자는 복구할 수 있다.
import { ArchiveRestore } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatShortDate } from "@/domain/date";
import { quoted } from "@/domain/josa";
import { STATUS_LABEL } from "@/domain/task";
import { displayName, useTeam } from "@/hooks/useTeam";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";

export function ArchiveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { memberById } = useTeam();
  const { tasks, actions, taskHref, announce } = useTasksBoard();
  const list = tasks.archived;
  return (
    <Dialog open={open} onClose={onClose} title="보관함" description={list.length > 0 ? "만든 사람이나 담당자가 다시 꺼낼 수 있어요." : undefined}>
      {list.length === 0 ? (
        <EmptyState compact title="보관한 할 일이 없어요" />
      ) : (
        <ul className={styles.archiveList}>
          {list.map((t) => {
            const allowed = actions.uid !== null && (t.createdBy === actions.uid || t.assigneeUid === actions.uid);
            return (
              <li key={t.id} className={styles.archiveItem}>
                <div className={styles.archiveText}>
                  <Link href={taskHref(t.id)} onClick={onClose} className={styles.archiveTitle}>
                    {t.title}
                  </Link>
                  <span className={styles.muted}>
                    {STATUS_LABEL[t.status]} · {t.assigneeUid ? displayName(memberById(t.assigneeUid)) : "담당 없음"} · {formatShortDate(t.updatedAt)} 보관
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<ArchiveRestore size={16} strokeWidth={1.75} aria-hidden="true" />}
                  disabled={!allowed}
                  title={allowed ? undefined : "만든 사람이나 담당자만 꺼낼 수 있어요"}
                  onClick={() => {
                    void actions.restore(t).then((ok) => ok && announce(`${quoted(t.title, "을/를")} 역할분담으로 꺼냈어요.`));
                  }}
                >
                  꺼내기
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Dialog>
  );
}
