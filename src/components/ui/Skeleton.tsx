import type { CSSProperties } from "react";
import styles from "./Skeleton.module.css";

export interface SkeletonProps {
  /** line: 글 한 줄 / card: 카드 모양 / table: 표 줄 여러 개 */
  variant?: "line" | "card" | "table";
  /** card 높이 (실제 내용과 같은 높이로 — 화면 밀림 방지) */
  height?: number;
  /** line 폭 (예: "60%") */
  width?: string;
  /** line 여러 줄 / table 줄 수 */
  count?: number;
  className?: string;
}

/** 뼈대 화면. 화면 읽기 프로그램에는 "불러오는 중" 한 번만 알린다 */
export function Skeleton({ variant = "line", height, width, count = 1, className }: SkeletonProps) {
  if (variant === "card") {
    const style: CSSProperties = { height: height ?? 160 };
    return (
      <span
        role="status"
        aria-label="불러오는 중"
        className={[styles.skeleton, styles.card, styles.delayed, className ?? ""].join(" ")}
        style={style}
      />
    );
  }
  const rows = Array.from({ length: count }, (_, i) => i);
  const isTable = variant === "table";
  return (
    <span role="status" aria-label="불러오는 중" className={[isTable ? styles.table : styles.stack, styles.delayed, className ?? ""].join(" ")}>
      {rows.map((i) => (
        <span
          key={i}
          className={[styles.skeleton, isTable ? styles.row : styles.line].join(" ")}
          style={{ width: !isTable ? (i === rows.length - 1 && count > 1 ? "60%" : width ?? "100%") : undefined }}
        />
      ))}
    </span>
  );
}
