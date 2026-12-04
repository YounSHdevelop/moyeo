// 대시보드 (S6) — 서버는 틀만, 내용은 실시간 구독(CSR)
import type { Metadata } from "next";
import { Dashboard } from "@/components/team/Dashboard";

export const metadata: Metadata = { title: "대시보드" };

export default function DashboardPage() {
  return <Dashboard />;
}
