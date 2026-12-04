// 팀 만들기 (S5, CSR)
import type { Metadata } from "next";
import { CreateTeamForm } from "@/components/team/CreateTeamForm";

export const metadata: Metadata = { title: "팀 만들기" };

export default function NewTeamPage() {
  return <CreateTeamForm />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
