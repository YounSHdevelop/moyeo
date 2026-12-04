"use client";

// 대시보드 카드 안의 공통 상태 (4.4 화면 2: 로딩은 카드 모양 그대로 회색 뼈대, 오류는 카드 단위로 "불러오지 못했어요 [다시 시도]")
import { CircleAlert, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import styles from "../Dashboard.module.css";

/** 카드 본문 자리의 뼈대 (실제 줄 수와 비슷하게) */
export function CardLoading({ rows = 3 }: { rows?: number }) {
  return (
    <div className={styles.cardLoading} aria-busy="true">
      <Skeleton count={rows} />
    </div>
  );
}

/** 이 카드만 실패 — 화면 전체는 그대로 */
export function CardError({ onRetry, message = "불러오지 못했어요" }: { onRetry: () => void; message?: string }) {
  return (
    <div className={styles.cardError} role="alert">
      <p className={styles.cardErrorText}>
        <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
        {message}
      </p>
      <Button variant="secondary" icon={<RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={onRetry}>
        다시 시도
      </Button>
    </div>
  );
}
