"use client";

// ⑤ 팀원 현황 (3.2 B5): 팀원별 기한 지남 · 수락 대기 · 할 일 · 진행 · 완료 수.
// 경고 진행 중인 팀원은 주황 테두리 + 경고 링크. 나간 사람은 목록에서 빠진다(리포트에만 남음).
import { ChevronRight, Link as LinkIcon } from "lucide-react";
import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { memberStatusCounts, memberStatusParts } from "@/domain/activity";
import { useActiveCases } from "@/hooks/useCases";
import { useCopyInvite } from "@/hooks/useCopyInvite";
import { useNow } from "@/hooks/useNow";
import type { TasksState } from "@/hooks/useTasks";
import { useTeam } from "@/hooks/useTeam";
import styles from "../Dashboard.module.css";
import { CardError } from "./CardStates";

/** hideEmptyAction: 시작하기 카드가 보이면 같은 "초대 링크 복사" 버튼을 두 번 두지 않는다 */
export function MembersCard({ tasks, hideEmptyAction = false }: { tasks: TasksState; hideEmptyAction?: boolean }) {
  const { team, teamId, members, me } = useTeam();
  const copyInvite = useCopyInvite();
  const now = useNow();
  const { cases } = useActiveCases(teamId);
  const base = `/teams/${teamId}`;

  if (members.length <= 1) {
    return (
      <Card className={styles.card} aria-labelledby="card-members">
        <CardHeader id="card-members" title="팀원 현황" />
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="아직 팀원이 없어요"
            description={hideEmptyAction ? "위 시작하기에서 초대 링크를 보내 주세요." : undefined}
            action={
              hideEmptyAction ? undefined : (
                <Button variant="secondary" icon={<LinkIcon size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => copyInvite(team)}>
                  초대 링크 복사
                </Button>
              )
            }
          />
        </div>
      </Card>
    );
  }

  return (
    <Card className={styles.card} aria-labelledby="card-members">
      <CardHeader id="card-members" title="팀원 현황" />
      {tasks.status === "error" ? <CardError onRetry={tasks.retry} message="할 일 수를 불러오지 못했어요" /> : null}
      <ul className={styles.memberList}>
        {members.map((m) => {
          const activeCase = cases.find((c) => c.targetUid === m.uid);
          const parts = memberStatusParts(memberStatusCounts(m.uid, tasks.all, now));
          return (
            <li key={m.uid} className={[styles.memberRow, activeCase ? styles.memberWarn : ""].filter(Boolean).join(" ")}>
              <Avatar name={m.nickname} colorIndex={m.colorIndex} />
              <span className={styles.memberText}>
                <span className={styles.memberName}>
                  {m.nickname}
                  {m.roleLabel ? <span className={styles.memberRole}>· {m.roleLabel}</span> : null}
                  {m.uid === team.leaderUid ? (
                    <StatusBadge kind="info" showIcon={false}>
                      팀장
                    </StatusBadge>
                  ) : null}
                  {m.uid === me?.uid ? (
                    <StatusBadge kind="neutral" showIcon={false}>
                      나
                    </StatusBadge>
                  ) : null}
                </span>
                {tasks.status === "loading" ? (
                  <Skeleton width="70%" />
                ) : tasks.status === "error" ? null : (
                  <span className={styles.memberCounts}>
                    {parts.length === 0 ? (
                      <span className={styles.memberSub}>맡은 일 없음</span>
                    ) : (
                      parts.map((p, i) => (
                        <span key={p.key} className={p.key === "overdue" ? styles.countOverdue : styles.countPlain}>
                          {i > 0 ? <span aria-hidden="true"> · </span> : null}
                          <span className="tabular">{p.label}</span>
                        </span>
                      ))
                    )}
                  </span>
                )}
                {activeCase ? (
                  <Link href={`${base}/cases/${encodeURIComponent(activeCase.id)}`} className={styles.caseLink}>
                    <StatusBadge kind="case">경고 진행 중</StatusBadge>
                    <span>경고 보기</span>
                    <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
                  </Link>
                ) : null}
              </span>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
