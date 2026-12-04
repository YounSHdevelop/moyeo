"use client";

import { TriangleAlert } from "lucide-react";
import type { ReactNode } from "react";
import { Banner } from "@/components/ui/Banner";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { formatKstDateTime } from "@/domain/kstDate";
import { useApiMutation } from "@/hooks/useApiMutation";
import { displayName, useTeam } from "@/hooks/useTeam";
import { cancelDelete } from "@/services/teamApi";
import { Sidebar } from "./Sidebar";
import styles from "./TeamShell.module.css";

/** 팀 공간 틀: 사이드바 + (삭제 유예 띠) + 본문 */
export function TeamShell({ children }: { children: ReactNode }) {
  return (
    <div className={styles.shell}>
      <Sidebar />
      <div className={styles.column}>
        <DeletePendingBanner />
        <main id="main" className={styles.main}>
          {children}
        </main>
      </div>
    </div>
  );
}

/** 팀 삭제 유예 (4.5): 모든 화면 위 주황 띠, 팀원 누구나 취소 */
function DeletePendingBanner() {
  const { team, teamId, memberById } = useTeam();
  const toast = useToast();
  const cancel = useApiMutation(cancelDelete);
  if (team.status !== "pendingDelete" || team.deleteAfter === null) return null;
  const who = displayName(memberById(team.deleteRequestedBy));
  return (
    <Banner
      tone="warning"
      icon={<TriangleAlert size={16} strokeWidth={1.75} />}
      action={
        <Button
          size="sm"
          variant="secondary"
          loading={cancel.pending}
          onClick={async () => {
            const r = await cancel.run(teamId);
            if (r) toast.success("팀 삭제를 취소했어요.");
          }}
        >
          삭제 취소
        </Button>
      }
    >
      {who}님이 팀 삭제를 요청했어요. {formatKstDateTime(team.deleteAfter)}에 삭제돼요.
    </Banner>
  );
}

/** 팀 정보를 불러오는 동안의 뼈대 (사이드바 + 카드 격자) */
export function TeamShellSkeleton() {
  return (
    <div className={styles.shell}>
      <div className={styles.skeletonSide} aria-hidden="true">
        <Skeleton count={8} />
      </div>
      <div className={styles.skeletonMain}>
        <Skeleton count={2} width="40%" />
        <div className={styles.skeletonGrid}>
          <Skeleton variant="card" height={200} />
          <Skeleton variant="card" height={200} />
          <Skeleton variant="card" height={200} />
        </div>
      </div>
    </div>
  );
}
