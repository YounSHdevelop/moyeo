"use client";

// 내 팀 목록 · 온보딩 (S4). 팀이 없으면 선택지 2개를 크게 (건너뛰기 없음)
import { CalendarDays, CircleAlert, Plus, RotateCw, Ticket, Users, UsersRound } from "lucide-react";
import Link from "next/link";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PageHeader } from "@/components/layout/PageHeader";
import { dday, formatDate } from "@/domain/date";
import type { Team } from "@/domain/types";
import { useMyTeams } from "@/hooks/useMyTeams";
import { useNow } from "@/hooks/useNow";
import { InviteCodeForm } from "./InviteCodeForm";
import styles from "./TeamList.module.css";

export function TeamList() {
  const { teams, status, retry } = useMyTeams();

  if (status === "loading") {
    return (
      <>
        <Skeleton count={1} width="30%" />
        <div className={[styles.teamGrid, styles.gridTop].join(" ")}>
          <Skeleton variant="card" height={150} />
          <Skeleton variant="card" height={150} />
        </div>
      </>
    );
  }
  if (status === "error") {
    return (
      <Card>
        <EmptyState
          icon={<CircleAlert size={20} strokeWidth={1.75} />}
          title="팀 목록을 불러오지 못했어요"
          action={
            <Button variant="secondary" onClick={retry} icon={<RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />}>
              다시 시도
            </Button>
          }
        />
      </Card>
    );
  }
  if (teams.length === 0) return <Onboarding />;

  return (
    <>
      <PageHeader
        title="내 팀"
        description={`참여 중인 팀 ${teams.length}개`}
        actions={
          <ButtonLink href="/teams/new" icon={<Plus size={20} strokeWidth={1.75} aria-hidden="true" />}>
            팀 만들기
          </ButtonLink>
        }
      />
      <ul className={styles.teamGrid}>
        {teams.map((t) => (
          <li key={t.id}>
            <TeamCard team={t} />
          </li>
        ))}
      </ul>
      <section className={styles.section} aria-labelledby="join-title">
        <h2 id="join-title" className={styles.sectionTitle}>
          초대 코드로 들어가기
        </h2>
        <Card className={styles.joinCard}>
          <InviteCodeForm />
        </Card>
      </section>
    </>
  );
}

function TeamCard({ team }: { team: Team }) {
  const now = useNow();
  const d = team.dueAt !== null ? dday(team.dueAt, now) : null;
  return (
    <Link href={`/teams/${team.id}`} className={styles.teamCard}>
      <span className={styles.teamTop}>
        <span>
          <span className={styles.teamName}>{team.name}</span>
          <br />
          <span className={styles.teamCourse}>{team.course || "과목 미정"}</span>
        </span>
        {team.status === "pendingDelete" ? (
          <StatusBadge kind="case">삭제 예정</StatusBadge>
        ) : d ? (
          <StatusBadge kind={d.phase === "before" && d.days <= 1 ? "soon" : d.phase === "after" ? "closed" : "neutral"} showIcon={false}>
            {d.label}
          </StatusBadge>
        ) : null}
      </span>
      <span className={styles.teamMeta}>
        <span>
          <Users size={16} strokeWidth={1.75} aria-hidden="true" />
          <span className="tabular">{team.memberUids.length}명</span>
        </span>
        <span>
          <CalendarDays size={16} strokeWidth={1.75} aria-hidden="true" />
          {team.dueAt !== null ? `발표 ${formatDate(team.dueAt)}` : "발표일 미정"}
        </span>
      </span>
    </Link>
  );
}

function Onboarding() {
  return (
    <div className={styles.onboarding}>
      <div className={styles.onboardingHead}>
        <h1>아직 팀이 없어요</h1>
        <p className={styles.lead}>팀을 직접 만들거나, 팀장에게 받은 초대 코드로 들어가 보세요.</p>
      </div>
      <div className={styles.choices}>
        <Card className={styles.choice} aria-labelledby="choice-create">
          <span className={styles.choiceIcon} aria-hidden="true">
            <UsersRound size={22} strokeWidth={1.75} />
          </span>
          <h2 id="choice-create">팀 만들기</h2>
          <p className={styles.choiceText}>내가 팀을 만들고 팀원을 초대해요.</p>
          <div className={styles.choiceAction}>
            <ButtonLink href="/teams/new" fullWidth icon={<Plus size={20} strokeWidth={1.75} aria-hidden="true" />}>
              팀 만들기
            </ButtonLink>
          </div>
        </Card>
        <Card className={styles.choice} aria-labelledby="choice-join">
          <span className={styles.choiceIcon} aria-hidden="true">
            <Ticket size={22} strokeWidth={1.75} />
          </span>
          <h2 id="choice-join">초대 코드로 들어가기</h2>
          <InviteCodeForm id="onboarding-code" />
        </Card>
      </div>
    </div>
  );
}
