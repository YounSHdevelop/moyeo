// 역할분담 상세 패널 (/teams/t1/tasks/k7) — 보드(layout)는 그대로 두고 오른쪽 패널만 바뀐다
import type { Metadata } from "next";
import { TaskPanel } from "@/components/tasks/TaskPanel";

export const metadata: Metadata = { title: "역할분담" };

export default function Page() {
  return <TaskPanel />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
