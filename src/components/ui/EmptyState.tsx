import type { ReactNode } from "react";
import styles from "./EmptyState.module.css";

export interface EmptyStateProps {
  /** lucide 아이콘 (20px) */
  icon?: ReactNode;
  /** 한 줄 설명 — "없어요"로 끝내지 않고 다음 행동을 준다 */
  title: ReactNode;
  description?: ReactNode;
  /** 버튼 1개 */
  action?: ReactNode;
  compact?: boolean;
}

export function EmptyState({ icon, title, description, action, compact }: EmptyStateProps) {
  return (
    <div className={[styles.empty, compact ? styles.compact : ""].filter(Boolean).join(" ")}>
      {icon ? (
        <span className={styles.icon} aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <p className={styles.title}>{title}</p>
      {description ? <p className={styles.description}>{description}</p> : null}
      {action}
    </div>
  );
}
