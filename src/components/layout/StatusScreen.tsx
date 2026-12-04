import type { ReactNode } from "react";
import styles from "./StatusScreen.module.css";

export interface StatusScreenProps {
  icon?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  /** 다음 행동 버튼들 */
  actions?: ReactNode;
  tone?: "neutral" | "warning";
  /** 화면 전체 높이 (사이드바 없는 화면) */
  fullHeight?: boolean;
  /** 제목 태그 — 화면에 h1이 이미 있으면 h2 */
  headingLevel?: "h1" | "h2";
}

/** 없는 주소 · 오류 · 권한 없음 같은 한 장짜리 안내 화면 — "무슨 일인지" 한 줄 + "할 수 있는 일" 버튼 */
export function StatusScreen({ icon, title, description, actions, tone = "neutral", fullHeight, headingLevel = "h1" }: StatusScreenProps) {
  const H = headingLevel;
  return (
    <div className={[styles.screen, fullHeight ? styles.full : ""].join(" ")}>
      <div className={[styles.card, tone === "warning" ? styles.warning : ""].join(" ")}>
        {icon ? (
          <span className={styles.icon} aria-hidden="true">
            {icon}
          </span>
        ) : null}
        <H className={styles.title}>{title}</H>
        {description ? <p className={styles.description}>{description}</p> : null}
        {actions ? <div className={styles.actions}>{actions}</div> : null}
      </div>
    </div>
  );
}
