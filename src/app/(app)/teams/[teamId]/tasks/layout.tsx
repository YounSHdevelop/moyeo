// 역할분담 (4.2 Nested Layout): 이 layout이 보드를 그리고, children 자리에 상세 패널이 들어간다.
// 다른 카드를 눌러도 보드는 유지되고(스크롤 · 필터) 패널만 바뀌며, 주소(/tasks/k7)가 딥링크가 된다.
import type { ReactNode } from "react";
import { TasksBoard } from "@/components/tasks/TasksBoard";

// 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;

export default function TasksLayout({ children }: { children: ReactNode }) {
  return <TasksBoard>{children}</TasksBoard>;
}
