"use client";

// 투표 화면 틀 (S9, 4.4 화면 5): 머리말 + 진행 중 / 마감 탭 + 투표 카드 목록 + 오른쪽 패널(children).
// votes/layout.tsx에서 쓰므로 다른 투표를 골라도 목록은 다시 그려지지 않고 패널만 바뀐다 (Nested Layout).
import { CalendarClock, CircleAlert, MapPin, Plus, RotateCw, TriangleAlert, Vote as VoteIcon } from "lucide-react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from "react";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { formatDeadline } from "@/domain/date";
import type { Schedule, Vote } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useScheduleView, useSchedules } from "@/hooks/useSchedule";
import { useTeam } from "@/hooks/useTeam";
import { isThreadOpen, threadEndedAt, threadState, useVotes, voteThreads, type VoteThread, type VotesState } from "@/hooks/useVotes";
import { endedDateText, participationText, resultSummary, STATE_BADGE, TYPE_LABEL } from "./voteText";
import styles from "./VotesBoard.module.css";

/* ── 패널과 목록이 같은 구독을 쓰도록 ─────────────────── */

const VotesContext = createContext<VotesState | null>(null);

export function useVotesContext(): VotesState {
  const ctx = useContext(VotesContext);
  if (!ctx) throw new Error("useVotesContext는 VotesBoard 안에서만 쓸 수 있어요.");
  return ctx;
}

export type VoteTab = "open" | "closed";

const VoteTabContext = createContext<VoteTab>("open");

/** 목록 · 패널 사이를 오갈 때 탭을 유지하는 주소 */
export function votesHref(teamId: string, path = "", tab: VoteTab = "open", extra = ""): string {
  const q = new URLSearchParams(extra);
  if (tab === "closed") q.set("tab", "closed");
  const qs = q.toString();
  return `/teams/${encodeURIComponent(teamId)}/votes${path}${qs ? `?${qs}` : ""}`;
}

/** 지금 보이는 탭. 주소에 ?tab=이 없으면 열린 투표의 상태(진행 중 / 마감)를 따른다 (딥링크 /votes/<id>) */
export function useVoteTab(): VoteTab {
  return useContext(VoteTabContext);
}

/** 탭 링크는 ?tab=open|closed를 꼭 적는다 (고른 투표의 상태보다 사용자가 누른 탭이 먼저) */
function tabHref(teamId: string, path: string, tab: VoteTab): string {
  return votesHref(teamId, path, tab, tab === "open" ? "tab=open" : "");
}

function resolveTab(param: string | null, selectedId: string | null, byId: ReadonlyMap<string, Vote>): VoteTab {
  if (param === "closed" || param === "open") return param;
  const v = selectedId ? byId.get(selectedId) : undefined;
  if (!v) return "open";
  const root = v.round === 2 && v.parentVoteId ? (byId.get(v.parentVoteId) ?? v) : v;
  const runoff = root.runoffVoteId ? (byId.get(root.runoffVoteId) ?? null) : null;
  return isThreadOpen({ root, runoff, active: runoff ?? root }) ? "open" : "closed";
}

export function VotesBoard({ children }: { children: ReactNode }) {
  const { teamId, team } = useTeam();
  const state = useVotes(teamId);
  const param = useSearchParams().get("tab");
  const params = useParams<{ voteId?: string }>();
  const selectedId = params.voteId ? decodeURIComponent(params.voteId) : null;
  const tab = resolveTab(param, selectedId, state.byId);
  return (
    <VotesContext.Provider value={state}>
      <VoteTabContext.Provider value={tab}>
        <PageBody>
          <TeamPageTitle page="투표" />
          <PageHeader
            eyebrow={team.name}
            title="투표"
            actions={
              <ButtonLink href={votesHref(teamId, "", tab, "new=agenda")} icon={<Plus size={20} strokeWidth={1.75} aria-hidden="true" />}>
                투표 만들기
              </ButtonLink>
            }
          />
          <div className={styles.layout}>
            <section className={styles.listColumn} aria-label="투표 목록">
              <VoteList state={state} tab={tab} />
            </section>
            <aside className={styles.panel} aria-label="투표 상세">
              {children}
            </aside>
          </div>
        </PageBody>
      </VoteTabContext.Provider>
    </VotesContext.Provider>
  );
}

/* ── 목록 ─────────────────────────────────────────── */

function VoteList({ state, tab }: { state: VotesState; tab: VoteTab }) {
  const { teamId, team } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const now = useNow(30_000);
  const params = useParams<{ voteId?: string }>();
  const selectedId = params.voteId ? decodeURIComponent(params.voteId) : null;
  const { schedules, status: scheduleStatus } = useSchedules(teamId);
  const openSchedules = useMemo(() => schedules.filter((s) => s.status === "open"), [schedules]);

  const threads = useMemo(() => voteThreads(state.votes), [state.votes]);
  const open = useMemo(
    () =>
      threads
        .filter(isThreadOpen)
        .sort((a, b) => a.active.closesAt - b.active.closesAt),
    [threads],
  );
  const closed = useMemo(
    () => threads.filter((t) => !isThreadOpen(t)).sort((a, b) => threadEndedAt(b) - threadEndedAt(a)),
    [threads],
  );
  const loading = state.status === "loading" || scheduleStatus === "loading";
  const openCount = open.length + openSchedules.length;

  // 딥링크로 들어오면 고른 투표가 목록에서 보이게 스크롤한다
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (loading || !selectedId) return;
    listRef.current?.querySelector<HTMLElement>('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, [loading, selectedId, tab]);

  return (
    <div ref={listRef} className={styles.listInner}>
      <nav className={styles.tabs} aria-label="투표 구분">
        <Link href={tabHref(teamId, selectedId ? `/${selectedId}` : "", "open")} className={styles.tab} aria-current={tab === "open" ? "page" : undefined}>
          진행 중 <span className={styles.tabCount}>{loading ? "–" : openCount}</span>
        </Link>
        <Link href={tabHref(teamId, selectedId ? `/${selectedId}` : "", "closed")} className={styles.tab} aria-current={tab === "closed" ? "page" : undefined}>
          마감 <span className={styles.tabCount}>{loading ? "–" : closed.length}</span>
        </Link>
      </nav>

      {state.status === "error" ? (
        <div className={styles.errorBox} role="alert">
          <EmptyState
            icon={<CircleAlert size={20} strokeWidth={1.75} />}
            title="투표를 불러오지 못했어요"
            action={
              <Button variant="secondary" size="sm" onClick={state.retry} icon={<RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />}>
                다시 시도
              </Button>
            }
          />
        </div>
      ) : loading ? (
        <div className={styles.list} aria-busy="true">
          <Skeleton variant="card" height={92} />
          <Skeleton variant="card" height={92} />
          <Skeleton variant="card" height={92} />
        </div>
      ) : tab === "open" ? (
        openCount === 0 ? (
          <div className={styles.emptyBox}>
            <EmptyState
              icon={<VoteIcon size={20} strokeWidth={1.75} />}
              title="진행 중인 투표가 없어요"
              action={
                team.status === "active" ? (
                  <ButtonLink href={votesHref(teamId, "", "open", "new=agenda")} variant="secondary" size="sm">
                    투표 만들기
                  </ButtonLink>
                ) : undefined
              }
            />
          </div>
        ) : (
          <ul className={styles.list}>
            {open.map((t) => (
              <VoteListItem key={t.root.id} thread={t} uid={uid} now={now} selected={selectedId === t.root.id || selectedId === t.runoff?.id} tab={tab} />
            ))}
            {openSchedules.map((s) => (
              <ScheduleListItem key={s.id} schedule={s} now={now} />
            ))}
          </ul>
        )
      ) : closed.length === 0 ? (
        <div className={styles.emptyBox}>
          <EmptyState icon={<VoteIcon size={20} strokeWidth={1.75} />} title="마감된 투표가 없어요" />
        </div>
      ) : (
        <ul className={styles.list}>
          {closed.map((t) => (
            <VoteListItem key={t.root.id} thread={t} uid={uid} now={now} selected={selectedId === t.root.id || selectedId === t.runoff?.id} tab={tab} />
          ))}
        </ul>
      )}
    </div>
  );
}

const TYPE_ICON = { place: MapPin, agenda: VoteIcon, role: VoteIcon, kick: TriangleAlert } as const;

function VoteListItem({ thread, uid, now, selected, tab }: { thread: VoteThread; uid: string; now: number; selected: boolean; tab: VoteTab }) {
  const { teamId } = useTeam();
  const { root, runoff, active } = thread;
  const state = threadState(thread, uid, now);
  const badge = STATE_BADGE[state];
  const Icon = TYPE_ICON[root.type];
  // 내보내기 투표는 목록에는 보이되 상세는 경고 화면에서 (3.4)
  const href =
    root.type === "kick" && root.caseId
      ? `/teams/${encodeURIComponent(teamId)}/cases/${encodeURIComponent(root.caseId)}`
      : votesHref(teamId, `/${root.id}`, tab);
  const isOpen = active.status === "open";

  return (
    <li>
      <Link href={href} className={[styles.item, selected ? styles.itemSelected : "", root.type === "kick" ? styles.itemKick : ""].join(" ")} aria-current={selected ? "page" : undefined}>
        <span className={styles.itemIcon} aria-hidden="true">
          <Icon size={18} strokeWidth={1.75} />
        </span>
        <span className={styles.itemBody}>
          <span className={styles.itemTop}>
            <span className={styles.itemType}>{TYPE_LABEL[root.type]}{runoff ? " · 결선" : ""}</span>
            <StatusBadge kind={badge.kind}>{root.status === "cancelled" ? "취소됨" : badge.label}</StatusBadge>
          </span>
          <span className={styles.itemTitle}>{root.title}</span>
          <span className={styles.itemMeta}>
            {isOpen ? (
              <>
                <span>{now >= active.closesAt ? "마감 시각이 지나 집계 중이에요" : formatDeadline(active.closesAt, now)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular">{participationText(active)}명 참여</span>
              </>
            ) : (
              <>
                <span className={styles.itemResult}>{resultSummary(root, runoff)}</span>
                <span aria-hidden="true">·</span>
                <span className="tabular">{endedDateText(active)}</span>
                {root.status !== "cancelled" ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="tabular">{participationText(active)}명 참여</span>
                  </>
                ) : null}
              </>
            )}
          </span>
          {root.type === "kick" ? <span className={styles.itemNote}>경고 화면에서 진행해요</span> : null}
        </span>
      </Link>
    </li>
  );
}

/** 진행 중인 일정 (시간 맞추기)도 진행 중 탭에 함께 보인다 (4.4 화면 5 "(일정) 12월 첫째 주 회의 시간") */
function ScheduleListItem({ schedule, now }: { schedule: Schedule; now: number }) {
  const { teamId, members } = useTeam();
  const memberUids = useMemo(() => members.map((m) => m.uid), [members]);
  const view = useScheduleView(teamId, schedule, memberUids);
  return (
    <li>
      <Link href={`/teams/${encodeURIComponent(teamId)}/schedule`} className={styles.item}>
        <span className={styles.itemIcon} aria-hidden="true">
          <CalendarClock size={18} strokeWidth={1.75} />
        </span>
        <span className={styles.itemBody}>
          <span className={styles.itemTop}>
            <span className={styles.itemType}>일정</span>
            <StatusBadge kind="neutral">시간 맞추기</StatusBadge>
          </span>
          <span className={styles.itemTitle}>{schedule.title}</span>
          <span className={styles.itemMeta}>
            <span>{now >= schedule.closesAt ? "입력 마감 지남" : formatDeadline(schedule.closesAt, now)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular">
              {view.status === "ready" ? `${view.responded}/${memberUids.length}명` : "–"} 입력
            </span>
          </span>
        </span>
      </Link>
    </li>
  );
}

/** 패널 자리의 빈 상태 · 공통 틀 */
export function PanelFrame({ children, labelledBy }: { children: ReactNode; labelledBy?: string }) {
  return (
    <div className={styles.panelInner} aria-labelledby={labelledBy}>
      {children}
    </div>
  );
}

