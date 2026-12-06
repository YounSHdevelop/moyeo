import { CircleCheck, ClockAlert, Hourglass, Lock, TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import styles from "./StatusBadge.module.css";

/**
 * 배지는 보이는 모양이 세 가지뿐이다: 중립(회색) · 강조(파랑) · 경고(연한 주황).
 * kind는 뜻을 적는 이름이고, 모양은 아래 TONE 표로 정한다.
 *  중립: neutral(D-n · 마감) · done(완료) · pending(수락 대기) · closed(마감 · 무효)
 *  강조: info(팀장 · 나)
 *  경고: soon(D-1) · overdue(마감 지남) · case(진행 중 경고)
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

const TONE: Record<BadgeKind, "neutral" | "accent" | "warning"> = {
  neutral: "neutral",
  done: "neutral",
  pending: "neutral",
  closed: "neutral",
  info: "accent",
  soon: "warning",
  overdue: "warning",
  case: "warning",
};

export function StatusBadge({ kind, children, showIcon = true, className }: StatusBadgeProps) {
  const style = styles[TONE[kind]];
  return (
    <span className={[styles.badge, style, className ?? ""].filter(Boolean).join(" ")}>
      {showIcon ? ICONS[kind] : null}
      {children}
    </span>
  );
}
