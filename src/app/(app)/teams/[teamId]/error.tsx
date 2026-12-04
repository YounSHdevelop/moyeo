"use client";

import { ErrorView } from "@/components/layout/ErrorView";

/** 팀 화면의 오류가 사이드바까지 무너뜨리지 않게 본문만 (9.6) */
export default function TeamError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorView error={error} retry={retry} />;
}
