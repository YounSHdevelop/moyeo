"use client";

// 칸반 열 (Presentational). 열 전체가 놓는 자리(droppable). 완료 열은 3개만 보이고 "외 N개 더 보기".
import { useDroppable } from "@dnd-kit/core";
import { Plus } from "lucide-react";
import type { ReactNode } from "react";
import { STATUS_LABEL } from "@/domain/task";
import type { TaskStatus } from "@/domain/types";
import styles from "./Tasks.module.css";

export interface KanbanColumnProps {
  status: TaskStatus;
  /** 보이는(필터 적용) 카드 수 */
  count: number;
  /** 드래그 중 이 열 위에 있음 */
  highlighted: boolean;
  /** 카드 목록 (li들) */
  children: ReactNode;
  /** 숨긴 카드 수 (완료 열 "외 3개 더 보기") */
  hiddenCount: number;
  expanded: boolean;
  onToggleExpand: () => void;
  /** 필터 때문에 비었는가 (빈 열 문구가 다름) */
  filtered: boolean;
  onAdd: () => void;
}

export function KanbanColumn({ status, count, highlighted, children, hiddenCount, expanded, onToggleExpand, filtered, onAdd }: KanbanColumnProps) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${status}`, data: { type: "column", status } });
  const headingId = `col-${status}`;
  return (
    <section ref={setNodeRef} className={[styles.column, highlighted || isOver ? styles.columnOver : ""].join(" ")} aria-labelledby={headingId}>
      <h2 className={styles.columnHead} id={headingId}>
        <span className={[styles.columnDot, styles[`dot_${status}`]].join(" ")} aria-hidden="true" />
        {STATUS_LABEL[status]}
        <span className={styles.columnCount} aria-label={`${count}개`}>
          · {count}
        </span>
      </h2>
      {count === 0 ? (
        <div className={styles.columnEmpty}>
          {filtered ? (
            <p>이 열에는 조건에 맞는 할 일이 없어요.</p>
          ) : (
            <>
              <p>아직 없어요. 카드를 여기로 옮기거나</p>
              <button type="button" className={styles.linkButton} onClick={onAdd}>
                <Plus size={14} strokeWidth={1.75} aria-hidden="true" />할 일 추가
              </button>
            </>
          )}
        </div>
      ) : (
        <ul className={styles.cardList}>{children}</ul>
      )}
      {hiddenCount > 0 || expanded ? (
        <button type="button" className={styles.moreButton} onClick={onToggleExpand} aria-expanded={expanded}>
          {expanded ? "접기" : `외 ${hiddenCount}개 더 보기`}
        </button>
      ) : null}
    </section>
  );
}
