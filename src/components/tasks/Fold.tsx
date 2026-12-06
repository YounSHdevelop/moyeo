import type { ReactNode } from "react";
import styles from "./Tasks.module.css";

/** 상세 패널의 접는 구역 (설명 · 결과물 링크 · 기록 · 막혔을 때 · 보관). 접힌 제목에 개수 같은 요약을 붙인다 */
export function Fold({ title, meta, defaultOpen = false, children }: { title: string; meta?: ReactNode; defaultOpen?: boolean; children: ReactNode }) {
  return (
    <details className={styles.fold} open={defaultOpen || undefined}>
      <summary className={styles.foldSummary}>
        <span className={styles.foldTitle}>{title}</span>
        {meta !== undefined && meta !== null ? <span className={styles.foldMeta}>{meta}</span> : null}
      </summary>
      <div className={styles.foldBody}>{children}</div>
    </details>
  );
}
