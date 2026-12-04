import type { ReactNode } from "react";
import styles from "./Banner.module.css";

export interface BannerProps {
  /** offline: 회색 / online: 다시 연결됨(초록) / warning: 경고 진행 · 삭제 유예(주황) */
  tone: "offline" | "online" | "warning";
  icon?: ReactNode;
  children: ReactNode;
  /** 버튼 1개까지 */
  action?: ReactNode;
  /** 바뀐 내용을 알려야 하면 polite */
  live?: boolean;
}

/** 화면 위 한 줄 띠 */
export function Banner({ tone, icon, children, action, live }: BannerProps) {
  return (
    <div className={[styles.banner, styles[tone]].join(" ")} role={live ? "status" : undefined} aria-live={live ? "polite" : undefined}>
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span className={styles.text}>{children}</span>
      {action}
    </div>
  );
}
