"use client";

// 회의 만들기 (E1): 제목 · 일시 · 장소. 미래 회의는 "예정"이 되고, 참석 체크는 시작 시각부터 가능해요.
import { FileClock } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { MoreRules } from "@/components/ui/MoreRules";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { kstDateKey } from "@/domain/date";
import { BACKDATE_TOLERANCE_MS, MEETING_TITLE_MAX, PLACE_MAX, kstDateTimeToMs, parseMeetingForm, type MeetingFormInput } from "@/domain/meeting";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { createMeeting } from "@/services/meetingService";
import { writeErrorHint } from "@/services/taskService";
import styles from "./Meetings.module.css";
import { nowMs } from "@/services/serverClock";

type Errors = Partial<Record<keyof MeetingFormInput, string>>;

export function MeetingCreateDialog({ open, onClose, nextTitle }: { open: boolean; onClose: () => void; nextTitle: string }) {
  return (
    <Dialog open={open} onClose={onClose} title="회의 만들기" description="이미 정한 회의라면 여기서 만들어 주세요.">
      {/* 열 때마다 새 양식 (Dialog는 열렸을 때만 내용을 그린다) */}
      <MeetingCreateForm onClose={onClose} nextTitle={nextTitle} />
    </Dialog>
  );
}

function MeetingCreateForm({ onClose, nextTitle }: { onClose: () => void; nextTitle: string }) {
  const { teamId } = useTeam();
  const { user } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [form, setForm] = useState<MeetingFormInput>(() => ({ title: nextTitle, date: kstDateKey(nowMs()), startTime: "16:00", endTime: "17:00", place: "" }));
  const [errors, setErrors] = useState<Errors>({});

  // 1시간 넘게 지난 시각이면 "기록용" 회의가 된다 (2차 검수 N5 — 서버가 backdated로 표시)
  const startAt = kstDateTimeToMs(form.date, form.startTime);
  const backdated = startAt !== null && startAt < nowMs() - BACKDATE_TOLERANCE_MS;

  const set = (k: keyof MeetingFormInput) => (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const r = parseMeetingForm(form);
    if (!r.ok) {
      setErrors(r.errors);
      const first = (["title", "date", "startTime", "endTime", "place"] as const).find((k) => r.errors[k]);
      if (first) document.getElementById(`new-meeting-${first}`)?.focus();
      return;
    }
    const { id, committed } = createMeeting(getClientDb(), { teamId, uid: user.uid }, r.value);
    committed.catch((err: unknown) => toast.error(`저장하지 못했어요. ${writeErrorHint(err)}`));
    onClose();
    toast.success("회의를 만들었어요.");
    router.push(`/teams/${teamId}/meetings/${id}`, { scroll: false });
  };

  return (
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField id="new-meeting-title" label="제목" value={form.title} maxLength={MEETING_TITLE_MAX} showCount error={errors.title} onChange={set("title")} />
        <div className={styles.formRow3}>
          <TextField id="new-meeting-date" label="날짜" type="date" value={form.date} error={errors.date} onChange={set("date")} />
          <TextField id="new-meeting-startTime" label="시작" type="time" value={form.startTime} error={errors.startTime} onChange={set("startTime")} />
          <TextField id="new-meeting-endTime" label="끝" optional type="time" value={form.endTime} error={errors.endTime} onChange={set("endTime")} />
        </div>
        <TextField id="new-meeting-place" label="장소" optional value={form.place} maxLength={PLACE_MAX} error={errors.place} onChange={set("place")} placeholder="예: 중앙도서관 스터디룸 3" />
        {backdated ? (
          <p className={styles.warnHint} role="status">
            <FileClock size={16} strokeWidth={1.75} aria-hidden="true" />
            지난 회의는 기록용으로만 남아요.
          </p>
        ) : null}
        <p className={styles.hint}>참석은 시작 30분 전부터 각자 표시해요.</p>
        <MoreRules>
          <p>일정 화면에서 시간을 확정하면 회의가 자동으로 만들어져요.</p>
          <p>참석은 시작 24시간 뒤까지 표시할 수 있고, 그 뒤에는 기록이 고정돼요.</p>
          <p>1시간 넘게 지난 시각으로 만든 회의는 기록용이에요. 회의록과 참석은 남지만 경고 근거로는 쓰이지 않아요.</p>
        </MoreRules>
        <div className={styles.formFooter}>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit">회의 만들기</Button>
        </div>
      </form>
  );
}
