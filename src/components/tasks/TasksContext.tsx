"use client";

// 보드(tasks/layout)와 상세 패널(tasks/[taskId]/page)이 함께 쓰는 값.
// 보드가 할 일 구독을 한 번만 하고, 패널은 같은 구독 결과에서 카드 하나를 꺼내 쓴다.
import { createContext, useContext } from "react";
import type { TaskActions } from "@/hooks/useTaskActions";
import type { TasksState } from "@/hooks/useTasks";

export interface TasksContextValue {
  teamId: string;
  tasks: TasksState;
  actions: TaskActions;
  /** 지금 보드 필터를 유지한 주소 쿼리 ("?q=대본") */
  search: string;
  /** 카드 상세 주소 */
  taskHref: (taskId: string) => string;
  /** 패널 닫기: 보드 주소로 돌아가고 포커스를 원래 카드로 */
  closePanel: () => void;
  /** 화면 읽기 프로그램에 알림 (aria-live) */
  announce: (message: string) => void;
  /** 열 맨 앞 자리로 옮기기 (메뉴 · 상태 버튼 공통) */
  moveToTop: (taskId: string, to: "todo" | "doing" | "done") => void;
  openCreate: (title?: string) => void;
}

export const TasksContext = createContext<TasksContextValue | null>(null);

export function useTasksBoard(): TasksContextValue {
  const ctx = useContext(TasksContext);
  if (!ctx) throw new Error("useTasksBoard는 역할분담 보드(tasks/layout) 안에서만 쓸 수 있어요.");
  return ctx;
}
