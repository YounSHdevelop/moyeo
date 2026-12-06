"use client";

// 팀 데이터 제공 (6.7 TeamContext): 팀 문서 + 팀원 목록을 구독한다.
// 팀원이 아니거나(권한 오류) 없는 팀이면 not-found 화면 — 남의 팀인지 없는 팀인지 구분하지 않는다 (9.1 #29 · #30).
import { collection, doc } from "firebase/firestore";
import { CircleAlert, RotateCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { memberSchema, teamSchema } from "@/domain/schemas";
import type { Member } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useCollection } from "@/hooks/useCollection";
import { useDoc } from "@/hooks/useDoc";
import { TeamContext, type TeamContextValue } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { syncTeam } from "@/services/teamApi";
import { NotFoundView } from "./NotFoundView";
import { StatusScreen } from "./StatusScreen";

export interface TeamProviderProps {
  teamId: string;
  children: ReactNode;
  /** 불러오는 동안 보여 줄 화면 (사이드바 뼈대 등) */
  fallback: ReactNode;
}

export function TeamProvider({ teamId, children, fallback }: TeamProviderProps) {
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const router = useRouter();
  const toast = useToast();
  const db = getClientDb();

  const teamRef = useMemo(() => doc(db, "teams", teamId), [db, teamId]);
  const membersRef = useMemo(() => collection(db, "teams", teamId, "members"), [db, teamId]);
  const teamState = useDoc(teamRef, teamSchema);
  const membersState = useCollection(teamState.data ? membersRef : null, memberSchema);

  // 팀에 들어올 때 한 번: 시간이 지나서 생긴 일 처리 (삭제 유예 만료 등, 멱등)
  const synced = useRef<string | null>(null);
  useEffect(() => {
    if (!teamState.data || synced.current === teamId) return;
    synced.current = teamId;
    syncTeam(teamId)
      .then((r) => {
        if (r.status === "deleted") {
          toast.info("삭제 유예 기간이 끝나 팀이 삭제됐어요.");
          router.replace("/teams");
        }
      })
      .catch(() => undefined); // 실패해도 화면은 그대로 (다음에 다시 시도)
  }, [teamState.data, teamId, router, toast]);

  // 탭을 켜 둔 채로도 시간 경과 처리가 밀리지 않게: 5분마다, 그리고 탭으로 돌아올 때 (보안 리뷰 L8, 서버 sync는 멱등 · 요청 수 제한)
  const hasTeam = Boolean(teamState.data);
  useEffect(() => {
    if (!hasTeam) return;
    const run = () => {
      if (document.visibilityState !== "visible") return;
      syncTeam(teamId).catch(() => undefined);
    };
    const timer = window.setInterval(run, 5 * 60_000);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", run);
    };
  }, [hasTeam, teamId]);

  const allMembers = useMemo(() => [...membersState.data].sort((a, b) => a.joinedAt - b.joinedAt), [membersState.data]);
  const byId = useMemo(() => new Map(allMembers.map((m) => [m.uid, m])), [allMembers]);
  const memberById = useCallback((id: string | null | undefined): Member | undefined => (id ? byId.get(id) : undefined), [byId]);

  const team = teamState.data;
  const value = useMemo<TeamContextValue | null>(() => {
    if (!team) return null;
    const members = allMembers.filter((m) => team.memberUids.includes(m.uid));
    return {
      teamId,
      team,
      members,
      allMembers,
      me: uid ? (byId.get(uid) ?? null) : null,
      memberById,
      isLeader: uid !== null && team.leaderUid === uid,
    };
  }, [team, allMembers, byId, memberById, teamId, uid]);

  // 권한 오류(팀원이 아님 · 나감 · 추방) 또는 없는 팀 → not-found
  const denied = teamState.error?.code === "permission-denied" || (teamState.status === "ready" && !teamState.exists);
  if (denied) return <NotFoundView hint="초대 링크를 받았다면 그 링크로 들어와 주세요." />;

  const broken = teamState.status === "ready" && teamState.exists && !teamState.data; // 문서 형식 오류
  if (teamState.status === "error" || membersState.status === "error" || broken) {
    const retry = () => {
      teamState.retry();
      membersState.retry();
    };
    return (
      <StatusScreen
        tone="warning"
        icon={<CircleAlert size={22} strokeWidth={1.75} />}
        title="팀 정보를 불러오지 못했어요"
        description="잠시 뒤 다시 시도해 주세요."
        actions={
          <>
            <Button onClick={retry} icon={<RotateCw size={18} strokeWidth={1.75} aria-hidden="true" />}>
              다시 시도
            </Button>
            <ButtonLink href="/teams" variant="secondary">
              내 팀 목록
            </ButtonLink>
          </>
        }
      />
    );
  }

  if (!value || membersState.status !== "ready") return <>{fallback}</>;
  return <TeamContext.Provider value={value}>{children}</TeamContext.Provider>;
}
