import type { ReactNode } from "react";
import styles from "./CenterCard.module.css";

/** 가운데 정렬 카드 (폭 440px) + 카드 아래 작은 글씨 안내 — 로그인 · 초대 화면 */
export function CenterCard({ children, below }: { children: ReactNode; below?: ReactNode }) {
  return (
    <div className={styles.wrap}>
      <div className={styles.card}>{children}</div>
      {below ? <p className={styles.below}>{below}</p> : null}
    </div>
  );
}
