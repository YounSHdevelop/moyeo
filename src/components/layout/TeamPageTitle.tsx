"use client";

import { useEffect } from "react";
import { useTeam } from "@/hooks/useTeam";

/** 탭 제목을 "역할분담 · 웹프 3조 · 모여"로 (5.8 #12). 팀 이름은 브라우저에서만 알 수 있어 여기서 맞춘다 */
export function TeamPageTitle({ page }: { page: string }) {
  const { team } = useTeam();
  useEffect(() => {
    document.title = `${page} · ${team.name} · 모여`;
  }, [page, team.name]);
  return null;
}
