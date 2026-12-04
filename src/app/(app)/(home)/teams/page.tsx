// 내 팀 목록 · 온보딩 (S4, CSR)
import type { Metadata } from "next";
import { TeamList } from "@/components/team/TeamList";

export const metadata: Metadata = { title: "내 팀" };

export default function TeamsPage() {
  return <TeamList />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
