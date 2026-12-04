// 투표 목록 (CSR · 실시간). ?new=place|agenda|role 이면 오른쪽 패널이 만들기 양식
import type { Metadata } from "next";
import { VotesIndexPanel } from "@/components/votes/VotesPanels";

export const metadata: Metadata = { title: "투표" };

export default function Page() {
  return <VotesIndexPanel />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
