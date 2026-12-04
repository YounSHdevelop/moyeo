// 회의록 상세 (/teams/t1/meetings/m4) — 목록(layout)은 그대로 두고 오른쪽 상세만 바뀐다
import type { Metadata } from "next";
import { MeetingDetail } from "@/components/meetings/MeetingDetail";

export const metadata: Metadata = { title: "회의록" };

export default function Page() {
  return <MeetingDetail />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
