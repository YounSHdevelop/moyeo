"use client";

// 회의록 상세 (4.4 화면 6 오른쪽): 일시 · 장소 · 참석 체크 · 메모 · 결정 사항 → 할 일
import { Clock, FileClock, Lock, LockOpen, MapPin, Pencil, Scale } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { EmptyPanel } from "@/components/ui/EmptyPanel";
import { MoreRules } from "@/components/ui/MoreRules";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { formatDate, formatShortDateTime, formatTime, kstDateKey } from "@/domain/date";
import {
  ABSENCE_CONFIRMERS,
  MEETING_TITLE_MAX,
  PLACE_MAX,
  SELF_MARK_LEAD_MS,
  absenceConfirmedBy,
  absenceConfirmers,
  absenceState,
  attendanceSummary,
  canConfirmAbsence,
  canSelfMark,
  displayAttendance,
  isRecordOnly,
  meetingPhase,
  parseMeetingForm,
  personalLockAt,
  selfMark,
  type MeetingFormInput,
} from "@/domain/meeting";
import type { Meeting } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { editMeeting, setAttendance, withdrawAbsenceConfirm } from "@/services/meetingService";
import { writeErrorHint } from "@/services/taskService";
import { DecisionList } from "./DecisionList";
import { useMeetingsList } from "./MeetingsShell";
import { NotesEditor } from "./NotesEditor";
import styles from "./Meetings.module.css";
import { nowMs } from "@/services/serverClock";

/** 회의를 고르지 않았을 때 (meetings/page.tsx) */
export function MeetingDetailEmpty() {
  const { meetings, status } = useMeetingsList();
  if (status !== "ready" || meetings.length === 0) return null;
  return <EmptyPanel>회의를 고르면 회의록이 보여요</EmptyPanel>;
}

export function MeetingDetail() {
  const params = useParams<{ meetingId: string }>();
  const meetingId = decodeURIComponent(params.meetingId);
  const { meetings, status } = useMeetingsList();
  const meeting = meetings.find((m) => m.id === meetingId);

  if (status === "loading") {
    return (
      <div className={styles.detail} aria-busy="true">
        <Skeleton count={3} width="60%" />
        <Skeleton variant="card" height={120} />
        <Skeleton variant="card" height={160} />
      </div>
    );
  }
  if (status === "error") return null; // 목록 쪽에서 다시 시도를 보여 준다
  if (!meeting) {
    return <EmptyPanel>지워졌거나 없는 회의예요</EmptyPanel>;
  }
  return <MeetingView key={meeting.id} meeting={meeting} />;
}

function MeetingView({ meeting }: { meeting: Meeting }) {
  const now = useNow(30_000);
  const [editing, setEditing] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  return (
    <article className={styles.detail} aria-labelledby="meeting-title">
      {editing ? (
        <MeetingEditForm meeting={meeting} now={now} onDone={() => setEditing(false)} />
      ) : (
        <header className={styles.detailHead}>
          <div className={styles.detailTitles}>
            <h2 id="meeting-title" ref={headingRef} tabIndex={-1} className={styles.detailTitle}>
              {meeting.title}
            </h2>
            <p className={styles.detailMeta}>
              <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
              {formatDate(meeting.heldAt)} {formatTime(meeting.heldAt)}
              {meeting.endAt ? `~${formatTime(meeting.endAt)}` : ""}
            </p>
            {meeting.place ? (
              <p className={styles.detailMeta}>
                <MapPin size={16} strokeWidth={1.75} aria-hidden="true" />
                {meeting.place}
              </p>
            ) : null}
          </div>
          <Button variant="ghost" size="sm" icon={<Pencil size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setEditing(true)}>
            고치기
          </Button>
        </header>
      )}
      <Attendance meeting={meeting} now={now} />
      <NotesEditor meeting={meeting} />
      <DecisionList meeting={meeting} />
    </article>
  );
}

/* ── 참석 체크 (E2 · 2차 검수 N2 · N5 · U2 · U4) ─────────
 * 참석은 각자 본인이 표시한다(시작 30분 전 ~ 잠금). 남에게는 "불참 확인"만 할 수 있고, 불참이 경고 근거가 되려면
 * 본인 외 참석자 2명 이상이 확인해야 한다. 누가 표시 · 확인했는지 화면에 보인다. */

function Attendance({ meeting, now }: { meeting: Meeting; now: number }) {
  const { teamId, members, memberById } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const myUid = user?.uid ?? null;
  const phase = meetingPhase(meeting, now);
  const memberUids = members.map((m) => m.uid);
  const summary = attendanceSummary(meeting, memberUids);
  const recordOnly = isRecordOnly(meeting);
  // 나를 맨 앞에, 그다음 지금 팀원 + 기록에 남은 사람(나간 사람)
  const all = Array.from(new Set([...memberUids, ...Object.keys(meeting.attendance), ...Object.keys(meeting.absenceConfirms ?? {})]));
  const uids = myUid && all.includes(myUid) ? [myUid, ...all.filter((u) => u !== myUid)] : all;
  const [live, setLive] = useState("");
  const nameOf = (uid: string) => memberById(uid)?.nickname ?? "탈퇴한 사용자";
  const iAmPresent = myUid !== null && selfMark(meeting, myUid) === "present";
  const confirmOpen = canConfirmAbsence(meeting, now);

  const markSelf = (value: "present" | "absent") => {
    if (!user || selfMark(meeting, user.uid) === value) return;
    setLive(`내 참석을 ${value === "present" ? "참석" : "불참"}으로 표시했어요.`);
    setAttendance(getClientDb(), { teamId, uid: user.uid }, meeting, user.uid, value).catch((e: unknown) => {
      toast.error(`참석을 저장하지 못했어요. ${writeErrorHint(e)}`);
    });
  };
  const confirmAbsent = (uid: string) => {
    if (!user) return;
    setLive(`${nameOf(uid)}님 불참을 확인했어요. ${nameOf(uid)}님에게 알림이 가요.`);
    setAttendance(getClientDb(), { teamId, uid: user.uid }, meeting, uid, "absent").catch((e: unknown) => {
      toast.error(`불참 확인을 저장하지 못했어요. ${writeErrorHint(e)}`);
    });
  };
  const unconfirm = (uid: string) => {
    if (!user) return;
    setLive(`${nameOf(uid)}님 불참 확인을 거뒀어요.`);
    withdrawAbsenceConfirm(getClientDb(), { teamId, uid: user.uid }, meeting, uid).catch((e: unknown) => {
      toast.error(`불참 확인을 거두지 못했어요. ${writeErrorHint(e)}`);
    });
  };

  return (
    <section className={styles.section} aria-labelledby="att-h">
      <div className={styles.sectionHead}>
        <h3 id="att-h">
          참석{" "}
          <span className={styles.countLabel}>
            {summary.present}/{summary.total}
          </span>
        </h3>
        <div className={styles.badgeRow}>
          {recordOnly ? (
            <StatusBadge kind="neutral" showIcon={false}>
              <FileClock size={14} strokeWidth={1.75} aria-hidden="true" />
              기록용
            </StatusBadge>
          ) : null}
          {phase === "locked" ? (
            <>
              <span className={styles.muted}>회의 24시간 뒤에는 바꿀 수 없어요</span>
              <StatusBadge kind="neutral" showIcon={false}>
                <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
                참석 기록 고정됨
              </StatusBadge>
            </>
          ) : phase === "open" ? (
            <StatusBadge kind="info" showIcon={false}>
              <LockOpen size={14} strokeWidth={1.75} aria-hidden="true" />
              {formatShortDateTime(meeting.attendanceLockAt)}까지 표시할 수 있어요
            </StatusBadge>
          ) : (
            <StatusBadge kind="neutral" showIcon={false}>
              예정
            </StatusBadge>
          )}
        </div>
      </div>
      {recordOnly ? (
        <p className={styles.hint}>지난 시각으로 만든 회의라 경고 근거로는 쓰이지 않아요.</p>
      ) : null}
      <ul className={styles.attendanceList}>
        {uids.map((uid) => {
          const m = memberById(uid);
          const name = nameOf(uid);
          const mine = uid === myUid;
          const own = selfMark(meeting, uid);
          const state = absenceState(meeting, uid);
          const confirmers = absenceConfirmedBy(meeting, uid);
          const counted = absenceConfirmers(meeting, uid).length;
          const iConfirmed = myUid !== null && confirmers.includes(myUid);
          const isMember = memberUids.includes(uid);
          const shown = displayAttendance(meeting, uid);
          return (
            <li key={uid} className={[styles.attendanceRow, styles.attendanceRowStack].join(" ")}>
              <div className={styles.attendanceTop}>
                <span className={styles.person}>
                  {m ? <Avatar name={m.nickname} colorIndex={m.colorIndex} size={24} inactive={m.status !== "active"} /> : null}
                  <span className={styles.strong}>{name}</span>
                  {mine ? <span className={styles.muted}>(나)</span> : null}
                </span>
                {mine && isMember && canSelfMark(meeting, uid, now) ? (
                  <div className={styles.segmented} role="radiogroup" aria-label="내 참석 여부">
                    {(["present", "absent"] as const).map((v) => (
                      <label key={v} className={[styles.segment, own === v ? (v === "present" ? styles.segmentOn : styles.segmentAbsent) : ""].join(" ")}>
                        <input type="radio" name={`att-${meeting.id}-me`} className={styles.segmentInput} checked={own === v} onChange={() => markSelf(v)} />
                        {v === "present" ? "참석" : "불참"}
                      </label>
                    ))}
                  </div>
                ) : (
                  <span className={shown === "absent" ? styles.absentText : shown === "present" ? styles.presentText : styles.muted}>
                    {shown === "present" ? "참석" : shown === "absent" ? "불참" : phase === "upcoming" ? "표시 전" : "표시 안 함"}
                  </span>
                )}
              </div>
              <div className={styles.attendanceMeta}>
                {own ? <span className={styles.muted}>직접 체크함</span> : null}
                {!own && meeting.attendanceMarks === undefined && meeting.attendance[uid] ? <span className={styles.muted}>예전 기록</span> : null}
                {state === "disputed" ? (
                  <StatusBadge kind="soon" showIcon={false}>
                    <Scale size={14} strokeWidth={1.75} aria-hidden="true" />
                    서로 달라 근거에서 뺌
                  </StatusBadge>
                ) : null}
                {confirmers.length > 0 ? (
                  <span className={styles.muted}>
                    불참 확인 {counted}/{ABSENCE_CONFIRMERS}명 ({confirmers.map(nameOf).join(", ")})
                    {confirmers.length > counted ? ` · 참석 표시 전인 ${confirmers.length - counted}명은 세지 않아요` : ""}
                    {counted < ABSENCE_CONFIRMERS ? ` · 참석한 팀원 ${ABSENCE_CONFIRMERS}명이 확인하면 불참으로 남아요` : ""}
                  </span>
                ) : null}
                {!mine && isMember && confirmOpen && myUid ? (
                  iConfirmed ? (
                    <Button size="sm" variant="ghost" onClick={() => unconfirm(uid)}>
                      확인 거두기
                    </Button>
                  ) : own !== "present" || state !== "present" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={!iAmPresent}
                      aria-describedby={!iAmPresent ? "att-present-first" : undefined}
                      onClick={() => confirmAbsent(uid)}
                    >
                      불참 확인
                    </Button>
                  ) : null
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {confirmOpen && myUid && !iAmPresent ? (
        <p id="att-present-first" className={styles.hint}>
          다른 팀원의 불참을 확인하려면 먼저 내 참석을 &ldquo;참석&rdquo;으로 표시해 주세요.
        </p>
      ) : null}
      {phase === "upcoming" ? (
        <p className={styles.hint}>{formatShortDateTime(meeting.heldAt - SELF_MARK_LEAD_MS)}부터 내 참석을 표시할 수 있어요.</p>
      ) : phase === "open" ? (
        <>
          <p className={styles.hint}>
            참석은 본인이 직접 표시해요. 안 온 사람은 {ABSENCE_CONFIRMERS}명이 &ldquo;불참 확인&rdquo;을 눌러야 불참으로 남아요.
          </p>
          <MoreRules>
            <p>불참 확인은 내 참석을 &ldquo;참석&rdquo;으로 표시한 사람만 할 수 있어요.</p>
            <p>불참 확인을 받은 사람에게는 알림이 가요.</p>
            <p>회의 시작 24시간 뒤에는 참석 기록이 고정돼요.</p>
          </MoreRules>
        </>
      ) : myUid && now < personalLockAt(meeting, myUid) ? (
        <p className={styles.hint}>
          다른 팀원이 내 불참을 확인해서 {formatShortDateTime(personalLockAt(meeting, myUid))}까지 직접 참석을 표시할 수 있어요.
        </p>
      ) : null}
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </section>
  );
}

/* ── 일시 · 장소 고치기 ──────────────────────────────── */

function MeetingEditForm({ meeting, now, onDone }: { meeting: Meeting; now: number; onDone: () => void }) {
  const { teamId } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const started = now >= meeting.heldAt;
  const [form, setForm] = useState<MeetingFormInput>({
    title: meeting.title,
    date: kstDateKey(meeting.heldAt),
    startTime: formatTime(meeting.heldAt),
    endTime: meeting.endAt ? formatTime(meeting.endAt) : "",
    place: meeting.place,
  });
  const [errors, setErrors] = useState<Partial<Record<keyof MeetingFormInput, string>>>({});
  const set = (k: keyof MeetingFormInput) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!user) return;
        const r = parseMeetingForm(form);
        if (!r.ok) {
          setErrors(r.errors);
          return;
        }
        if (!started && r.value.heldAt !== meeting.heldAt && r.value.heldAt <= nowMs()) {
          setErrors({ startTime: "시각은 지금보다 뒤로만 옮길 수 있어요." });
          return;
        }
        const input = { ...r.value, heldAt: started ? meeting.heldAt : r.value.heldAt };
        editMeeting(getClientDb(), { teamId, uid: user.uid }, meeting, input).catch((err: unknown) => toast.error(`저장하지 못했어요. ${writeErrorHint(err)}`));
        onDone();
      }}
    >
      <TextField id="edit-meeting-title" label="제목" value={form.title} maxLength={MEETING_TITLE_MAX} showCount error={errors.title} onChange={set("title")} />
      <div className={styles.formRow3}>
        <TextField label="날짜" type="date" value={form.date} error={errors.date} onChange={set("date")} disabled={started} />
        <TextField label="시작" type="time" value={form.startTime} error={errors.startTime} onChange={set("startTime")} disabled={started} />
        <TextField label="끝" optional type="time" value={form.endTime} error={errors.endTime} onChange={set("endTime")} />
      </div>
      {started ? <p className={styles.hint}>이미 시작한 회의라 날짜와 시작 시각은 바꿀 수 없어요.</p> : null}
      <TextField label="장소" optional value={form.place} maxLength={PLACE_MAX} error={errors.place} onChange={set("place")} />
      <div className={styles.formFooter}>
        <Button variant="secondary" size="sm" onClick={onDone}>
          취소
        </Button>
        <Button type="submit" size="sm">
          저장
        </Button>
      </div>
    </form>
  );
}
