import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

export interface PageHeaderProps {
  /** 제목 위 작은 글씨. 팀 화면은 모두 팀 이름을 쓴다 */
  eyebrow?: ReactNode;
  /** 화면 제목 — 화면당 h1 하나 */
  title: ReactNode;
  description?: ReactNode;
  /** 오른쪽 버튼들 (primary는 하나). 설명이 있어도 항상 제목 줄에 붙는다 */
  actions?: ReactNode;
}

export function PageHeader({ eyebrow, title, description, actions }: PageHeaderProps) {
  return (
    <div className={styles.header}>
      {eyebrow ? <p className={styles.eyebrow}>{eyebrow}</p> : null}
      <div className={styles.row}>
        <h1>{title}</h1>
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
      {description ? <p className={styles.description}>{description}</p> : null}
    </div>
  );
}

/** 팀 화면 본문 여백 (최대 폭 1120px + 좌우 32px) */
export function PageBody({ children }: { children: ReactNode }) {
  return <div className={styles.page}>{children}</div>;
}
