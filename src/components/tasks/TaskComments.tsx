"use client";

// 의견 (C7): 1~1000자. 내 의견만 고치기 · 지우기(지우면 "삭제된 의견이에요" 자리 표시).
// 쓰던 글은 브라우저에 임시 저장(새로고침해도 남음), 전송 실패 시 입력칸에 그대로 되돌린다, 전송 중 버튼 잠금.
import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { formatRelativeDateTime } from "@/domain/date";
import { COMMENT_MAX, commentBodyField } from "@/domain/task";
import type { Task, TaskComment } from "@/domain/types";
import { useLocalDraft } from "@/hooks/useLocalDraft";
import { useNow } from "@/hooks/useNow";
import { useComments } from "@/hooks/useTasks";
import { displayName, useTeam } from "@/hooks/useTeam";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";

export function TaskComments({ task, disabled }: { task: Task; disabled: boolean }) {
  const { teamId, memberById } = useTeam();
  const { actions, announce } = useTasksBoard();
  const comments = useComments(teamId, task.id);
  const now = useNow();
  const [draft, setDraft, clearDraft] = useLocalDraft(`moyeo:comment:${teamId}:${task.id}`, 300);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  const submit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (sending) return;
    const parsed = commentBodyField.safeParse(draft);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "의견을 입력해 주세요.");
      document.getElementById("comment-input")?.focus();
      return;
    }
    setError(null);
    const text = draft;
    setSending(true);
    clearDraft(); // 화면에는 바로 올라간다(저장 중) — 실패하면 되돌린다
    const ok = await actions.addComment(task, parsed.data);
    setSending(false);
    if (ok) announce("의견을 남겼어요.");
    else setDraft(text);
  };

  return (
    <section className={styles.section} aria-labelledby="task-comments-h">
      <div className={styles.sectionHead}>
        <h3 id="task-comments-h">
          의견 <span className={styles.countLabel}>{task.commentCount}</span>
        </h3>
      </div>
      {comments.status === "loading" ? (
        <p className={styles.muted}>의견을 불러오는 중이에요.</p>
      ) : comments.status === "error" ? (
        <p className={styles.fieldError}>
          의견을 불러오지 못했어요.{" "}
          <button type="button" className={styles.linkButton} onClick={comments.retry}>
            다시 시도
          </button>
        </p>
      ) : comments.data.length === 0 ? (
        <p className={styles.muted}>아직 의견이 없어요. 첫 의견을 남겨 보세요.</p>
      ) : (
        <ul className={styles.commentList}>
          {comments.data.map((c) => (
            <CommentItem key={c.id} task={task} comment={c} mine={c.authorUid === actions.uid} now={now} author={memberById(c.authorUid)} disabled={disabled} />
          ))}
        </ul>
      )}

      {!disabled ? (
        <form className={styles.subForm} onSubmit={submit} noValidate>
          <TextField
            id="comment-input"
            multiline
            rows={2}
            label="의견 쓰기"
            value={draft}
            maxLength={COMMENT_MAX}
            showCount={draft.length > COMMENT_MAX - 100}
            error={error}
            help="Ctrl + Enter로 바로 등록할 수 있어요."
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void submit();
              }
            }}
          />
          <div className={styles.formFooter}>
            <Button type="submit" size="sm" loading={sending}>
              등록
            </Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}

function CommentItem({
  task,
  comment,
  mine,
  now,
  author,
  disabled,
}: {
  task: Task;
  comment: TaskComment;
  mine: boolean;
  now: number;
  author: ReturnType<ReturnType<typeof useTeam>["memberById"]>;
  disabled: boolean;
}) {
  const { actions, announce } = useTasksBoard();
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(comment.body);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const name = displayName(author);

  if (comment.deleted) {
    return (
      <li className={[styles.comment, styles.commentDeleted].join(" ")}>
        <p>삭제된 의견이에요.</p>
      </li>
    );
  }

  return (
    <li className={styles.comment}>
      <div className={styles.commentHead}>
        {author ? <Avatar name={author.nickname} colorIndex={author.colorIndex} size={24} inactive={author.status !== "active"} /> : null}
        <span className={styles.strong}>{name}</span>
        <span className={styles.muted}>
          · {formatRelativeDateTime(comment.createdAt, now)}
          {comment.editedAt ? " · 수정됨" : ""}
        </span>
      </div>
      {editing ? (
        <form
          className={styles.subForm}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = commentBodyField.safeParse(text);
            if (!parsed.success) {
              setError(parsed.error.issues[0]?.message ?? "의견을 입력해 주세요.");
              return;
            }
            setEditing(false);
            void actions.editComment(task, comment.id, parsed.data).then((ok) => ok && announce("의견을 고쳤어요."));
          }}
        >
          <TextField multiline rows={2} label="의견 고치기" value={text} maxLength={COMMENT_MAX} error={error} onChange={(e) => setText(e.target.value)} autoFocus />
          <div className={styles.confirmActions}>
            <Button type="submit" size="sm">
              저장
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>
              취소
            </Button>
          </div>
        </form>
      ) : (
        <p className={styles.commentBody}>{comment.body}</p>
      )}
      {mine && !editing && !disabled ? (
        confirmDelete ? (
          <div className={styles.confirmActions} role="group" aria-label="의견 지우기 확인">
            <span className={styles.muted}>이 의견을 지울까요?</span>
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                setConfirmDelete(false);
                void actions.deleteComment(task, comment.id).then((ok) => ok && announce("의견을 지웠어요."));
              }}
            >
              지우기
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setConfirmDelete(false)}>
              취소
            </Button>
          </div>
        ) : (
          <div className={styles.commentActions}>
            <button
              type="button"
              className={styles.linkButton}
              onClick={() => {
                setText(comment.body);
                setEditing(true);
              }}
            >
              고치기
            </button>
            <button type="button" className={styles.linkButton} onClick={() => setConfirmDelete(true)}>
              지우기
            </button>
          </div>
        )
      ) : null}
    </li>
  );
}
