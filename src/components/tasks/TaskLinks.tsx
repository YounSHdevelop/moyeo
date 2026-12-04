"use client";

// 자료 링크 (C6): https만 · 2000자 · 카드당 10개 · 같은 주소 거부. 도메인으로 종류 아이콘, 새 탭으로 열고 도메인을 항상 함께.
import { ExternalLink, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { LINK_LIMIT, LINK_KIND_LABEL, LINK_TITLE_MAX, linkHost, validateLink } from "@/domain/task";
import type { Task } from "@/domain/types";
import { LinkKindIcon } from "./LinkKindIcon";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";

export function TaskLinks({ task, disabled }: { task: Task; disabled: boolean }) {
  const { actions, announce } = useTasksBoard();
  const [adding, setAdding] = useState(false);
  const [url, setUrl] = useState("");
  const [title, setTitle] = useState("");
  const [errors, setErrors] = useState<{ url?: string; title?: string; form?: string }>({});
  const myUid = actions.uid;
  // 내가 올린 링크만 지울 수 있다 (서버가 같은 규칙으로 확인 — 남의 결과물 링크를 지워 근거를 없애지 못하게)
  const canRemove = (addedBy: string) => myUid !== null && addedBy === myUid;

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const r = validateLink({ url, title }, task.links);
    if (!r.ok) {
      setErrors(r.errors);
      document.getElementById(r.errors.url ? "link-url" : "link-title")?.focus();
      return;
    }
    setErrors({});
    void actions.addLink(task, r.value).then((ok) => ok && announce(`링크 "${r.value.title}"을(를) 올렸어요.`));
    setUrl("");
    setTitle("");
    setAdding(false);
  };

  return (
    <section className={styles.section} aria-labelledby="task-links-h">
      <div className={styles.sectionHead}>
        <h3 id="task-links-h">
          자료 링크 <span className={styles.countLabel}>{task.links.length}</span>
        </h3>
      </div>
      {task.links.length > 0 ? (
        <ul className={styles.linkList}>
          {task.links.map((l) => (
            <li key={l.id} className={styles.linkItem}>
              <span className={styles.linkIcon} title={LINK_KIND_LABEL[l.kind]}>
                <LinkKindIcon kind={l.kind} />
                <span className="sr-only">{LINK_KIND_LABEL[l.kind]}</span>
              </span>
              {/* https 링크만 연다 (보안 리뷰 M3 — 예전 데이터의 javascript: 등 방어) */}
              <a href={/^https:\/\//i.test(l.url) ? l.url : undefined} target="_blank" rel="noopener noreferrer" className={styles.linkAnchor}>
                <span className={styles.linkTitle}>{l.title}</span>
                <span className={styles.linkHost}>
                  {linkHost(l.url)}
                  <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
                  <span className="sr-only">(새 탭에서 열림)</span>
                </span>
              </a>
              {!disabled && canRemove(l.addedBy) ? (
                <Button
                  variant="ghost"
                  size="sm"
                  iconOnly
                  aria-label={`링크 "${l.title}" 지우기`}
                  icon={<Trash2 size={16} strokeWidth={1.75} aria-hidden="true" />}
                  onClick={() => void actions.removeLink(task, l.id).then((ok) => ok && announce(`링크 "${l.title}"을(를) 지웠어요.`))}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className={styles.muted}>아직 올린 자료가 없어요.</p>
      )}

      {disabled ? null : adding ? (
        <form className={styles.subForm} onSubmit={submit} noValidate>
          <TextField
            id="link-url"
            label="주소"
            type="url"
            inputMode="url"
            placeholder="https://"
            value={url}
            maxLength={2000}
            error={errors.url}
            onChange={(e) => setUrl(e.target.value)}
          />
          <TextField id="link-title" label="제목" value={title} maxLength={LINK_TITLE_MAX} error={errors.title} onChange={(e) => setTitle(e.target.value)} />
          <p className={styles.formHint}>링크를 받은 사람이 볼 수 있게 공유 설정을 확인하세요.</p>
          {errors.form ? (
            <p className={styles.fieldError} role="alert">
              {errors.form}
            </p>
          ) : null}
          <div className={styles.confirmActions}>
            <Button type="submit" size="sm">
              올리기
            </Button>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setAdding(false);
                setErrors({});
              }}
            >
              취소
            </Button>
          </div>
        </form>
      ) : (
        <Button
          variant="ghost"
          size="sm"
          icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />}
          disabled={task.links.length >= LINK_LIMIT}
          onClick={() => {
            setAdding(true);
            window.setTimeout(() => document.getElementById("link-url")?.focus(), 0);
          }}
        >
          {task.links.length >= LINK_LIMIT ? `링크는 ${LINK_LIMIT}개까지예요` : "링크 추가"}
        </Button>
      )}
    </section>
  );
}
