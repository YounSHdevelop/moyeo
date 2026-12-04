// 회의록 (4.2 Nested Layout): 이 layout이 회의 목록을 그리고, children 자리에 회의 상세가 들어간다.
import type { ReactNode } from "react";
import { MeetingsShell } from "@/components/meetings/MeetingsShell";

// 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;

export default function MeetingsLayout({ children }: { children: ReactNode }) {
  return <MeetingsShell>{children}</MeetingsShell>;
}
