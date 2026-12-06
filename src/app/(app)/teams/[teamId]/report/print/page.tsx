// 인쇄용 리포트 (3.2 F3) — A4 세로, 인쇄 전용 CSS(globals.css의 [data-print-root] 규칙)
import type { Metadata } from "next";
import { PrintView } from "@/components/report/PrintView";

export const metadata: Metadata = { title: "기여도 리포트 인쇄" };

export default function Page() {
  return <PrintView />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
