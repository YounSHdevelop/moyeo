"use client";

// ④ 진행 중인 투표 (3.2 B4) + 열린 일정. 내가 아직 안 한 것 먼저, 그다음 마감 가까운 순.
// 마감 시각이 지났는데 확정 전이면 "집계 중"(투표 버튼 숨김). 추방 투표는 사건 화면으로 보낸다.
import { CalendarClock, Vote as VoteIcon } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { labelsOf, participationText, STATE_BADGE, TYPE_LABEL } from "@/components/votes/voteText";
import { josa } from "@/domain/activity";
import { formatDeadline, kstDateKeyToMs, kstParts } from "@/domain/date";
import { formatHour } from "@/domain/schedule";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useOpenSchedule } from "@/hooks/useSchedule";
import { useTeam } from "@/hooks/useTeam";
import { useMyBallot, useOpenVotes, type OpenVoteItem } from "@/hooks/useVotes";
import styles from "../Dashboard.module.css";
import { CardError, CardLoading } from "./CardStates";

const ICON = { size: 20, strokeWidth: 1.75 } as const;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"];

interface Row {
  key: string;
  needsMe: boolean;
  closesAt: number;
  node: ReactNode;
}

export function VotesCard() {
  const { teamId, team, members } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const base = `/teams/${teamId}`;
  const now = useNow();
  const votes = useOpenVotes(teamId, now);
  const memberUids = members.map((m) => m.uid);
  const sched = useOpenSchedule(teamId, memberUids);

  const loading = votes.status === "loading" || sched.status === "loading";
  const failed = votes.status === "error" || sched.status === "error";
  const retry = () => {
    if (votes.status === "error") votes.retry();
    if (sched.status === "error") sched.retry();
  };

  const rows: Row[] = votes.votes.map((v) => ({
    key: v.root.id,
    needsMe: v.needsMyVote,
    closesAt: v.active.closesAt,
    node: <VoteRow item={v} base={base} now={now} teamId={teamId} />,
  }));
  if (sched.schedule) {
    const s = sched.schedule;
    const needsMe = uid !== "" && sched.missing.includes(uid);
    const best = sched.best;
    let bestText = "아직 아무도 입력하지 않았어요";
    if (best) {
      const day = kstDateKeyToMs(best.date);
      const wd = day === null ? best.date : WEEKDAYS[kstParts(day).weekday];
      const end = formatHour(best.endHour);
      bestText = `${wd} ${formatHour(best.startHour)}~${end}${josa(end, "이/가")} 가장 많이 겹침`;
    }
    rows.push({
      key: `schedule-${s.id}`,
      needsMe,
      closesAt: s.closesAt,
      node: (
        <div className={styles.voteItem}>
          <p className={styles.voteMeta}>
            <CalendarClock size={16} strokeWidth={1.75} aria-hidden="true" />
            일정 · {formatDeadline(s.closesAt, now)}
            {needsMe ? (
              <StatusBadge kind="info" showIcon={false}>
                입력 전
              </StatusBadge>
            ) : (
              <StatusBadge kind="done">입력함</StatusBadge>
            )}
          </p>
          <Link href={`${base}/schedule`} className={styles.voteTitle}>
            {s.title}
          </Link>
          <p className={styles.rowMeta}>
            {bestText} · <span className="tabular">{sched.responded}/{sched.total}명 입력</span>
          </p>
          <div className={styles.rowActions}>
            <ButtonLink href={`${base}/schedule`} variant="secondary">
              가능 시간 입력
            </ButtonLink>
          </div>
        </div>
      ),
    });
  }
  rows.sort((a, b) => Number(b.needsMe) - Number(a.needsMe) || a.closesAt - b.closesAt);

  return (
    <Card className={styles.card} aria-labelledby="card-votes">
      <CardHeader
        id="card-votes"
        title="진행 중인 투표"
        icon={<VoteIcon {...ICON} />}
        action={
          rows.length > 0 ? (
            <ButtonLink href={`${base}/votes`} variant="ghost" className={styles.headerLink}>
              전체 보기
            </ButtonLink>
          ) : undefined
        }
      />
      {loading ? (
        <CardLoading rows={4} />
      ) : failed ? (
        <CardError onRetry={retry} />
      ) : rows.length === 0 ? (
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="진행 중인 투표가 없어요"
            action={
              team.status === "active" ? (
                <ButtonLink href={`${base}/votes?new=agenda`} variant="secondary">
                  투표 만들기
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
      ) : (
        <ul className={styles.voteList}>
          {rows.map((r) => (
            <li key={r.key}>{r.node}</li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function VoteRow({ item, base, now, teamId }: { item: OpenVoteItem; base: string; now: number; teamId: string }) {
  const v = item.active;
  const kick = v.type === "kick";
  const href = kick && v.caseId ? `${base}/cases/${encodeURIComponent(v.caseId)}` : `${base}/votes/${encodeURIComponent(item.root.id)}`;
  const badge = STATE_BADGE[item.state];
  const tallying = item.state === "tallying";
  // 내 선택 (기명 · 익명 모두 내 용지는 읽을 수 있다. 추방 투표는 화면에 적지 않는다)
  const ballot = useMyBallot(teamId, item.voted && !kick ? v.id : null);
  const myChoice = ballot.data ? labelsOf(v, ballot.data.optionIds) : "";

  return (
    <div className={styles.voteItem}>
      <p className={styles.voteMeta}>
        <VoteIcon size={16} strokeWidth={1.75} aria-hidden="true" />
        {TYPE_LABEL[v.type]} · {tallying ? "마감 시각 지남" : formatDeadline(v.closesAt, now)}
        <StatusBadge kind={badge.kind} showIcon={item.state !== "before" && item.state !== "runoff"}>
          {badge.label}
        </StatusBadge>
      </p>
      <Link href={href} className={styles.voteTitle}>
        {item.root.title}
        {item.runoff && item.runoff.status === "open" ? " (결선)" : ""}
      </Link>
      <p className={styles.rowMeta}>
        {item.leading && !kick ? (
          <>
            1위 {item.leading.label} · <span className="tabular">{item.leading.count}표</span> ·{" "}
          </>
        ) : null}
        <span className="tabular">{participationText(v)}명 참여</span>
        {tallying ? " · 결과를 정리하고 있어요" : ""}
      </p>
      {tallying ? null : item.voted ? (
        <p className={styles.myChoice}>{kick ? "투표했어요" : myChoice ? `내 투표: ${myChoice}` : "투표했어요"}</p>
      ) : item.needsMyVote ? (
        <div className={styles.rowActions}>
          <ButtonLink href={href} variant="secondary">
            {kick ? "사건에서 투표하기" : "투표하기"}
          </ButtonLink>
        </div>
      ) : null}
    </div>
  );
}
