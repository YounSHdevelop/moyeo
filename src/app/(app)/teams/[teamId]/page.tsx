// 대시보드 (S6) — 서버는 틀만, 내용은 실시간 구독(CSR)
import type { Metadata } from "next";
import { Dashboard } from "@/components/team/Dashboard";

export const metadata: Metadata = { title: "대시보드" };

export default function DashboardPage() {
  return <Dashboard />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
