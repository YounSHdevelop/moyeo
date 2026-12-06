"use client";

// 역할분담 카드 (5.6 KanbanCard, Presentational · memo). 변형: 기본 / 선택됨 / 마감 임박 / 마감 지남 / 수락 대기 / 드래그 중.
// 배지는 마감 지남 · 수락 대기 · 경고 근거만. D-n · 완료 날짜 · 이의는 회색 글자.
// 드래그는 카드 어디서나(포인터). 드래그 대안은 카드 메뉴 "⋯"(진행 중으로 / 완료로 / 담당 바꾸기 / 보관) — 키보드로 전부 가능.
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { Archive, ArrowRight, Ellipsis, Flag, Link2, MessageSquare, ShieldAlert, UserRoundPen } from "lucide-react";
import Link from "next/link";
import { memo, useCallback, type Ref } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Menu, type MenuItem } from "@/components/ui/Menu";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatMonthDay } from "@/domain/date";
import { STATUS_MOVE_LABEL, TASK_STATUSES, completeBlockReason, dueBadge } from "@/domain/task";
import type { Member, Ms, Task, TaskStatus } from "@/domain/types";
import styles from "./Tasks.module.css";

export interface KanbanCardProps {
  task: Task;
  assignee: Member | undefined;
  selected: boolean;
  /** 저장 대기 (저장 중 점) */
  saving: boolean;
  now: Ms;
  href: string;
  /** 보관할 수 없는 이유 (null이면 가능) */
  archiveBlock: string | null;
  onMove: (task: Task, to: TaskStatus) => void;
  onChangeAssignee: (task: Task) => void;
  onArchive: (task: Task) => void;
}

const ICON = { size: 16, strokeWidth: 1.75 } as const;

function KanbanCardView({ task, assignee, selected, saving, now, href, archiveBlock, onMove, onChangeAssignee, onArchive }: KanbanCardProps) {
  const drag = useDraggable({ id: task.id, data: { type: "card" } });
  const drop = useDroppable({ id: `card:${task.id}`, data: { type: "card", taskId: task.id } });
  const setRef = useCallback(
    (node: HTMLElement | null) => {
      drag.setNodeRef(node);
      drop.setNodeRef(node);
    },
    // setNodeRef는 dnd-kit이 안정된 함수로 준다
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [drag.setNodeRef, drop.setNodeRef],
  );

  const badge = dueBadge(task, now);
  const completeBlock = completeBlockReason(task);
  const titleId = `task-title-${task.id}`;

  const items: MenuItem[] = [
    ...TASK_STATUSES.filter((s) => s !== task.status).map<MenuItem>((s) => ({
      key: s,
      label: STATUS_MOVE_LABEL[s],
      icon: <ArrowRight {...ICON} />,
      disabled: s === "done" && completeBlock !== null,
      hint: s === "done" && completeBlock ? "결과물 링크를 먼저 올려 주세요" : undefined,
      onSelect: () => onMove(task, s),
    })),
    {
      key: "assignee",
      label: "담당 바꾸기",
      icon: <UserRoundPen {...ICON} />,
      disabled: task.caseLock !== null,
      hint: task.caseLock ? "경고 근거인 할 일이라 바꿀 수 없어요" : undefined,
      onSelect: () => onChangeAssignee(task),
    },
    {
      key: "archive",
      label: "보관",
      icon: <Archive {...ICON} />,
      disabled: archiveBlock !== null,
      hint: archiveBlock ? (task.caseLock ? "경고가 끝날 때까지 보관할 수 없어요" : "만든 사람이나 담당자만 보관할 수 있어요") : undefined,
      onSelect: () => onArchive(task),
    },
  ];

  const cls = [
    styles.card,
    selected ? styles.cardSelected : "",
    drag.isDragging ? styles.cardDragging : "",
    drop.isOver && !drag.isDragging ? styles.cardDropBefore : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <article ref={setRef as Ref<HTMLElement>} className={cls} data-task-id={task.id} aria-labelledby={titleId} {...drag.listeners}>
      <div className={styles.cardTop}>
        <Link
          href={href}
          id={titleId}
          className={styles.cardTitle}
          aria-current={selected ? "page" : undefined}
          scroll={false}
          draggable={false}
        >
          {task.title}
        </Link>
        <Menu label={`“${task.title}” 메뉴`} icon={<Ellipsis size={18} strokeWidth={1.75} aria-hidden="true" />} items={items} buttonClassName={styles.cardMenu} />
      </div>
      <div className={styles.cardAssignee}>
        {assignee ? (
          <>
            <Avatar name={assignee.nickname} colorIndex={assignee.colorIndex} size={24} inactive={assignee.status !== "active"} />
            <span>{assignee.nickname}</span>
          </>
        ) : (
          <span className={styles.muted}>담당 없음</span>
        )}
      </div>
      <div className={styles.cardBadges}>
        {task.acceptance === "pending" ? <StatusBadge kind="pending">수락 대기</StatusBadge> : null}
        {badge && badge.tone === "overdue" ? <StatusBadge kind="overdue">{badge.label}</StatusBadge> : null}
        {task.caseLock ? (
          <StatusBadge kind="case" showIcon={false}>
            <ShieldAlert size={14} strokeWidth={1.75} aria-hidden="true" />
            경고 근거
          </StatusBadge>
        ) : null}
        {badge && badge.tone !== "overdue" ? <span className={styles.cardMeta}>{badge.label}</span> : null}
        {task.status === "done" && task.completedAt ? <span className={styles.cardMeta}>{`${formatMonthDay(task.completedAt)} 완료`}</span> : null}
        {task.dispute ? (
          <span className={styles.cardMeta}>
            <Flag size={14} strokeWidth={1.75} aria-hidden="true" />
            이의 있음
          </span>
        ) : null}
        <span className={styles.cardCounts}>
          {task.links.length > 0 ? (
            <span className={styles.count} title={`결과물 링크 ${task.links.length}개`}>
              <Link2 size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">결과물 링크</span>
              {task.links.length}
            </span>
          ) : null}
          {task.commentCount > 0 ? (
            <span className={styles.count} title={`의견 ${task.commentCount}개`}>
              <MessageSquare size={14} strokeWidth={1.75} aria-hidden="true" />
              <span className="sr-only">의견</span>
              {task.commentCount}
            </span>
          ) : null}
        </span>
      </div>
      {saving ? (
        <span className={styles.saving} role="status">
          <span className={styles.savingDot} aria-hidden="true" />
          저장 중
        </span>
      ) : null}
    </article>
  );
}

export const KanbanCard = memo(KanbanCardView);

/** 드래그 중 포인터를 따라다니는 카드 모양 (DragOverlay) */
export function KanbanCardGhost({ task, assignee }: { task: Task; assignee: Member | undefined }) {
  return (
    <div className={[styles.card, styles.cardOverlay].join(" ")}>
      <div className={styles.cardTop}>
        <span className={styles.cardTitle}>{task.title}</span>
      </div>
      <div className={styles.cardAssignee}>
        {assignee ? (
          <>
            <Avatar name={assignee.nickname} colorIndex={assignee.colorIndex} size={24} />
            <span>{assignee.nickname}</span>
          </>
        ) : (
          <span className={styles.muted}>담당 없음</span>
        )}
      </div>
    </div>
  );
}
