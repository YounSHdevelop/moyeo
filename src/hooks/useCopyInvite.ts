"use client";

import { useCallback } from "react";
import { useToast } from "@/components/ui/Toast";
import { formatInviteCode } from "@/domain/invite";
import type { Team } from "@/domain/types";
import { nowMs } from "@/services/serverClock";

/** 초대 링크 주소 (예: https://…/join/WEB3-7KQ2) */
export function inviteUrl(code: string): string {
  const origin = typeof window === "undefined" ? (process.env.NEXT_PUBLIC_APP_URL ?? "") : window.location.origin;
  return `${origin}/join/${formatInviteCode(code)}`;
}

/** 초대 링크 복사 + 토스트 (4.5 "링크를 복사했어요. 단톡방에 붙여 넣어 주세요.") */
export function useCopyInvite() {
  const toast = useToast();
  return useCallback(
    async (team: Pick<Team, "inviteCode" | "inviteExpiresAt">) => {
      if (team.inviteExpiresAt <= nowMs()) {
        toast.info("초대 링크가 만료됐어요. 팀 설정에서 새로 만들어 주세요.");
        return false;
      }
      try {
        await navigator.clipboard.writeText(inviteUrl(team.inviteCode));
        toast.success("링크를 복사했어요. 단톡방에 붙여 넣어 주세요.");
        return true;
      } catch {
        toast.error("복사하지 못했어요. 주소를 직접 선택해 복사해 주세요.");
        return false;
      }
    },
    [toast],
  );
}
