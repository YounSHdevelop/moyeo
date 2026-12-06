"use client";

// 일정 만들기 (3.2 D1): 제목 · 시작 날짜(7일) · 시간 범위 · 입력 마감(선택). 만들기 + 기록은 서버가 한 묶음으로.
import { useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { DAY, formatDateTime, kstDateKey, kstDateKeyToMs, kstDateKeysFrom } from "@/domain/date";
import { kstDateTimeToMs } from "@/domain/meeting";
import { defaultScheduleClosesAt, defaultScheduleTitle, formatDayHeader, formatHour } from "@/domain/schedule";
import { useAuth } from "@/hooks/useAuth";
import { useOnline } from "@/hooks/useOnline";
import { useTeam } from "@/hooks/useTeam";
import { createSchedule } from "@/services/scheduleService";
import styles from "./NewScheduleForm.module.css";
import { nowMs } from "@/services/serverClock";

const HOURS = Array.from({ length: 25 }, (_, i) => i);

export function NewScheduleForm({ onDone }: { onDone: () => void }) {
  const { teamId } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const online = useOnline();
  const id = useId();
  const [start, setStart] = useState(() => kstDateKey(nowMs() + DAY));
  // 제목은 시작 날짜의 "12월 2주 회의 시간"을 미리 채운다. 직접 고치면 그 뒤로는 날짜를 바꿔도 그대로
  const [typedTitle, setTypedTitle] = useState<string | null>(null);
  const title = typedTitle ?? defaultScheduleTitle(start);
  const [startHour, setStartHour] = useState(9);
  const [endHour, setEndHour] = useState(21);
  // 입력 마감 (비워 두면 max(첫날 전날 23:59, 지금 + 24시간) — 밤에 만들어도 몇 시간 만에 닫히지 않게)
  const [closesInput, setClosesInput] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  const startMs = kstDateKeyToMs(start);
  const days = startMs !== null ? kstDateKeysFrom(startMs, 7) : [];

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const found: Record<string, string> = {};
    const t = title.trim();
    if (!t) found.title = "제목을 적어 주세요.";
    else if (t.length > 40) found.title = "제목은 40자까지 쓸 수 있어요.";
    if (startMs === null) found.start = "시작 날짜를 골라 주세요.";
    if (endHour <= startHour) found.hours = "끝 시각이 시작 시각보다 늦어야 해요.";
    const [cDate, cTime] = closesInput.split("T");
    const customCloses = closesInput ? kstDateTimeToMs(cDate ?? "", cTime ?? "") : null;
    if (closesInput && (customCloses === null || customCloses <= nowMs())) found.closes = "입력 마감은 지금보다 뒤여야 해요.";
    setErrors(found);
    if (Object.keys(found).length || startMs === null || !user) return;
    const closesAt = customCloses ?? defaultScheduleClosesAt(days, nowMs());
    setPending(true);
    try {
      await createSchedule(teamId, user.uid, { title: t, days, startHour, endHour, closesAt });
      toast.success("일정을 만들었어요. 되는 시간을 칠해 주세요.");
      onDone();
    } catch {
      toast.error("일정을 만들지 못했어요");
    } finally {
      setPending(false);
    }
  }

  return (
    <form className={styles.form} onSubmit={submit} noValidate>
      <TextField
        label="제목"
        value={title}
        maxLength={40}
        showCount
        error={errors.title}
        onChange={(e) => setTypedTitle(e.target.value)}
      />
      <TextField
        label="시작 날짜"
        type="date"
        value={start}
        help={days.length === 7 ? `${formatDayHeader(days[0])}~${formatDayHeader(days[6])} · 7일` : undefined}
        error={errors.start}
        onChange={(e) => setStart(e.target.value)}
      />
      <fieldset className={styles.hours} aria-describedby={errors.hours ? `${id}-herr` : undefined}>
        <legend className={styles.label}>시간 범위</legend>
        <div className={styles.hourRow}>
          <label className="sr-only" htmlFor={`${id}-s`}>
            시작 시각
          </label>
          <select id={`${id}-s`} className={styles.select} value={startHour} onChange={(e) => setStartHour(Number(e.target.value))}>
            {HOURS.slice(0, 24).map((h) => (
              <option key={h} value={h}>
                {formatHour(h)}
              </option>
            ))}
          </select>
          <span aria-hidden="true">~</span>
          <label className="sr-only" htmlFor={`${id}-e`}>
            끝 시각
          </label>
          <select id={`${id}-e`} className={styles.select} value={endHour} onChange={(e) => setEndHour(Number(e.target.value))}>
            {HOURS.slice(1).map((h) => (
              <option key={h} value={h}>
                {formatHour(h)}
              </option>
            ))}
          </select>
        </div>
        {errors.hours ? (
          <p id={`${id}-herr`} className={styles.error} role="alert">
            {errors.hours}
          </p>
        ) : null}
      </fieldset>
      <TextField
        label="입력 마감"
        type="datetime-local"
        optional
        value={closesInput}
        help={`비워 두면 ${formatDateTime(defaultScheduleClosesAt(days, nowMs()))}에 마감돼요.`}
        error={errors.closes}
        onChange={(e) => setClosesInput(e.target.value)}
      />
      <div className={styles.footer}>
        <Button variant="secondary" onClick={onDone}>
          취소
        </Button>
        <Button type="submit" loading={pending} disabled={!online}>
          일정 만들기
        </Button>
      </div>
    </form>
  );
}
