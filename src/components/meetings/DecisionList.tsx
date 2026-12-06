"use client";

// 결정 사항에서 할 일 만들기 (E4): 한 줄(내용 · 담당 · 마감)마다 "할 일로 만들기".
// 한 번 만든 줄은 "할 일 보기"(중복 생성 방지), 불참자에게 배정하면 자동으로 "수락 대기", 연결된 카드가 보관되면 안내.
import { ArrowRight, Link2, ListChecks, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { dueAtFromDateKey, formatMonthDay } from "@/domain/date";
import { quoted } from "@/domain/josa";
import { DECISIONS_MAX, DECISION_TEXT_MAX, decisionInputSchema, displayAttendance } from "@/domain/meeting";
import { orderAt, groupByStatus } from "@/domain/task";
import type { Decision, Meeting } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useTaskList } from "@/hooks/useTasks";
import { displayName, useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { DecisionError, addDecision, decisionToTask, updateDecision } from "@/services/meetingService";
import { writeErrorHint } from "@/services/taskService";
import styles from "./Meetings.module.css";

export function DecisionList({ meeting }: { meeting: Meeting }) {
  const { teamId, members, memberById } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const tasks = useTaskList(teamId);
  const [adding, setAdding] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [live, setLive] = useState("");
  const base = `/teams/${teamId}`;
  const actor = user ? { teamId, uid: user.uid } : null;

  const toTask = async (d: Decision) => {
    if (!actor || busyId) return;
    setBusyId(d.id);
    try {
      const todo = groupByStatus(tasks.all).todo;
      await decisionToTask(getClientDb(), actor, meeting.id, d.id, { order: orderAt(todo, 0), memberUids: members.map((m) => m.uid) });
      const absent = d.assigneeUid && displayAttendance(meeting, d.assigneeUid) === "absent";
      setLive(`${quoted(d.text, "을/를")} 할 일로 만들었어요.${absent ? " 불참한 사람에게 배정돼 수락을 기다려요." : ""}`);
      toast.success("할 일로 만들었어요.");
    } catch (e) {
      if (e instanceof DecisionError && e.code === "ALREADY_LINKED") toast.info("이미 할 일로 만든 줄이에요.");
      else toast.error(`할 일로 만들지 못했어요. ${writeErrorHint(e)}`);
    } finally {
      setBusyId(null);
    }
  };

  const remove = async (d: Decision) => {
    if (!actor) return;
    try {
      await updateDecision(getClientDb(), actor, meeting.id, d.id, null);
      setLive(`결정 사항 ${quoted(d.text, "을/를")} 지웠어요.`);
    } catch (e) {
      toast.error(e instanceof DecisionError && e.code === "ALREADY_LINKED" ? "할 일로 만든 줄은 지울 수 없어요." : `지우지 못했어요. ${writeErrorHint(e)}`);
    }
  };

  return (
    <section className={styles.section} aria-labelledby="dec-h">
      <div className={styles.sectionHead}>
        <h3 id="dec-h">
          결정 사항 <span className={styles.countLabel}>{meeting.decisions.length}</span>
        </h3>
      </div>
      {meeting.decisions.length === 0 ? (
        <p className={styles.emptyLine}>
          <ListChecks size={16} strokeWidth={1.75} aria-hidden="true" />
          회의에서 정한 일을 적으면 바로 할 일로 만들 수 있어요.
        </p>
      ) : (
        <ol className={styles.decisionList}>
          {meeting.decisions.map((d, i) => {
            const task = d.taskId ? tasks.all.find((t) => t.id === d.taskId) : undefined;
            const assignee = memberById(d.assigneeUid);
            const absentAssignee = d.assigneeUid !== null && displayAttendance(meeting, d.assigneeUid) === "absent";
            return (
              <li key={d.id} className={styles.decision}>
                <span className={styles.decisionNo} aria-hidden="true">
                  {i + 1}
                </span>
                <div className={styles.decisionText}>
                  <span className={styles.strong}>{d.text}</span>
                  <span className={styles.muted}>
                    {d.assigneeUid ? displayName(assignee) : "담당 없음"} · {d.dueAt ? formatMonthDay(d.dueAt) : "마감 없음"}
                  </span>
                  {d.taskId && task?.acceptance === "pending" ? (
                    <span className={styles.badgeLine}>
                      <StatusBadge kind="pending">수락 대기</StatusBadge>
                      {absentAssignee ? <span className={styles.muted}>불참한 사람에게 배정됨</span> : null}
                    </span>
                  ) : null}
                  {task?.archived ? <span className={styles.muted}>연결된 할 일이 보관됐어요.</span> : null}
                </div>
                <div className={styles.decisionActions}>
                  {d.taskId ? (
                    <ButtonLink
                      href={`${base}/tasks/${d.taskId}`}
                      size="sm"
                      variant="secondary"
                      icon={<Link2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                      aria-label={`“${d.text}” 할 일 보기`}
                    >
                      할 일 보기
                    </ButtonLink>
                  ) : (
                    <>
                      <Button size="sm" loading={busyId === d.id} icon={<ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => void toTask(d)}>
                        할 일로 만들기
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        iconOnly
                        aria-label={`결정 사항 “${d.text}” 지우기`}
                        icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                        onClick={() => void remove(d)}
                      />
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {adding ? (
        <DecisionForm
          meeting={meeting}
          onDone={(text) => {
            setAdding(false);
            if (text) setLive(`결정 사항 ${quoted(text, "을/를")} 추가했어요.`);
          }}
        />
      ) : (
        <div>
          <Button
            variant="ghost"
            size="sm"
            icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
            disabled={meeting.decisions.length >= DECISIONS_MAX}
            onClick={() => {
              setAdding(true);
              window.setTimeout(() => document.getElementById("decision-text")?.focus(), 0);
            }}
          >
            {meeting.decisions.length >= DECISIONS_MAX ? `결정 사항은 ${DECISIONS_MAX}개까지예요` : "결정 사항 추가"}
          </Button>
        </div>
      )}
      <p className={styles.hint}>
        만든 할 일은 <Link href={`${base}/tasks`}>역할분담</Link>의 &ldquo;시작 전&rdquo; 열 맨 위에 들어가요. 다른 사람에게 배정하면 그 사람이 수락해야 확정돼요.
      </p>
      <p className="sr-only" aria-live="polite">
        {live}
      </p>
    </section>
  );
}

function DecisionForm({ meeting, onDone }: { meeting: Meeting; onDone: (text: string | null) => void }) {
  const { teamId, members } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const [text, setText] = useState("");
  const [assignee, setAssignee] = useState("");
  const [due, setDue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  return (
    <form
      className={styles.decisionForm}
      noValidate
      onSubmit={async (e) => {
        e.preventDefault();
        if (!user || saving) return;
        const parsed = decisionInputSchema.safeParse({ text, assigneeUid: assignee || null, dueAt: due ? dueAtFromDateKey(due) : null });
        if (!parsed.success) {
          setError(parsed.error.issues[0]?.message ?? "결정 사항을 입력해 주세요.");
          document.getElementById("decision-text")?.focus();
          return;
        }
        setSaving(true);
        try {
          await addDecision(getClientDb(), { teamId, uid: user.uid }, meeting.id, parsed.data);
          onDone(parsed.data.text);
        } catch (err) {
          toast.error(err instanceof DecisionError && err.code === "LIMIT" ? `결정 사항은 ${DECISIONS_MAX}개까지예요.` : `저장하지 못했어요. ${writeErrorHint(err)}`);
        } finally {
          setSaving(false);
        }
      }}
    >
      <TextField id="decision-text" label="무엇을" value={text} maxLength={DECISION_TEXT_MAX} error={error} onChange={(e) => setText(e.target.value)} placeholder="예: 시연 영상 녹화" />
      <div className={styles.formRow2}>
        <div className={styles.fieldBox}>
          <label htmlFor="decision-assignee" className={styles.fieldLabel}>
            누가
          </label>
          <select id="decision-assignee" className={styles.select} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
            <option value="">담당 없음</option>
            {members.map((m) => (
              <option key={m.uid} value={m.uid}>
                {m.nickname}
                {displayAttendance(meeting, m.uid) === "absent" ? " (불참)" : ""}
              </option>
            ))}
          </select>
        </div>
        <TextField label="언제까지" optional type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </div>
      <div className={styles.formFooter}>
        <Button variant="secondary" size="sm" onClick={() => onDone(null)}>
          취소
        </Button>
        <Button type="submit" size="sm" loading={saving}>
          추가
        </Button>
      </div>
    </form>
  );
}
