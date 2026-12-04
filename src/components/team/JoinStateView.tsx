import type { ReactNode } from "react";
import styles from "./JoinCard.module.css";

/** 초대 화면의 상태 카드 (만료 · 가득 참 · 이미 팀원 · 없는 코드 · 다시 못 들어옴) */
export function JoinStateView({
  icon,
  title,
  description,
  actions,
  tone = "neutral",
}: {
  icon: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  tone?: "neutral" | "warning" | "info";
}) {
  const toneClass = tone === "warning" ? styles.stateWarn : tone === "info" ? styles.stateInfo : "";
  return (
    <div className={styles.state}>
      <span className={[styles.stateIcon, toneClass].join(" ")} aria-hidden="true">
        {icon}
      </span>
      <h1>{title}</h1>
      {description ? <p className={styles.stateText}>{description}</p> : null}
      {actions ? <div className={styles.stateActions}>{actions}</div> : null}
    </div>
  );
}
