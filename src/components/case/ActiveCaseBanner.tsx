"use client";

// 경고 진행 배너 (4.4 화면 2: 대시보드 머리말 아래 한 줄, 주황).
// "도윤님에 대한 경고가 소명 기간이에요 · 기한 11월 28일 (토) 23:59 [사건 보기]"
// 대시보드 담당이 <ActiveCaseBanner /> 한 줄로 넣으면 된다 (TeamProvider 안에서).
import { TriangleAlert } from "lucide-react";
import { Banner } from "@/components/ui/Banner";
import { ButtonLink } from "@/components/ui/Button";
import { currentDeadline } from "@/domain/case";
import { formatDateTime } from "@/domain/date";
import type { Case } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useActiveCases } from "@/hooks/useCases";
import { useTeam } from "@/hooks/useTeam";

const PHASE: Record<string, string> = {
  proposed: "동의(재청)를 기다리고 있어요",
  defense: "소명 기간이에요",
  review: "검토 기간이에요",
  voting: "추방 투표 중이에요",
};

/** 배너 문구 (대시보드 · 다른 화면에서도 같은 문장) */
export function activeCaseText(c: Case, isTarget: boolean): string {
  const who = isTarget ? "나" : `${c.targetNickname}님`;
  const due = currentDeadline(c);
  return `${who}에 대한 경고가 ${PHASE[c.status] ?? "진행 중이에요"}${due !== null ? ` · 기한 ${formatDateTime(due)}` : ""}`;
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
          사건 보기
        </ButtonLink>
      }
    >
      {activeCaseText(c, c.targetUid === user?.uid)}
    </Banner>
  );
}
