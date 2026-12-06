"use client";

// 경고 진행 배너 (4.4 화면 2: 대시보드 머리말 아래 한 줄, 주황).
// "도윤님 경고 · 해명 기간 · 11월 28일 (토) 23:59까지 [경고 보기]" (메타 줄 형식)
// 대시보드 담당이 <ActiveCaseBanner /> 한 줄로 넣으면 된다 (TeamProvider 안에서).
import { TriangleAlert } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { ButtonLink } from "@/components/ui/Button";
import { caseStatusLabel, currentDeadline } from "@/domain/case";
import { formatDateTime } from "@/domain/date";
import type { Case } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useActiveCases } from "@/hooks/useCases";
import { useTeam } from "@/hooks/useTeam";

/** 배너 문구 (대시보드 · 다른 화면에서도 같은 문장): "도윤님 경고 · 해명 기간 · 11월 28일 (토) 23:59까지" */
export function activeCaseText(c: Case, isTarget: boolean): string {
  const who = isTarget ? "내 경고" : `${c.targetNickname}님 경고`;
  const due = currentDeadline(c);
  return [who, caseStatusLabel(c.status), due !== null ? `${formatDateTime(due)}까지` : null].filter(Boolean).join(" · ");
}

export function ActiveCaseBanner() {
  const { teamId } = useTeam();
  const { user } = useAuth();
  const { cases } = useActiveCases(teamId);
  const c = cases[0];
  if (!c) return null;
  return (
    <Banner
      tone="warning"
      icon={<TriangleAlert size={16} strokeWidth={1.75} />}
      action={
        <ButtonLink href={`/teams/${teamId}/cases/${c.id}`} size="sm" variant="secondary">
          경고 보기
        </ButtonLink>
      }
    >
      {activeCaseText(c, c.targetUid === user?.uid)}
    </Banner>
  );
}
