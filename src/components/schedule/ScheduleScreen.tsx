"use client";

// 일정과 장소 (S8, 4.4 화면 4): 왼쪽 시간 격자(내 시간 칠하기 / 모두 겹쳐 보기), 오른쪽 추천 시간 · 장소 투표 카드.
import { CalendarPlus, Check, CircleAlert, Copy, RotateCw, List, Grid3x3, CircleCheck } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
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
import { withJosa } from "@/domain/josa";
import { formatBlock, initialPaint, paintReducer, sameSlots, slotRect } from "@/domain/schedule";
import type { Schedule, Uid } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { pickCurrentSchedule, useScheduleView, useSchedules, type ScheduleView } from "@/hooks/useSchedule";
import { displayName, useTeam } from "@/hooks/useTeam";
import { prepareExitToken, saveMySlots, saveMySlotsOnExit } from "@/services/scheduleService";
import { HeatLegend, HeatmapGrid, HeatTable, type GridMode } from "./HeatmapGrid";
import { NewScheduleForm } from "./NewScheduleForm";
import { BestSlotsCard, PlaceVoteCard } from "./ScheduleSide";
import styles from "./ScheduleScreen.module.css";

export function ScheduleScreen() {
  const { teamId, team } = useTeam();
  const { schedules, status, retry } = useSchedules(teamId);
  const schedule = useMemo(() => pickCurrentSchedule(schedules), [schedules]);
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [createOpen, setCreateOpen] = useState(false);
  const canCreate = team.status === "active";
  const canOpenNew = canCreate && status === "ready" && (!schedule || schedule.status !== "open");
  // 대시보드 시작하기 카드에서 "?new=1"로 오면 일정 만들기 창을 바로 연다 (주소에서 파생, 닫으면 주소에서 뺀다)
  const wantsNew = searchParams.get("new") === "1";
  const creating = createOpen || (wantsNew && canOpenNew);
  const clearNew = useCallback(() => router.replace(pathname, { scroll: false }), [pathname, router]);
  const setCreating = (next: boolean) => {
    setCreateOpen(next);
    if (!next && wantsNew) clearNew();
  };
  // 열 수 없는 상황(진행 중 일정 · 끝난 팀)이면 무시하고 주소만 정리한다
  useEffect(() => {
    if (wantsNew && status !== "loading" && !canOpenNew) clearNew();
  }, [wantsNew, status, canOpenNew, clearNew]);

  // 진행 중인 일정이 없을 때만 새 일정을 만든다 (주 버튼은 제목 줄)
  const newButton =
    canOpenNew ? (
      <Button icon={<CalendarPlus size={20} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setCreating(true)}>
        일정 만들기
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
        <EmptyState title="아직 만든 일정이 없어요" />
      </Card>
    );
  } else {
    body = <ScheduleBoard key={schedule.id} schedule={schedule} />;
  }

  return (
    <PageBody>
      <TeamPageTitle page="일정과 장소" />
      <PageHeader eyebrow={team.name} title="일정과 장소" description="각자 되는 시간을 칠하면 가장 많이 겹치는 시간이 보여요" actions={newButton} />
      {body}
      <Dialog open={creating && canOpenNew} onClose={() => setCreating(false)} title="일정 만들기" description="7일 동안 되는 시간을 팀원이 각자 칠해요.">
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
              {schedule.title}
            </h2>
            <p className={styles.gridMeta}>
              <span className="tabular">
                {view.status === "ready" ? view.responded : "–"}/{members.length}명 입력
              </span>
              <span aria-hidden="true"> · </span>
              {open ? (now >= schedule.closesAt ? "입력 마감 지남" : formatDeadline(schedule.closesAt, now)) : "확정됨"}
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
          <MyTimeEditor schedule={schedule} uid={uid} myResponse={myResponse} view={view} total={members.length} nameOf={nameOf} />
        ) : (
          <OverlapView schedule={schedule} view={view} total={members.length} nameOf={nameOf} asTable={asTable} onPaint={open ? () => setMode("paint") : undefined} />
        )}

        <div className={styles.gridFoot}>
          {mode === "overlap" || !open ? (
            <>
              <HeatLegend total={members.length} />
              <Button
                variant="ghost"
                size="sm"
                aria-pressed={asTable}
                icon={asTable ? <Grid3x3 size={16} strokeWidth={1.75} aria-hidden="true" /> : <List size={16} strokeWidth={1.75} aria-hidden="true" />}
                onClick={() => setAsTable((v) => !v)}
              >
                {asTable ? "격자로 보기" : "목록으로 보기"}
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
  total,
  nameOf,
  asTable,
  onPaint,
}: {
  schedule: Schedule;
  view: ScheduleView;
  /** 히트맵 단계 분모 = 팀 인원 (범례와 같은 기준) */
  total: number;
  nameOf: (u: Uid) => string;
  asTable: boolean;
  onPaint?: () => void;
}) {
  if (asTable) return <HeatTable schedule={schedule} heat={view.heat} nameOf={nameOf} caption="시간대별 가능한 인원과 이름" />;
  return (
    <div className={styles.gridWrap}>
      <HeatmapGrid schedule={schedule} mode="overlap" label="모두 겹쳐 보기: 칸마다 가능한 인원" heat={view.heat} responded={total} nameOf={nameOf} />
      {view.responded === 0 ? (
        <div className={styles.overlayEmpty}>
          <p>아직 칠한 사람이 없어요</p>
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

/**
 * 내 시간 칠하기 (paintReducer): 드래그가 끝났을 때 한 번 저장, 실패하면 마지막 저장 값으로 되돌림.
 * 기다리는 저장은 화면을 떠날 때(새로고침 · 탭 닫기 · 숨김) keepalive로, 칠하기 화면을 닫을 때 바로 보낸다.
 */
function MyTimeEditor({
  schedule,
  uid,
  myResponse,
  view,
  total,
  nameOf,
}: {
  schedule: Schedule;
  uid: Uid;
  myResponse: { slots: string[]; none: boolean } | null;
  view: ScheduleView;
  total: number;
  nameOf: (u: Uid) => string;
}) {
  const { teamId } = useTeam();
  const toast = useToast();
  const serverSlots = myResponse?.slots ?? [];
  const serverKey = [...serverSlots].sort().join(",");
  const [state, dispatch] = useReducer(paintReducer, serverSlots, initialPaint);
  const [saving, setSaving] = useState(false);
  const [savedOnce, setSavedOnce] = useState(false);
  const [confirmNone, setConfirmNone] = useState(false);
  const saveSeq = useRef(0);
  // 떠날 때 쓰는 값: 이벤트 처리기는 마지막 렌더의 값을 읽는다
  const isOpen = schedule.status === "open";
  const latest = useRef({ draft: state.draft, saved: state.saved, teamId, scheduleId: schedule.id, uid, isOpen });
  const exitToken = useRef<string | null>(null);
  // 기다리는 저장 타이머: 떠날 때 keepalive로 보냈으면 취소해 같은 값을 두 번 보내지 않는다
  const pendingTimer = useRef<number | null>(null);
  useEffect(() => {
    latest.current = { draft: state.draft, saved: state.saved, teamId, scheduleId: schedule.id, uid, isOpen };
  });

  // 토큰은 떠나는 순간 기다릴 수 없으니 칠할 때마다 미리 받아 둔다 (보통은 저장된 값을 바로 준다)
  useEffect(() => {
    let alive = true;
    prepareExitToken()
      .then((t) => {
        if (alive) exitToken.current = t;
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [state.draft]);

  // 새로고침 · 탭 닫기 · 다른 앱으로 갈 때: 저장 안 된 칸을 바로 보낸다
  useEffect(() => {
    function flushOnExit() {
      const l = latest.current;
      // 확정된 일정은 더 칠할 수 없다 (보내면 오류만 난다)
      if (!l.isOpen || sameSlots(l.draft, l.saved) || !exitToken.current) return;
      const slots = [...l.draft];
      saveMySlotsOnExit(l.teamId, l.scheduleId, exitToken.current, slots);
      if (pendingTimer.current !== null) {
        window.clearTimeout(pendingTimer.current);
        pendingTimer.current = null;
      }
      // 보낸 값을 저장된 값으로 맞춰 둔다 (돌아와도, 화면을 닫아도 다시 보내지 않게)
      latest.current = { ...l, saved: new Set(slots) };
      dispatch({ type: "SAVED", slots });
    }
    function onVisibility() {
      if (document.visibilityState === "hidden") flushOnExit();
    }
    window.addEventListener("pagehide", flushOnExit);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flushOnExit);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);

  // 칠하기 화면을 닫을 때(겹쳐 보기로 바꾸기 · 다른 메뉴로): 기다리던 저장을 바로 한다
  useEffect(
    () => () => {
      const l = latest.current;
      if (!l.isOpen || sameSlots(l.draft, l.saved)) return;
      saveMySlots(l.teamId, l.scheduleId, l.uid, [...l.draft]).catch(() => toast.error("마지막으로 칠한 시간을 저장하지 못했어요"));
    },
    [toast],
  );

  // 서버 값이 바뀌면(다른 창에서 고침 등) 반영 — 칠하는 중이면 reducer가 무시한다
  useEffect(() => {
    dispatch({ type: "LOAD", slots: serverKey ? serverKey.split(",") : [] });
  }, [serverKey]);

  // 칠하기가 끝나고 바뀐 것이 있으면 저장 (키보드로 여러 칸을 칠할 때는 잠깐 모아서 한 번)
  useEffect(() => {
    if (state.mode !== "idle" || sameSlots(state.draft, state.saved)) return;
    const slots = [...state.draft];
    const timer = window.setTimeout(() => {
      pendingTimer.current = null;
      const seq = (saveSeq.current += 1);
      setSaving(true);
      saveMySlots(teamId, schedule.id, uid, slots)
        .then(() => {
          if (seq === saveSeq.current) {
            dispatch({ type: "SAVED", slots });
            setSavedOnce(true);
          }
        })
        .catch(() => {
          dispatch({ type: "ROLLBACK" });
          toast.error("시간을 저장하지 못해 칠한 내용을 되돌렸어요");
        })
        .finally(() => {
          if (seq === saveSeq.current) setSaving(false);
        });
    }, 400);
    pendingTimer.current = timer;
    return () => {
      window.clearTimeout(timer);
      if (pendingTimer.current === timer) pendingTimer.current = null;
    };
  }, [state.mode, state.draft, state.saved, teamId, schedule.id, uid, toast]);

  async function markNone() {
    setConfirmNone(false);
    try {
      await saveMySlots(teamId, schedule.id, uid, [], true);
      dispatch({ type: "LOAD", slots: [] });
      toast.success("이번 주는 전부 안 된다고 저장했어요.");
    } catch {
      toast.error("저장하지 못했어요");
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
        label="내 시간 칠하기: 되는 칸을 칠해 주세요"
        heat={view.heat}
        responded={total}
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
            <span className={styles.saving}>저장 중…</span>
          ) : myResponse?.none ? (
            "이번 주는 전부 안 된다고 입력했어요. 칸을 칠하면 바뀌어요."
          ) : (
            <>
              {savedOnce ? (
                <span className={styles.saved}>
                  <Check size={16} strokeWidth={2} aria-hidden="true" />
                  저장됨
                </span>
              ) : null}
              <span>
                내가 칠한 칸 <span className="tabular">{state.draft.size}</span>개
              </span>
            </>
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
      toast.success("링크를 복사했어요. 단톡방에 붙여 넣어 주세요.");
    } catch {
      toast.error("복사하지 못했어요");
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
        <p className={styles.confirmedTitle}>{withJosa(formatBlock(c), "으로/로")} 확정했어요</p>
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
