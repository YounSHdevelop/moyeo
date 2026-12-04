"use client";

// 대시보드 (4.4 화면 2) — 카드 6개 자리. 지금은 팀 정보 · 팀원 현황 · 고정 공지만 실제 데이터,
// 나머지 카드는 담당 기능(할 일 · 투표 · 활동 기록)이 붙을 자리로 빈 상태를 보여 준다.
import { Activity, CalendarDays, Link as LinkIcon, ListTodo, Megaphone, Plus, Users, Vote } from "lucide-react";
import { Avatar } from "@/components/ui/Avatar";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { dday, formatKstDate } from "@/domain/kstDate";
import { useCopyInvite } from "@/hooks/useCopyInvite";
import { useNow } from "@/hooks/useNow";
import { displayName, useTeam } from "@/hooks/useTeam";
import styles from "./Dashboard.module.css";

const ICON = { size: 20, strokeWidth: 1.75 } as const;

export function Dashboard() {
  const { team, teamId } = useTeam();
  const base = `/teams/${teamId}`;
  return (
    <PageBody>
      <TeamPageTitle page="대시보드" />
      <PageHeader
        eyebrow={team.course || "과목 미정"}
        title={`${team.name} 대시보드`}
        actions={
          <>
            <ButtonLink href={`${base}/votes?new=agenda`} variant="secondary" icon={<Vote {...ICON} aria-hidden="true" />}>
              투표 만들기
            </ButtonLink>
            <ButtonLink href={`${base}/tasks?new=1`} icon={<Plus {...ICON} aria-hidden="true" />}>
              할 일 추가
            </ButtonLink>
          </>
        }
      />
      {/* TODO(cases): 경고 진행 배너(주황, 머리말 아래 한 줄) */}
      <div className={styles.grid}>
        <DdayCard />
        <NoticeCard />
        <Card className={styles.card} aria-labelledby="card-mytasks">
          <CardHeader id="card-mytasks" title="내 할 일" icon={<ListTodo {...ICON} />} />
          {/* TODO(tasks): 내가 맡은 일 — 수락 대기 먼저, 마감 가까운 순 (3.2 B3) */}
          <div className={styles.cardBody}>
            <EmptyState
              compact
              title="맡은 일이 없어요"
              description="보드에서 하나 맡아 볼까요?"
              action={
                <ButtonLink href={`${base}/tasks`} variant="secondary" size="sm">
                  보드 열기
                </ButtonLink>
              }
            />
          </div>
        </Card>
        <Card className={styles.card} aria-labelledby="card-votes">
          <CardHeader id="card-votes" title="진행 중인 투표" icon={<Vote {...ICON} />} />
          {/* TODO(votes): 마감 가까운 순, 내가 안 한 투표 먼저 (3.2 B4) */}
          <div className={styles.cardBody}>
            <EmptyState
              compact
              title="진행 중인 투표가 없어요"
              action={
                <ButtonLink href={`${base}/votes?new=agenda`} variant="secondary" size="sm">
                  투표 만들기
                </ButtonLink>
              }
            />
          </div>
        </Card>
        <MembersCard />
        <Card className={[styles.card, styles.full].join(" ")} aria-labelledby="card-activity">
          <CardHeader id="card-activity" title="최근 활동" icon={<Activity {...ICON} />} />
          {/* TODO(logs): 활동 기록 최신 30건 + 안 읽음 점 + 더 보기 (3.2 B6) */}
          <div className={styles.cardBody}>
            <EmptyState compact title="활동이 생기면 여기에 쌓여요" />
          </div>
        </Card>
      </div>
    </PageBody>
  );
}

/** ① D-day · 진행률 (B1) */
function DdayCard() {
  const { team, teamId, isLeader } = useTeam();
  const now = useNow();
  const cls = [styles.card, styles.wide].join(" ");
  if (team.dueAt === null) {
    return (
      <Card className={cls} aria-labelledby="card-dday">
        <CardHeader id="card-dday" title="최종 발표" icon={<CalendarDays {...ICON} />} />
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="발표일을 정하면 D-day가 보여요"
            description={isLeader ? undefined : "발표일은 팀장이 정할 수 있어요."}
            action={
              isLeader ? (
                <ButtonLink href={`/teams/${teamId}/settings#team-info`} variant="secondary" size="sm">
                  발표일 정하기
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
      </Card>
    );
  }
  const d = dday(team.dueAt, now);
  return (
    <Card className={cls} aria-labelledby="card-dday">
      <CardHeader id="card-dday" title="최종 발표" icon={<CalendarDays {...ICON} />} />
      <p className={styles.ddayTop}>최종 발표 · {formatKstDate(team.dueAt)}</p>
      <p className={styles.ddayNumber} aria-label={d.phase === "before" ? `발표까지 ${d.days}일` : d.label}>
        {d.phase === "after" ? "발표 끝" : d.label}
      </p>
      {d.phase === "after" ? (
        <p className={styles.ddayAfter}>
          <a href={`/teams/${teamId}/report`}>리포트 보기</a>
        </p>
      ) : null}
      {/* TODO(tasks): "전체 진행률 46% · 13개 중 6개 완료" + 진행 막대. 할 일이 0개면 "아직 할 일이 없어요" */}
      <p className={styles.progressText}>아직 할 일이 없어요</p>
      <div className={styles.progressBar} aria-hidden="true" />
      <p className={styles.goal}>
        <span className={styles.goalLabel}>이번 주 목표</span>
        <span>{team.weeklyGoal || "아직 정하지 않았어요"}</span>
      </p>
    </Card>
  );
}

/** ② 고정 공지 (B2) */
function NoticeCard() {
  const { team, members, memberById } = useTeam();
  const notice = team.pinnedNotice;
  return (
    <Card className={styles.card} aria-labelledby="card-notice">
      <CardHeader id="card-notice" title="고정 공지" icon={<Megaphone {...ICON} />} />
      {notice ? (
        <>
          <p className={styles.noticeText}>{notice.text}</p>
          <p className={styles.noticeMeta}>
            <span>
              {displayName(memberById(notice.byUid))}
              {team.leaderUid === notice.byUid ? "(팀장)" : ""} · {formatKstDate(notice.at)}
            </span>
            <span className="tabular">
              읽음 {notice.readBy.filter((u) => team.memberUids.includes(u)).length}/{members.length}
            </span>
          </p>
        </>
      ) : (
        <div className={styles.cardBody}>
          {/* TODO(dashboard): 공지 쓰기 (notice.set 기록과 한 묶음) */}
          <EmptyState compact title="고정된 공지가 없어요" description="모두가 꼭 봐야 할 안내를 맨 위에 고정할 수 있어요." />
        </div>
      )}
    </Card>
  );
}

/** ⑤ 팀원 현황 (B5) */
function MembersCard() {
  const { team, members, me } = useTeam();
  const copyInvite = useCopyInvite();
  return (
    <Card className={styles.card} aria-labelledby="card-members">
      <CardHeader id="card-members" title="팀원 현황" icon={<Users {...ICON} />} />
      {members.length <= 1 ? (
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="혼자예요. 팀원을 초대해 보세요"
            action={
              <Button variant="secondary" size="sm" icon={<LinkIcon size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => copyInvite(team)}>
                초대 링크 복사
              </Button>
            }
          />
        </div>
      ) : (
        <ul className={styles.memberList}>
          {members.map((m) => (
            <li key={m.uid} className={styles.memberRow}>
              <Avatar name={m.nickname} colorIndex={m.colorIndex} />
              <span className={styles.memberText}>
                <span className={styles.memberName}>
                  {m.nickname}
                  {m.roleLabel ? <span className={styles.memberSub}>· {m.roleLabel}</span> : null}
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
                {/* TODO(tasks): 진행 · 완료 · 기한 지남 수, TODO(cases): 경고 진행 중이면 주황 테두리 + 사건 링크 */}
                <span className={styles.memberSub}>{formatKstDate(m.joinedAt)} 합류</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
