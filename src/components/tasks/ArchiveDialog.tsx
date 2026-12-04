"use client";

// 보관함 (C9): 실제로 지우지 않고 보관한 카드. 만든 사람 · 담당자는 복구할 수 있다.
import { Archive, ArchiveRestore } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { formatShortDate } from "@/domain/date";
import { STATUS_LABEL } from "@/domain/task";
import { displayName, useTeam } from "@/hooks/useTeam";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";

export function ArchiveDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { memberById } = useTeam();
  const { tasks, actions, taskHref, announce } = useTasksBoard();
  const list = tasks.archived;
  return (
    <Dialog open={open} onClose={onClose} title={`보관함 · ${list.length}`} description="보관한 할 일은 기록과 함께 남아 있어요. 만든 사람이나 담당자가 다시 꺼낼 수 있어요.">
      {list.length === 0 ? (
        <EmptyState compact icon={<Archive size={20} strokeWidth={1.75} />} title="보관한 할 일이 없어요" description="다 끝났거나 필요 없어진 카드는 카드 메뉴에서 보관할 수 있어요." />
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
                    void actions.restore(t).then((ok) => ok && announce(`"${t.title}"을(를) 보드로 꺼냈어요.`));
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
