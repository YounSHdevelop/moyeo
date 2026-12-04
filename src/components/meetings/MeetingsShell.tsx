"use client";

// 회의록 (4.4 화면 6, S10): 사이드바 + 회의 목록(280px) + 상세(나머지).
// meetings/layout.tsx가 그린다 — 다른 회의를 골라도 목록은 유지되고 오른쪽 상세(children)만 바뀐다.
import { CalendarClock, CircleAlert, NotebookPen, Plus, RotateCw } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { formatShortDate, formatTime } from "@/domain/date";
import { attendanceSummary, isRecordOnly, nextMeetingTitle, splitMeetings } from "@/domain/meeting";
import type { Meeting, Schedule } from "@/domain/types";
import { useMeetings, useOpenSchedules } from "@/hooks/useMeetings";
import { useNow } from "@/hooks/useNow";
import { displayName, useTeam } from "@/hooks/useTeam";
import { MeetingCreateDialog } from "./MeetingCreateDialog";
import styles from "./Meetings.module.css";

const ICON = { size: 18, strokeWidth: 1.75 } as const;

interface MeetingsContextValue {
  meetings: Meeting[];
  status: "loading" | "ready" | "error";
  hasPendingWrites: boolean;
  openCreate: () => void;
}

const MeetingsContext = createContext<MeetingsContextValue | null>(null);

export function useMeetingsList(): MeetingsContextValue {
  const ctx = useContext(MeetingsContext);
  if (!ctx) throw new Error("useMeetingsList는 회의록 화면(meetings/layout) 안에서만 쓸 수 있어요.");
  return ctx;
}

export function MeetingsShell({ children }: { children: ReactNode }) {
  const { teamId, team, members, memberById } = useTeam();
  const meetings = useMeetings(teamId);
  const schedules = useOpenSchedules(teamId);
  const now = useNow();
  const params = useParams<{ meetingId?: string }>();
  const selectedId = params.meetingId ? decodeURIComponent(params.meetingId) : null;
  const [createOpen, setCreateOpen] = useState(false);
  const openCreate = useCallback(() => setCreateOpen(true), []);

  const { upcoming, past } = useMemo(() => splitMeetings(meetings.data, now), [meetings.data, now]);
  const base = `/teams/${teamId}`;
  const memberUids = useMemo(() => members.map((m) => m.uid), [members]);

  const ctx = useMemo<MeetingsContextValue>(
    () => ({ meetings: meetings.data, status: meetings.status, hasPendingWrites: meetings.hasPendingWrites, openCreate }),
    [meetings.data, meetings.status, meetings.hasPendingWrites, openCreate],
  );

  const pendingSchedules: Schedule[] = schedules.status === "ready" ? schedules.data : [];
  const nothing = meetings.status === "ready" && meetings.data.length === 0 && pendingSchedules.length === 0;

  let list: ReactNode;
  if (meetings.status === "loading") {
    list = (
      <div className={styles.listSkeleton}>
        <Skeleton count={4} />
      </div>
    );
  } else if (meetings.status === "error") {
    list = (
      <div role="alert">
        <EmptyState
          compact
          icon={<CircleAlert {...ICON} />}
          title="회의록을 불러오지 못했어요"
          action={
            <Button variant="secondary" size="sm" icon={<RotateCw size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={meetings.retry}>
              다시 시도
            </Button>
          }
        />
      </div>
    );
  } else if (nothing) {
    list = (
      <EmptyState
        compact
        icon={<NotebookPen {...ICON} />}
        title="아직 회의가 없어요"
        description="일정을 확정하면 회의가 자동으로 만들어져요."
        action={
          <div className={styles.emptyActions}>
            <ButtonLink href={`${base}/schedule`} size="sm" variant="secondary" icon={<CalendarClock size={16} strokeWidth={1.75} aria-hidden="true" />}>
              일정 잡기
            </ButtonLink>
            <Button size="sm" variant="secondary" icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={openCreate}>
              직접 추가
            </Button>
          </div>
        }
      />
    );
  } else {
    const item = (m: Meeting) => (
      <li key={m.id}>
        <Link
          href={`${base}/meetings/${m.id}`}
          className={[styles.listItem, m.id === selectedId ? styles.listItemOn : ""].join(" ")}
          aria-current={m.id === selectedId ? "page" : undefined}
          scroll={false}
        >
          <span className={styles.listTitle}>
            {m.title}
            {isRecordOnly(m) ? <span className={styles.recordOnlyTag}>기록용</span> : null}
          </span>
          <span className={styles.listMeta}>
            {formatShortDate(m.heldAt)} {formatTime(m.heldAt)}
            {m.place ? ` · ${m.place}` : ""}
          </span>
        </Link>
      </li>
    );
    list = (
      <>
        {upcoming.length > 0 || pendingSchedules.length > 0 ? (
          <section aria-labelledby="mt-upcoming">
            <h2 className={styles.listHeading} id="mt-upcoming">
              예정
            </h2>
            <ul className={styles.list}>
              {upcoming.map(item)}
              {pendingSchedules.map((s, i) => (
                <li key={s.id}>
                  <Link href={`${base}/schedule`} className={[styles.listItem, styles.listItemPending].join(" ")}>
                    <span className={styles.listTitle}>{nextMeetingTitle(meetings.data.length + i)}</span>
                    <span className={styles.listMeta}>{s.title}</span>
                    <StatusBadge kind="pending" showIcon={false}>
                      미확정 · 일정 조율 중
                    </StatusBadge>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        {past.length > 0 ? (
          <section aria-labelledby="mt-past">
            <h2 className={styles.listHeading} id="mt-past">
              지난 회의
            </h2>
            <ul className={styles.list}>{past.map(item)}</ul>
          </section>
        ) : null}
        {past.length > 0 ? (
          <section aria-labelledby="mt-summary" className={styles.summary}>
            <h2 className={styles.listHeading} id="mt-summary">
              참석 요약
            </h2>
            <table className={styles.summaryTable}>
              <thead>
                <tr>
                  <th scope="col">회의</th>
                  <th scope="col" className={styles.num}>
                    참석
                  </th>
                  <th scope="col">불참</th>
                </tr>
              </thead>
              <tbody>
                {[...past].reverse().map((m) => {
                  const s = attendanceSummary(m, memberUids);
                  return (
                    <tr key={m.id}>
                      <th scope="row">
                        {m.title.split(" ")[0]} <span className={styles.muted}>{formatShortDate(m.heldAt).split(" ")[0]}</span>
                      </th>
                      <td className={styles.num}>
                        {s.present}/{s.total}
                      </td>
                      <td>{s.absentUids.length ? s.absentUids.map((u) => displayName(memberById(u))).join(" · ") : "—"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ) : null}
      </>
    );
  }

  return (
    <MeetingsContext.Provider value={ctx}>
      <div className={styles.page}>
        <TeamPageTitle page="회의록" />
        <div className={styles.head}>
          <div className={styles.headTitles}>
            <p className={styles.eyebrow}>{team.name}</p>
            <h1>회의록</h1>
          </div>
          <Button icon={<Plus {...ICON} aria-hidden="true" />} onClick={openCreate}>
            회의 추가
          </Button>
        </div>
        <div className={styles.workspace}>
          <nav className={styles.listPane} aria-label="회의 목록">
            {list}
          </nav>
          <div className={styles.detailPane}>{children}</div>
        </div>
        <MeetingCreateDialog open={createOpen} onClose={() => setCreateOpen(false)} nextTitle={nextMeetingTitle(meetings.data.length)} />
      </div>
    </MeetingsContext.Provider>
  );
}
