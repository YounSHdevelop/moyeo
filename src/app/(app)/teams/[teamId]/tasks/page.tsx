// 역할분담 — 카드를 고르지 않았을 때의 빈 패널 (보드는 layout.tsx)
import type { Metadata } from "next";
import { TaskPanelEmpty } from "@/components/tasks/TaskPanel";

export const metadata: Metadata = { title: "역할분담" };

export default function Page() {
  return <TaskPanelEmpty />;
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
