"use client";

// 일정 화면 오른쪽: 가장 많이 겹치는 시간 카드(확정) · 장소 투표 카드 (4.4 화면 4, 3.2 D3 · D4).
import { CalendarCheck, Plus } from "lucide-react";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { quoted } from "@/domain/josa";
import { blockTimes, formatBlock, type SlotBlock } from "@/domain/schedule";
import type { Schedule, Uid } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import type { ScheduleView } from "@/hooks/useSchedule";
import { useTeam } from "@/hooks/useTeam";
import { useVote } from "@/hooks/useVotes";
import { confirmSlot, countMeetings, linkPlaceVote } from "@/services/scheduleService";
import { VoteBallot } from "@/components/votes/VoteBallot";
import { VoteForm } from "@/components/votes/VoteForm";
import { labelsOf } from "@/components/votes/voteText";
import styles from "./ScheduleSide.module.css";

/* ── 가장 많이 겹치는 시간 ─────────────────────────────────────── */

export function BestSlotsCard({
  schedule,
  view,
  memberUids,
  nameOf,
}: {
  schedule: Schedule;
  view: ScheduleView;
  memberUids: readonly Uid[];
  nameOf: (u: Uid) => string;
}) {
  const { teamId, team, isLeader } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const toast = useToast();
  const online = useOnline();
  const place = usePlaceWinner(teamId, schedule.placeVoteId);
  const [target, setTarget] = useState<SlotBlock | null>(null);
  const [pending, setPending] = useState(false);
  const open = schedule.status === "open";
  // 확정은 팀장만 (3.2 D3). 팀원에게는 버튼 대신 안내만
  const canConfirm = open && team.status === "active" && isLeader;
  const leaderConfirms = open && team.status === "active" && !isLeader;

  async function confirm() {
    if (!target) return;
    const times = blockTimes(target);
    if (!times) return;
    setPending(true);
    try {
      let n = 0;
      try {
        n = await countMeetings(teamId);
      } catch {
        n = 0;
      }
      await confirmSlot(teamId, schedule.id, uid, {
        scheduleTitle: schedule.title,
        date: target.date,
        startHour: target.startHour,
        endHour: target.endHour,
        startMs: times.startMs,
        endMs: times.endMs,
        meetingTitle: `${n + 1}차 회의`,
        place: place ?? "",
      });
      setTarget(null);
      toast.success(`${formatBlock(target)} 회의로 확정했어요. 회의 목록에 들어갔어요.`);
    } catch {
      toast.error("확정하지 못했어요");
    } finally {
      setPending(false);
    }
  }

  const missingNames = view.missing.map(nameOf);
  // 전원이 입력하기 전에는 확정을 보조 버튼으로 (이른 확정 막기)
  const allIn = view.status === "ready" && view.missing.length === 0;

  return (
    <Card aria-labelledby="best-title">
      <CardHeader id="best-title" title="가장 많이 겹치는 시간" />
      {view.status === "loading" ? (
        <Skeleton count={3} />
      ) : view.best.length === 0 ? (
        <p className={styles.muted}>아직 칠한 사람이 없어요</p>
      ) : (
        <>
          {(canConfirm || leaderConfirms) && !allIn ? (
            <p className={styles.muted}>
              <span className="tabular">{view.missing.length}</span>명이 아직 입력 전이에요
            </p>
          ) : null}
          {leaderConfirms ? <p className={styles.muted}>팀장이 확정해요</p> : null}
          <ol className={styles.best}>
            {view.best.map((b, i) => {
              const all = b.uids.length === memberUids.length;
              return (
                <li key={`${b.date}-${b.startHour}`} className={[styles.bestItem, i === 0 ? styles.bestTop : ""].join(" ")}>
                  <div className={styles.bestText}>
                    <span className={styles.bestWhen}>{formatBlock(b)}</span>
                    <span className={styles.bestWho}>
                      <span className="tabular">
                        {b.uids.length}/{memberUids.length}명
                      </span>
                      {all ? " · 모두 가능" : ` · ${b.uids.map(nameOf).join(", ")}`}
                    </span>
                  </div>
                  {canConfirm ? (
                    <Button size="sm" variant={i === 0 && allIn ? "primary" : "secondary"} disabled={!online} onClick={() => setTarget(b)}>
                      이 시간으로 확정
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ol>
        </>
      )}

      <Dialog
        open={target !== null}
        onClose={() => setTarget(null)}
        title="이 시간으로 확정할까요?"
        description={
          target
            ? missingNames.length > 0
              ? `${missingNames.join(", ")}님이 아직 입력 전이에요. ${formatBlock(target)} 회의로 확정할까요?`
              : `확정하면 ${formatBlock(target)} 회의가 만들어져요.`
            : undefined
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setTarget(null)}>
              취소
            </Button>
            <Button loading={pending} onClick={confirm} icon={<CalendarCheck size={16} strokeWidth={1.75} aria-hidden="true" />}>
              이 시간으로 확정
            </Button>
          </>
        }
      >
        {place ? <p className={styles.muted}>장소는 투표 결과 {quoted(place, "으로/로")} 적혀요</p> : null}
      </Dialog>
    </Card>
  );
}

/** 장소 투표가 끝났으면 결정된 장소 이름 */
function usePlaceWinner(teamId: string, voteId: string | null): string | null {
  const { data } = useVote(teamId, voteId);
  const r = data?.result;
  if (!data || !r || r.winnerOptionIds.length === 0) return null;
  if (r.outcome !== "decided" && r.outcome !== "draw") return null;
  return labelsOf(data, r.winnerOptionIds);
}

/* ── 장소 투표 ─────────────────────────────────────── */

export function PlaceVoteCard({ schedule }: { schedule: Schedule }) {
  const { teamId, team } = useTeam();
  const toast = useToast();
  const now = useNow(30_000);
  const { data: vote, status, retry } = useVote(teamId, schedule.placeVoteId);
  const [creating, setCreating] = useState(false);
  const voteHref = schedule.placeVoteId ? `/teams/${encodeURIComponent(teamId)}/votes/${encodeURIComponent(schedule.placeVoteId)}` : null;

  let body;
  if (!schedule.placeVoteId) {
    body = (
      <EmptyState
        title="장소 투표가 아직 없어요"
        action={
          team.status === "active" && schedule.status === "open" ? (
            <Button size="sm" variant="secondary" icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setCreating(true)}>
              장소 투표 만들기
            </Button>
          ) : undefined
        }
      />
    );
  } else if (status === "loading") {
    body = <Skeleton count={4} />;
  } else if (status === "error") {
    body = (
      <EmptyState
        title="장소 투표를 불러오지 못했어요"
        action={
          <Button size="sm" variant="secondary" onClick={retry}>
            다시 시도
          </Button>
        }
      />
    );
  } else if (!vote) {
    body = <p className={styles.muted}>지워졌거나 없는 투표예요</p>;
  } else {
    body = <VoteBallot vote={vote} now={now} legend={vote.title} compact />;
  }

  return (
    <Card aria-labelledby="place-title">
      <CardHeader
        id="place-title"
        title={vote?.title ?? "장소 투표"}
        action={
          voteHref ? (
            <ButtonLink href={voteHref} variant="ghost" size="sm">
              투표 보기
            </ButtonLink>
          ) : undefined
        }
      />
      {body}
      <Dialog open={creating} onClose={() => setCreating(false)} title="장소 투표 만들기">
        {creating ? (
          <VoteForm
            fixedType="place"
            heading={false}
            onCancel={() => setCreating(false)}
            onCreated={async (voteId) => {
              try {
                await linkPlaceVote(teamId, schedule.id, voteId);
              } catch {
                toast.error("투표는 만들었지만 이 일정에 연결하지 못했어요");
              }
              setCreating(false);
            }}
          />
        ) : null}
      </Dialog>
    </Card>
  );
}
