"use client";

// 일정 · 장소 (S8, 4.4 화면 4): 왼쪽 시간 격자(내 시간 칠하기 / 모두 겹쳐 보기), 오른쪽 추천 시간 · 장소 투표 카드.
import { CalendarClock, CalendarPlus, CircleAlert, Copy, RotateCw, Table2, Grid3x3, CircleCheck } from "lucide-react";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { useToast } from "@/components/ui/Toast";
import { formatDate, formatDeadline } from "@/domain/date";
import { formatBlock, initialPaint, paintReducer, sameSlots, slotRect } from "@/domain/schedule";
import type { Schedule, Uid } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { pickCurrentSchedule, useScheduleView, useSchedules, type ScheduleView } from "@/hooks/useSchedule";
import { displayName, useTeam } from "@/hooks/useTeam";
import { saveMySlots } from "@/services/scheduleService";
import { HeatLegend, HeatmapGrid, HeatTable, type GridMode } from "./HeatmapGrid";
import { NewScheduleForm } from "./NewScheduleForm";
import { BestSlotsCard, PlaceVoteCard } from "./ScheduleSide";
import styles from "./ScheduleScreen.module.css";

export function ScheduleScreen() {
  const { teamId, team } = useTeam();
  const { schedules, status, retry } = useSchedules(teamId);
  const schedule = useMemo(() => pickCurrentSchedule(schedules), [schedules]);
  const [creating, setCreating] = useState(false);
  const canCreate = team.status === "active";

  const newButton = canCreate ? (
    <Button variant="secondary" icon={<CalendarPlus size={20} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setCreating(true)}>
      새 일정 잡기
    </Button>
  ) : null;

  let body;
  if (status === "loading") {
    body = (
      <div className={styles.layout} aria-busy="true">
        <Skeleton variant="card" height={520} />
        <div className={styles.side}>
          <Skeleton variant="card" height={200} />
          <Skeleton variant="card" height={300} />
        </div>
      </div>
    );
  } else if (status === "error") {
    body = (
      <Card>
        <EmptyState
          icon={<CircleAlert size={20} strokeWidth={1.75} />}
          title="일정을 불러오지 못했어요"
          action={
            <Button variant="secondary" size="sm" onClick={retry} icon={<RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />}>
              다시 시도
            </Button>
          }
        />
      </Card>
    );
  } else if (!schedule) {
    body = (
      <Card>
        <EmptyState
          icon={<CalendarClock size={20} strokeWidth={1.75} />}
          title="회의 시간을 맞춰 볼까요?"
          description="일주일 중 되는 시간을 각자 칠하면, 가장 많이 겹치는 시간을 찾아 드려요."
          action={
            canCreate ? (
              <Button size="sm" onClick={() => setCreating(true)}>
                새 일정 잡기
              </Button>
            ) : undefined
          }
        />
      </Card>
    );
  } else {
    body = <ScheduleBoard key={schedule.id} schedule={schedule} />;
  }

  return (
    <PageBody>
      <TeamPageTitle page="일정 · 장소" />
      <PageHeader
        eyebrow="일정 · 장소"
        title={schedule?.title ?? "일정 · 장소"}
        description="시간은 칸을 칠하고, 장소는 오른쪽에서 투표해요"
        actions={schedule && schedule.status !== "open" ? newButton : null}
      />
      {body}
      <Dialog open={creating} onClose={() => setCreating(false)} title="새 일정 잡기" description="7일 동안 되는 시간을 팀원이 각자 칠해요.">
        {creating ? <NewScheduleForm onDone={() => setCreating(false)} /> : null}
      </Dialog>
    </PageBody>
  );
}

function ScheduleBoard({ schedule }: { schedule: Schedule }) {
  const { teamId, members, memberById } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const now = useNow(60_000);
  const memberUids = useMemo(() => members.map((m) => m.uid), [members]);
  const view = useScheduleView(teamId, schedule, memberUids);
  const myResponse = view.responses.find((r) => r.uid === uid) ?? null;
  const open = schedule.status === "open";
  const [mode, setMode] = useState<GridMode>("overlap");
  const [asTable, setAsTable] = useState(false);
  const nameOf = useCallback((u: Uid) => displayName(memberById(u)), [memberById]);
  const missingNames = view.missing.map(nameOf);

  return (
    <div className={styles.layout}>
      <Card className={styles.gridCard} aria-labelledby="grid-title">
        <div className={styles.gridHead}>
          <div className={styles.gridTitles}>
            <h2 id="grid-title" className={styles.cardTitle}>
              가능한 시간
            </h2>
            <p className={styles.gridMeta}>
              <span className="tabular">
                {members.length}명 중 {view.status === "ready" ? view.responded : "–"}명 입력
              </span>
              <span aria-hidden="true"> · </span>
              {open ? (now >= schedule.closesAt ? "입력 기한 지남" : formatDeadline(schedule.closesAt, now)) : "확정됨"}
            </p>
          </div>
          {open ? (
            <div className={styles.modeSwitch} role="group" aria-label="보기 전환">
              <button type="button" className={styles.modeBtn} aria-pressed={mode === "paint"} onClick={() => setMode("paint")}>
                내 시간 칠하기
              </button>
              <button type="button" className={styles.modeBtn} aria-pressed={mode === "overlap"} onClick={() => setMode("overlap")}>
                모두 겹쳐 보기
              </button>
            </div>
          ) : null}
        </div>

        {schedule.confirmed ? <ConfirmedBanner schedule={schedule} nameOf={nameOf} /> : null}

        {view.status === "loading" ? (
          <Skeleton variant="card" height={420} />
        ) : view.status === "error" ? (
          <EmptyState
            icon={<CircleAlert size={20} strokeWidth={1.75} />}
            title="가능한 시간을 불러오지 못했어요"
            action={
              <Button variant="secondary" size="sm" onClick={view.retry}>
                다시 시도
              </Button>
            }
          />
        ) : mode === "paint" && open ? (
          <MyTimeEditor schedule={schedule} uid={uid} myResponse={myResponse} view={view} nameOf={nameOf} />
        ) : (
          <OverlapView schedule={schedule} view={view} nameOf={nameOf} asTable={asTable} onPaint={open ? () => setMode("paint") : undefined} />
        )}

        <div className={styles.gridFoot}>
          {mode === "overlap" || !open ? (
            <>
              <HeatLegend responded={Math.max(view.responded, 1)} />
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={asTable}
                icon={asTable ? <Grid3x3 size={16} strokeWidth={1.75} aria-hidden="true" /> : <Table2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                onClick={() => setAsTable((v) => !v)}
              >
                {asTable ? "격자로 보기" : "표로 보기"}
              </Button>
            </>
          ) : null}
        </div>
        {open && view.status === "ready" ? <MissingRow names={missingNames} /> : null}
      </Card>

      <div className={styles.side}>
        <BestSlotsCard schedule={schedule} view={view} memberUids={memberUids} nameOf={nameOf} />
        <PlaceVoteCard schedule={schedule} />
      </div>
    </div>
  );
}

function OverlapView({
  schedule,
  view,
  nameOf,
  asTable,
  onPaint,
}: {
  schedule: Schedule;
  view: ScheduleView;
  nameOf: (u: Uid) => string;
  asTable: boolean;
  onPaint?: () => void;
}) {
  if (asTable) return <HeatTable schedule={schedule} heat={view.heat} nameOf={nameOf} caption="시간대별 가능한 인원과 이름" />;
  return (
    <div className={styles.gridWrap}>
      <HeatmapGrid schedule={schedule} mode="overlap" label="모두 겹쳐 보기: 칸마다 가능한 인원" heat={view.heat} responded={view.responded} nameOf={nameOf} />
      {view.responded === 0 ? (
        <div className={styles.overlayEmpty}>
          <p>첫 번째로 가능한 시간을 칠해 보세요</p>
          {onPaint ? (
            <Button size="sm" onClick={onPaint}>
              내 시간 칠하기
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

/** 내 시간 칠하기 (paintReducer): 드래그가 끝났을 때 한 번 저장, 실패하면 마지막 저장 값으로 되돌림 */
function MyTimeEditor({
  schedule,
  uid,
  myResponse,
  view,
  nameOf,
}: {
  schedule: Schedule;
  uid: Uid;
  myResponse: { slots: string[]; none: boolean } | null;
  view: ScheduleView;
  nameOf: (u: Uid) => string;
}) {
  const { teamId } = useTeam();
  const toast = useToast();
  const serverSlots = myResponse?.slots ?? [];
  const serverKey = [...serverSlots].sort().join(",");
  const [state, dispatch] = useReducer(paintReducer, serverSlots, initialPaint);
  const [saving, setSaving] = useState(false);
  const [confirmNone, setConfirmNone] = useState(false);
  const saveSeq = useRef(0);

  // 서버 값이 바뀌면(다른 창에서 고침 등) 반영 — 칠하는 중이면 reducer가 무시한다
  useEffect(() => {
    dispatch({ type: "LOAD", slots: serverKey ? serverKey.split(",") : [] });
  }, [serverKey]);

  // 칠하기가 끝나고 바뀐 것이 있으면 저장 (키보드로 여러 칸을 칠할 때는 잠깐 모아서 한 번)
  useEffect(() => {
    if (state.mode !== "idle" || sameSlots(state.draft, state.saved)) return;
    const slots = [...state.draft];
    const timer = window.setTimeout(() => {
      const seq = (saveSeq.current += 1);
      setSaving(true);
      saveMySlots(teamId, schedule.id, uid, slots)
        .then(() => {
          if (seq === saveSeq.current) dispatch({ type: "SAVED", slots });
        })
        .catch(() => {
          dispatch({ type: "ROLLBACK" });
          toast.error("시간을 저장하지 못했어요. 칠한 내용을 되돌렸어요.");
        })
        .finally(() => {
          if (seq === saveSeq.current) setSaving(false);
        });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.mode, state.draft, state.saved, teamId, schedule.id, uid, toast]);

  async function markNone() {
    setConfirmNone(false);
    try {
      await saveMySlots(teamId, schedule.id, uid, [], true);
      dispatch({ type: "LOAD", slots: [] });
      toast.success("이번 주는 전부 안 된다고 저장했어요.");
    } catch {
      toast.error("저장하지 못했어요. 다시 시도해 주세요.");
    }
  }

  return (
    <div className={styles.editor}>
      <p className={styles.help} id="paint-help">
        되는 칸을 누르거나 끌어서 칠해요. 칠한 칸을 다시 누르면 지워져요. 키보드는 방향키로 옮기고 스페이스로 칠해요.
      </p>
      <HeatmapGrid
        schedule={schedule}
        mode="paint"
        label="내 시간 칠하기: 되는 칸을 고르세요"
        heat={view.heat}
        responded={view.responded}
        nameOf={nameOf}
        mine={state.draft}
        onPaintStart={(slot) => dispatch({ type: "POINTER_DOWN", slot })}
        onPaintMove={(slot) => state.anchor && dispatch({ type: "POINTER_ENTER", rect: slotRect(schedule, state.anchor, slot) })}
        onPaintEnd={() => dispatch({ type: "POINTER_UP" })}
        onToggle={(slot) => dispatch({ type: "KEY_TOGGLE", slot })}
      />
      <div className={styles.editorFoot}>
        <p className={styles.saveState} aria-live="polite">
          {saving || !sameSlots(state.draft, state.saved) ? (
            <span className={styles.savingDot}>저장 중</span>
          ) : myResponse?.none ? (
            "이번 주는 전부 안 된다고 입력했어요. 칸을 칠하면 바뀌어요."
          ) : (
            <span>
              내가 칠한 칸 <span className="tabular">{state.draft.size}</span>개
            </span>
          )}
        </p>
        <Button variant="secondary" size="sm" disabled={myResponse?.none === true} onClick={() => setConfirmNone(true)}>
          나는 이번 주 전부 안 돼요
        </Button>
      </div>
      <Dialog
        open={confirmNone}
        onClose={() => setConfirmNone(false)}
        title="이번 주는 전부 안 된다고 저장할까요?"
        description="칠한 칸이 모두 지워지고, 입력은 한 것으로 표시돼요."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmNone(false)}>
              취소
            </Button>
            <Button onClick={markNone}>저장</Button>
          </>
        }
      />
    </div>
  );
}

function MissingRow({ names }: { names: string[] }) {
  const toast = useToast();
  if (names.length === 0) {
    return (
      <p className={[styles.missing, styles.missingDone].join(" ")}>
        <CircleCheck size={16} strokeWidth={1.75} aria-hidden="true" className={styles.allIn} />
        <span>모두 입력했어요</span>
      </p>
    );
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(window.location.href);
      toast.success("링크를 복사했어요. 단톡에 붙여넣어 보세요.");
    } catch {
      toast.error("복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.");
    }
  }
  return (
    <div className={styles.missing}>
      <p>
        <span className={styles.missingLabel}>아직 안 한 사람:</span> {names.join(", ")}
      </p>
      <Button variant="ghost" size="sm" icon={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={copy}>
        링크 복사해서 알려 주기
      </Button>
    </div>
  );
}

function ConfirmedBanner({ schedule, nameOf }: { schedule: Schedule; nameOf: (u: Uid) => string }) {
  const { teamId } = useTeam();
  const c = schedule.confirmed;
  if (!c) return null;
  return (
    <div className={styles.confirmed} role="status">
      <CircleCheck size={20} strokeWidth={1.75} aria-hidden="true" />
      <div>
        <p className={styles.confirmedTitle}>{formatBlock(c)}로 확정했어요</p>
        <p className={styles.confirmedMeta}>
          {nameOf(c.byUid)}님이 {formatDate(c.at)}에 확정 · 회의가 만들어졌어요
        </p>
      </div>
      <ButtonLink href={`/teams/${encodeURIComponent(teamId)}/meetings/${encodeURIComponent(c.meetingId)}`} variant="secondary" size="sm">
        회의록 보기
      </ButtonLink>
    </div>
  );
}
