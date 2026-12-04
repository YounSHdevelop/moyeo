import { CircleCheck, ClockAlert, Hourglass, Lock, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./StatusBadge.module.css";

/**
 * neutral: D-n · 마감 · 무효(회색) / soon: D-1(주황 테두리) / overdue: 기한 지남(주황 채움)
 * done: 완료(초록) / pending: 수락 대기(점선) / case: 진행 중 사건(주황) / closed: 마감 · 무효(회색 + 자물쇠)
 * info: 파랑 안내(팀장 · 나 표시 등)
 */
export type BadgeKind = "neutral" | "soon" | "overdue" | "done" | "pending" | "case" | "closed" | "info";

const ICONS: Partial<Record<BadgeKind, ReactNode>> = {
  overdue: <ClockAlert strokeWidth={1.75} aria-hidden="true" />,
  done: <CircleCheck strokeWidth={1.75} aria-hidden="true" />,
  pending: <Hourglass strokeWidth={1.75} aria-hidden="true" />,
  case: <TriangleAlert strokeWidth={1.75} aria-hidden="true" />,
  closed: <Lock strokeWidth={1.75} aria-hidden="true" />,
};

export interface StatusBadgeProps {
  kind: BadgeKind;
  children: ReactNode;
  /** 기본 아이콘을 숨기고 싶을 때 false */
  showIcon?: boolean;
  className?: string;
}

export function StatusBadge({ kind, children, showIcon = true, className }: StatusBadgeProps) {
  const style = kind === "closed" ? styles.neutral : styles[kind];
  return (
    <span className={[styles.badge, style, className ?? ""].filter(Boolean).join(" ")}>
      {showIcon ? ICONS[kind] : null}
      {children}
    </span>
  );
}
