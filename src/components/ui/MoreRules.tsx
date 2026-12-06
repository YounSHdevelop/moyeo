import type { ReactNode } from "react";
import styles from "./MoreRules.module.css";

/** 확인 창 · 도움말의 나머지 규칙을 접어 두는 칸. 핵심 한 문장은 밖에 두고 여기에는 덧붙는 규칙만 넣는다 */
export function MoreRules({ children, summary = "자세한 규칙" }: { children: ReactNode; summary?: string }) {
  return (
    <details className={styles.details}>
      <summary>{summary}</summary>
      <div className={styles.body}>{children}</div>
    </details>
  );
}
