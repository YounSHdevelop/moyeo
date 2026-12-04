"use client";

// 회의록 상세 (4.4 화면 6 오른쪽): 일시 · 장소 · 참석 체크 · 메모 · 결정 사항 → 할 일
import { CircleAlert, Clock, Lock, LockOpen, MapPin, Pencil } from "lucide-react";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { formatDate, formatShortDateTime, formatTime, kstDateKey } from "@/domain/date";
import { MEETING_TITLE_MAX, PLACE_MAX, attendanceSummary, meetingPhase, parseMeetingForm, personalLockAt, type MeetingFormInput } from "@/domain/meeting";
import type { Meeting } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { editMeeting, setAttendance } from "@/services/meetingService";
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
  return (
    <div className={styles.detailEmpty}>
      <EmptyState compact title="왼쪽에서 회의를 고르면 회의록이 보여요" description="참석 · 메모 · 결정 사항을 한곳에서 볼 수 있어요." />
    </div>
  );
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
    return (
      <div className={styles.detailEmpty}>
        <EmptyState compact icon={<CircleAlert size={20} strokeWidth={1.75} />} title="지워졌거나 없는 회의예요" description="왼쪽 목록에서 회의를 골라 주세요." />
      </div>
    );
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
              {meeting.endAt ? ` ~ ${formatTime(meeting.endAt)}` : ""}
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

/* ── 참석 체크 (E2) ───────────────────────────────────── */

function Attendance({ meeting, now }: { meeting: Meeting; now: number }) {
  const { teamId, members, memberById } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const phase = meetingPhase(meeting, now);
  const memberUids = members.map((m) => m.uid);
  const summary = attendanceSummary(meeting, memberUids);
  // 지금 팀원 + 기록에 남은 사람(나간 사람)
  const uids = Array.from(new Set([...memberUids, ...Object.keys(meeting.attendance)]));
  const [live, setLive] = useState("");

  const mark = (uid: string, value: "present" | "absent") => {
    if (!user || meeting.attendance[uid] === value) return;
    const name = memberById(uid)?.nickname ?? "";
    setLive(`${name}님을 ${value === "present" ? "참석" : "불참"}으로 표시했어요.`);
    setAttendance(getClientDb(), { teamId, uid: user.uid }, meeting, uid, value).catch((e: unknown) => {
      toast.error(`참석을 저장하지 못했어요. 원래대로 되돌렸어요. ${writeErrorHint(e)}`);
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
        {phase === "locked" ? (
          <StatusBadge kind="neutral" showIcon={false}>
            <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
            참석 기록 잠김 · {formatShortDateTime(meeting.attendanceLockAt)}
          </StatusBadge>
        ) : phase === "open" ? (
          <StatusBadge kind="info" showIcon={false}>
            <LockOpen size={14} strokeWidth={1.75} aria-hidden="true" />
            {formatShortDateTime(meeting.attendanceLockAt)}까지 고칠 수 있어요
          </StatusBadge>
        ) : (
          <StatusBadge kind="neutral" showIcon={false}>
            예정 · 시작하면 체크할 수 있어요
          </StatusBadge>
        )}
      </div>
      <ul className={styles.attendanceList}>
        {uids.map((uid) => {
          const m = memberById(uid);
          const value = meeting.attendance[uid];
          const name = m?.nickname ?? "탈퇴한 사용자";
          // 남이 바꾼 내 참석은 잠긴 뒤에도 12시간 동안 내가 고칠 수 있다 (보안 리뷰 C1, 서버가 같은 규칙으로 확인)
          const editable =
            memberUids.includes(uid) && (phase === "open" || (phase === "locked" && uid === user?.uid && now < personalLockAt(meeting, uid)));
          return (
            <li key={uid} className={styles.attendanceRow}>
              <span className={styles.person}>
                {m ? <Avatar name={m.nickname} colorIndex={m.colorIndex} size={24} inactive={m.status !== "active"} /> : null}
                <span className={styles.strong}>{name}</span>
                {uid === user?.uid ? <span className={styles.muted}>(나)</span> : null}
              </span>
              {editable ? (
                <div className={styles.segmented} role="radiogroup" aria-label={`${name} 참석 여부`}>
                  {(["present", "absent"] as const).map((v) => (
                    <label key={v} className={[styles.segment, value === v ? (v === "present" ? styles.segmentOn : styles.segmentAbsent) : ""].join(" ")}>
                      <input type="radio" name={`att-${meeting.id}-${uid}`} className={styles.segmentInput} checked={value === v} onChange={() => mark(uid, v)} />
                      {v === "present" ? "참석" : "불참"}
                    </label>
                  ))}
                </div>
              ) : (
                <span className={value === "absent" ? styles.absentText : value === "present" ? styles.presentText : styles.muted}>
                  {value === "present" ? "참석" : value === "absent" ? "불참" : phase === "upcoming" ? "—" : "표시 안 함"}
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className={styles.hint}>
        {phase === "upcoming"
          ? `회의가 시작되는 ${formatShortDateTime(meeting.heldAt)}부터 24시간 동안 참석을 체크할 수 있어요.`
          : phase === "open"
            ? "본인 표시가 잘못됐으면 잠기기 전에 직접 고칠 수 있어요. 고칠 때마다 기록에 남아요."
            : user && now < personalLockAt(meeting, user.uid)
              ? `다른 팀원이 바꾼 내 참석은 ${formatShortDateTime(personalLockAt(meeting, user.uid))}까지 직접 고칠 수 있어요.`
              : "잠긴 참석 기록은 누구도 고칠 수 없어요."}
      </p>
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
      {started ? <p className={styles.hint}>이미 시작한 회의라 날짜 · 시작 시각은 바꿀 수 없어요(참석 기록 보호).</p> : null}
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
