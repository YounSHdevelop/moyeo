// 내 경고 기록 (내보내기 · 탈퇴 뒤, API #27로 조회), CSR
import type { Metadata } from "next";
import { Suspense } from "react";
import { MyCaseRoute } from "@/components/case/MyCaseRoute";

export const metadata: Metadata = { title: "내 경고 기록" };

export default function MyCasePage() {
  return (
    <Suspense>
      <MyCaseRoute />
    </Suspense>
  );
}

// 로그인 확인 · 브라우저에서 API로 조회하는 화면 → 즉시 이동 검사 제외
export const instant = false;
