import type { ReactNode } from "react";
import styles from "./EmptyPanel.module.css";

/** 오른쪽 상세 패널이 비었을 때 (역할분담 · 투표 · 회의록 공통). 아이콘 없이 한 줄 */
export function EmptyPanel({ children }: { children: ReactNode }) {
  return (
    <div className={styles.panel}>
      <p>{children}</p>
    </div>
  );
}
