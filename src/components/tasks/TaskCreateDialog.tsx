"use client";

// 할 일 만들기 (C1): 제목 1~60 · 설명 0~1000 · 담당(없음 가능) · 마감(선택).
// 양식 상태는 taskFormReducer(useReducer, 6.7) — 제목이 비면 칸 아래 오류 + 화면 읽기 프로그램 알림,
// 마감이 과거면 "이미 지난 날짜예요. 그래도 저장할까요?" 확인.
import { CircleAlert } from "lucide-react";
import { useEffect, useReducer } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { TextField } from "@/components/ui/TextField";
import { dueAtFromDateKey, kstDateKey } from "@/domain/date";
import { DESCRIPTION_MAX, TASK_LIMIT, TITLE_MAX, initialTaskForm, orderAt, taskFormReducer, taskFormVerdict } from "@/domain/task";
import { useTeam } from "@/hooks/useTeam";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";
import { nowMs } from "@/services/serverClock";

export interface TaskCreateDialogProps {
  open: boolean;
  initialTitle: string;
  onClose: () => void;
  onCreated: (taskId: string, title: string) => void;
}

export function TaskCreateDialog({ open, initialTitle, onClose, onCreated }: TaskCreateDialogProps) {
  return (
    <Dialog open={open} onClose={onClose} title="할 일 추가" description="담당자를 남으로 정하면 그 사람이 수락해야 확정돼요.">
      {/* 열 때마다 새 양식 (Dialog는 열렸을 때만 내용을 그린다) */}
      <TaskCreateForm initialTitle={initialTitle} onClose={onClose} onCreated={onCreated} />
    </Dialog>
  );
}

function TaskCreateForm({ initialTitle, onClose, onCreated }: Omit<TaskCreateDialogProps, "open">) {
  const { members } = useTeam();
  const { tasks, actions } = useTasksBoard();
  const [state, dispatch] = useReducer(taskFormReducer, initialTitle, (title) => initialTaskForm({ title }));

  useEffect(() => {
    if (state.askPastDue) document.getElementById("new-task-confirm")?.focus();
  }, [state.askPastDue]);

  const full = tasks.all.length >= TASK_LIMIT;

  const save = () => {
    if (!actions.uid || full) return;
    const r = actions.create({
      title: state.title,
      description: state.description,
      assigneeUid: state.assigneeUid || null,
      dueAt: state.dueDate ? dueAtFromDateKey(state.dueDate) : null,
      order: orderAt(tasks.byStatus.todo, 0),
    });
    if (r) onCreated(r.id, state.title.trim());
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const todayKey = kstDateKey(nowMs());
    const verdict = taskFormVerdict(state, todayKey);
    dispatch({ type: "VALIDATE", todayKey });
    if (verdict === "invalid") {
      document.getElementById("new-task-title")?.focus();
      return;
    }
    if (verdict === "ok") save();
  };

  return (
      <form className={styles.form} onSubmit={submit} noValidate>
        {full ? (
          <p className={styles.formError} role="alert">
            <CircleAlert size={16} strokeWidth={1.75} aria-hidden="true" />한 팀에 할 일은 {TASK_LIMIT}개까지예요. 다 끝난 일을 보관해 주세요.
          </p>
        ) : null}
        <TextField
          id="new-task-title"
          label="제목"
          value={state.title}
          maxLength={TITLE_MAX}
          showCount
          autoComplete="off"
          error={state.errors.title}
          onChange={(e) => dispatch({ type: "SET_FIELD", field: "title", value: e.target.value })}
        />
        <TextField
          multiline
          label="설명"
          optional
          rows={3}
          value={state.description}
          maxLength={DESCRIPTION_MAX}
          showCount
          error={state.errors.description}
          onChange={(e) => dispatch({ type: "SET_FIELD", field: "description", value: e.target.value })}
        />
        <div className={styles.formRow}>
          <div className={styles.fieldBox}>
            <label htmlFor="new-task-assignee" className={styles.fieldLabel}>
              담당
            </label>
            <select
              id="new-task-assignee"
              className={styles.select}
              value={state.assigneeUid}
              onChange={(e) => dispatch({ type: "SET_FIELD", field: "assigneeUid", value: e.target.value })}
            >
              <option value="">담당 없음</option>
              {members.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.uid === actions.uid ? `${m.nickname} (나)` : m.nickname}
                </option>
              ))}
            </select>
          </div>
          <div className={styles.fieldBox}>
            <label htmlFor="new-task-due" className={styles.fieldLabel}>
              마감 <span className={styles.optionalMark}>(선택)</span>
            </label>
            <input
              id="new-task-due"
              type="date"
              className={styles.select}
              value={state.dueDate}
              onChange={(e) => dispatch({ type: "SET_FIELD", field: "dueDate", value: e.target.value })}
            />
          </div>
        </div>
        {state.assigneeUid && state.assigneeUid !== actions.uid ? (
          <p className={styles.formHint}>배정받은 사람이 수락하기 전까지 &quot;수락 대기&quot;로 보여요.</p>
        ) : null}
        {state.askPastDue ? (
          <div className={styles.confirmBox} role="alert">
            <p>이미 지난 날짜예요. 그래도 저장할까요?</p>
            <p className={styles.formHint}>기록을 맞추려는 거라면 저장해도 돼요. 지난 마감은 경고 근거로 쓰이지 않아요.</p>
            <div className={styles.confirmActions}>
              <Button
                id="new-task-confirm"
                size="sm"
                onClick={() => {
                  dispatch({ type: "CONFIRM_PAST_DUE" });
                  save();
                }}
              >
                그래도 저장
              </Button>
              <Button size="sm" variant="secondary" onClick={() => dispatch({ type: "CANCEL_PAST_DUE" })}>
                날짜 고치기
              </Button>
            </div>
          </div>
        ) : null}
        <div className={styles.formFooter}>
          <Button variant="secondary" onClick={onClose}>
            취소
          </Button>
          <Button type="submit" disabled={full}>
            만들기
          </Button>
        </div>
      </form>
  );
}
