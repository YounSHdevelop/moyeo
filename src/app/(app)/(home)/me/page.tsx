// 내 계정 (S15, CSR)
import type { Metadata } from "next";
import { AccountView } from "@/components/team/AccountView";

export const metadata: Metadata = { title: "내 계정" };

export default function MePage() {
  return <AccountView />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
