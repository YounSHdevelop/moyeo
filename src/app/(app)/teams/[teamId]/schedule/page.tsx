// 일정 · 장소 (S8, 4.4 화면 4): 시간 격자 + 추천 시간 + 장소 투표 (CSR · 실시간)
import type { Metadata } from "next";
import { ScheduleScreen } from "@/components/schedule/ScheduleScreen";

export const metadata: Metadata = { title: "일정 · 장소" };

export default function Page() {
  return <ScheduleScreen />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
