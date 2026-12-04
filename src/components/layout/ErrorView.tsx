"use client";

import { CircleAlert, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { StatusScreen } from "./StatusScreen";

/** 그리는 중 예외 (error.tsx 공통, 9.6): 무슨 일인지 + [다시 시도] [내 팀 목록으로] */
export function ErrorView({ error, retry, fullHeight }: { error: unknown; retry: () => void; fullHeight?: boolean }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <StatusScreen
      fullHeight={fullHeight}
      tone="warning"
      icon={<CircleAlert size={22} strokeWidth={1.75} />}
      title="문제가 생겼어요"
      description="잠시 뒤 다시 시도해 주세요. 쓰던 내용은 지우지 않았어요."
      actions={
        <>
          <Button onClick={() => retry()} icon={<RotateCw size={18} strokeWidth={1.75} aria-hidden="true" />}>
            다시 시도
          </Button>
          <ButtonLink href="/teams" variant="secondary">
            내 팀 목록으로
          </ButtonLink>
        </>
      }
    />
  );
}
