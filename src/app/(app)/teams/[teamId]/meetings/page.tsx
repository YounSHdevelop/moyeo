// 회의록 — 회의를 고르지 않았을 때 (목록은 layout.tsx)
import type { Metadata } from "next";
import { MeetingDetailEmpty } from "@/components/meetings/MeetingDetail";

export const metadata: Metadata = { title: "회의록" };

export default function Page() {
  return <MeetingDetailEmpty />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
