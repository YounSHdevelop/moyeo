import type { ComponentPropsWithoutRef, ReactNode } from "react";
import styles from "./Card.module.css";

export interface CardProps extends ComponentPropsWithoutRef<"section"> {
  /** emphasis = 주황 테두리 (경고 진행 중 등) */
  variant?: "default" | "emphasis";
  /** section 대신 다른 태그가 필요할 때 */
  as?: "section" | "div" | "article" | "li";
}

export function Card({ variant = "default", as: Tag = "section", className, children, ...rest }: CardProps) {
  const cls = [styles.card, variant === "emphasis" ? styles.emphasis : "", className ?? ""].filter(Boolean).join(" ");
  return (
    <Tag {...rest} className={cls}>
      {children}
    </Tag>
  );
}

export interface CardHeaderProps {
  title: ReactNode;
  /** 제목 앞 아이콘 (aria-hidden 처리됨) */
  icon?: ReactNode;
  /** 오른쪽 끝 동작 (버튼/링크) */
  action?: ReactNode;
  /** 제목 태그 (기본 h2) */
  level?: "h2" | "h3";
  id?: string;
}

export function CardHeader({ title, icon, action, level = "h2", id }: CardHeaderProps) {
  const H = level;
  return (
    <div className={styles.header}>
      <H className={styles.title} id={id}>
        {icon ? <span aria-hidden="true">{icon}</span> : null}
        {title}
      </H>
      {action}
    </div>
  );
}
