// 팀 설정 (S14, CSR)
import type { Metadata } from "next";
import { TeamSettings } from "@/components/team/TeamSettings";

export const metadata: Metadata = { title: "팀 설정" };

export default function SettingsPage() {
  return <TeamSettings />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
