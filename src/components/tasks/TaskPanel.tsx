"use client";

// 할 일 상세 패널 (C5, 4.4 화면 3 오른쪽) — TaskPanelContainer (6.7).
// tasks/[taskId]/page.tsx가 보드(layout)의 children 자리에 그린다. 주소를 직접 열어도 같은 화면(딥링크).
// 핵심(제목 · 담당 · 마감 · 상태 · 의견)만 펼쳐 두고, 설명 · 결과물 링크 · 기록 · 막혔을 때 · 보관은 접어 둔다.
// 담당 · 마감은 값만 보여 주고 연필 버튼을 눌렀을 때만 편집 칸이 열린다 (Esc · 취소로 닫힘).
import { Archive, ArchiveRestore, ArrowRight, Check, CircleAlert, Clock, Copy, Flag, NotebookPen, Pencil, ShieldAlert, UserCog, X } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyPanel } from "@/components/ui/EmptyPanel";
import { EmptyState } from "@/components/ui/EmptyState";
import { MoreRules } from "@/components/ui/MoreRules";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { dueAtFromDateKey, formatDate, formatShortDateTime, kstDateKey } from "@/domain/date";
import { quoted, withJosa } from "@/domain/josa";
import {
  DECLINE_REASONS,
  DESCRIPTION_MAX,
  PERMISSION_TEXT,
  STATUS_LABEL,
  TASK_STATUSES,
  TITLE_MAX,
  acceptanceText,
  archiveBlockReason,
  completeBlockReason,
  COMPLETION_NOTE_MIN,
  agreeError,
  disputeError,
  dueBadge,
  dueError,
  isAssignmentStale,
  isDuePast,
  isLateCompletion,
  leaderActionError,
  reopenGraceUntil,
  type LeaderAction,
  type OversightContext,
  taskDescriptionField,
  taskTitleField,
} from "@/domain/task";
import type { Member, Task } from "@/domain/types";
import { useActiveCases } from "@/hooks/useCases";
import { useNow } from "@/hooks/useNow";
import { useTeam } from "@/hooks/useTeam";
import { Fold } from "./Fold";
import { TaskComments } from "./TaskComments";
import { TaskHistory } from "./TaskHistory";
import { TaskLinks } from "./TaskLinks";
import { useTasksBoard } from "./TasksContext";
import styles from "./Tasks.module.css";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
const PENCIL = <Pencil size={16} strokeWidth={1.75} aria-hidden="true" />;

/** 할 일을 고르지 않았을 때 (tasks/page.tsx) */
export function TaskPanelEmpty() {
  return <EmptyPanel>할 일을 고르면 자세한 내용이 보여요</EmptyPanel>;
}

export function TaskPanel() {
  const params = useParams<{ taskId: string }>();
  const taskId = decodeURIComponent(params.taskId);
  const { tasks, closePanel } = useTasksBoard();

  // 이 패널에서 이미 본 할 일인가 ("방금 지워졌어요"와 "없는 할 일" 구분)
  const task = tasks.all.find((t) => t.id === taskId);
  const [seenId, setSeenId] = useState<string | null>(null);
  if (task && seenId !== taskId) setSeenId(taskId);

  if (tasks.status === "loading") {
    return (
      <div className={styles.panelInner} aria-busy="true">
        <Skeleton count={2} width="70%" />
        <Skeleton variant="card" height={180} />
        <Skeleton count={4} />
      </div>
    );
  }
  if (!task) {
    const vanished = seenId === taskId;
    return (
      <div className={styles.panelEmpty}>
        <EmptyState
          compact
          icon={<CircleAlert {...ICON} />}
          title={vanished ? "방금 지워졌어요" : "지워졌거나 없는 할 일이에요"}
          description={vanished ? "다른 사람이 이 할 일을 지웠어요." : "역할분담에서 할 일을 다시 골라 주세요."}
          action={
            <Button variant="secondary" size="sm" onClick={closePanel}>
              패널 닫기
            </Button>
          }
        />
      </div>
    );
  }
  return <TaskDetail key={task.id} task={task} />;
}

function TaskDetail({ task }: { task: Task }) {
  const { teamId, team, memberById, members } = useTeam();
  const { cases } = useActiveCases(teamId);
  const now = useNow();
  // 팀장 대행 판정에 쓰는 진행 중 경고 정보 (서버 activeCaseInfo와 같은 기준, 서버가 다시 확인한다)
  const oversight = useMemo<OversightContext>(
    () => ({
      leaderUid: team.leaderUid,
      evidenceLocked: cases.some((c) => c.evidence.some((e) => e.refId === task.id)),
      caseTargets: cases.map((c) => c.targetUid),
      caseParties: cases.flatMap((c) => [c.targetUid, c.proposerUid, ...(c.seconderUid ? [c.seconderUid] : [])]),
      now,
    }),
    [team.leaderUid, cases, task.id, now],
  );
  const { actions, closePanel, moveToTop, announce } = useTasksBoard();
  const toast = useToast();
  const myUid = actions.uid;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const assignee = memberById(task.assigneeUid);

  // 열리면 제목으로 포커스 ("담당 바꾸기"로 왔으면 담당 편집 칸을 열고 선택 상자로)
  useEffect(() => {
    const edit = window.location.hash === "#assignee" ? document.getElementById("task-assignee-edit") : null;
    if (edit instanceof HTMLButtonElement && !edit.disabled) {
      edit.click();
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    } else {
      headingRef.current?.focus();
    }
  }, []);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    const tag = (e.target as HTMLElement).tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
    e.preventDefault();
    closePanel();
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/teams/${teamId}/tasks/${task.id}`);
      toast.success("링크를 복사했어요.");
    } catch {
      toast.error("복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.");
    }
  };

  const [editing, setEditing] = useState(false);
  const archived = task.archived;
  const archiveBlock = myUid ? archiveBlockReason(task, myUid) : "로그인이 필요해요";
  const needsLink = task.status !== "done" && completeBlockReason(task) !== null;

  return (
    <div className={styles.panelInner} onKeyDown={onKeyDown}>
      <div className={styles.panelHead}>
        <h2 className={styles.panelTitle} ref={headingRef} tabIndex={-1}>
          {task.title}
        </h2>
        <div className={styles.panelHeadActions}>
          {!archived && !editing ? (
            <Button variant="ghost" size="sm" iconOnly aria-label="제목과 설명 고치기" title="제목과 설명 고치기" icon={PENCIL} onClick={() => setEditing(true)} />
          ) : null}
          <Button variant="ghost" size="sm" iconOnly aria-label="이 할 일 링크 복사" title="링크 복사" icon={<Copy {...ICON} aria-hidden="true" />} onClick={copyLink} />
          <Button variant="ghost" size="sm" iconOnly aria-label="패널 닫기" title="패널 닫기" icon={<X {...ICON} aria-hidden="true" />} onClick={closePanel} />
        </div>
      </div>

      {archived ? (
        <div className={styles.notice}>
          <Archive size={16} strokeWidth={1.75} aria-hidden="true" />
          <p>보관된 할 일이에요. 역할분담에는 보이지 않아요.</p>
          {myUid && (task.createdBy === myUid || task.assigneeUid === myUid) ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<ArchiveRestore size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => void actions.restore(task).then((ok) => ok && announce(`${quoted(task.title, "을/를")} 역할분담으로 꺼냈어요.`))}
            >
              꺼내기
            </Button>
          ) : null}
        </div>
      ) : null}

      {task.caseLock ? (
        <div className={[styles.notice, styles.noticeWarning].join(" ")}>
          <ShieldAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <div className={styles.noticeBody} id="task-case-lock">
            <p className={styles.noticeTitle}>경고 근거인 할 일이에요</p>
            <p>완료하려면 결과물 링크를 하나 이상 올려 주세요. 경고가 끝날 때까지 담당 · 마감을 바꾸거나 보관할 수 없어요.</p>
            <div className={styles.inlineRow}>
              <ButtonLink
                href={`/teams/${teamId}/cases/${task.caseLock}`}
                variant="secondary"
                size="sm"
                icon={<ArrowRight size={16} strokeWidth={1.75} aria-hidden="true" />}
              >
                경고 보기
              </ButtonLink>
            </div>
          </div>
        </div>
      ) : null}

      {task.handover ? (
        <div className={styles.notice}>
          <UserCog size={16} strokeWidth={1.75} aria-hidden="true" />
          <div className={styles.noticeBody}>
            <p>팀장이 {memberById(task.handover.uid)?.nickname ?? "나간 팀원"}님에게서 넘겨받은 일이에요.</p>
            <MoreRules>
              <p>넘겨받기 전에 마감을 넘긴 기록은 원래 담당자에게 남아요.</p>
            </MoreRules>
          </div>
        </div>
      ) : null}

      {task.dispute ? <DisputeBanner task={task} myUid={myUid} /> : null}
      <ReopenGraceNotice task={task} myUid={myUid} now={now} />

      {editing ? (
        <EditForm task={task} onDone={() => setEditing(false)} />
      ) : (
        <dl className={styles.fields}>
          <dt>담당</dt>
          <dd>
            <AssigneeField task={task} assignee={assignee} members={members} myUid={myUid} now={now} disabled={archived} />
          </dd>
          <dt>마감</dt>
          <dd>
            <DueField task={task} myUid={myUid} now={now} disabled={archived} leaderUid={team.leaderUid} />
          </dd>
          <dt id="task-status-label">상태</dt>
          <dd>
            <StatusField task={task} disabled={archived} onChange={(to) => moveToTop(task.id, to)} />
          </dd>
          {task.status === "done" && task.completionNote ? (
            <>
              <dt>결과</dt>
              <dd>
                <p className={styles.description}>{task.completionNote}</p>
                <p className={styles.muted}>마감이 지난 뒤 완료하며 남긴 설명이에요.</p>
              </dd>
            </>
          ) : null}
        </dl>
      )}

      <TaskComments task={task} disabled={archived} />

      <div className={styles.folds}>
        {!editing && (task.description || task.sourceMeetingId) ? (
          <Fold title="설명" defaultOpen>
            {task.description ? <p className={styles.description}>{task.description}</p> : null}
            {task.sourceMeetingId ? (
              <Link href={`/teams/${teamId}/meetings/${task.sourceMeetingId}`} className={styles.inlineLink}>
                <NotebookPen size={14} strokeWidth={1.75} aria-hidden="true" />
                회의 결정 사항에서 만든 일이에요. 회의록 보기
              </Link>
            ) : null}
          </Fold>
        ) : null}
        <TaskLinks task={task} disabled={archived} defaultOpen={needsLink} />
        <TaskHistory task={task} />
        {!archived ? <OversightSection task={task} myUid={myUid} ctx={oversight} /> : null}
        {!archived ? (
          <Fold title="보관">
            <p className={styles.muted}>보관하면 역할분담에서 빠지고 보관함으로 가요.</p>
            <div className={styles.inlineRow}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Archive size={16} strokeWidth={1.75} aria-hidden="true" />}
                disabled={archiveBlock !== null}
                aria-describedby={archiveBlock ? (task.caseLock ? "task-case-lock" : "archive-block") : undefined}
                onClick={() => {
                  void actions.archive(task).then((ok) => ok && announce(`${quoted(task.title, "을/를")} 보관했어요. 보관함에서 다시 꺼낼 수 있어요.`));
                  closePanel();
                }}
              >
                보관하기
              </Button>
            </div>
            {archiveBlock && !task.caseLock ? (
              <p id="archive-block" className={styles.muted}>
                {archiveBlock}
              </p>
            ) : null}
          </Fold>
        ) : null}
      </div>
    </div>
  );
}

/* ── 담당 · 수락 · 거절 (C3) ──────────────────────────── */

function AssigneeField({
  task,
  assignee,
  members,
  myUid,
  now,
  disabled,
}: {
  task: Task;
  assignee: Member | undefined;
  members: Member[];
  myUid: string | null;
  now: number;
  disabled: boolean;
}) {
  const { actions, announce } = useTasksBoard();
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<string>(DECLINE_REASONS[0]);
  const [editing, setEditing] = useState(false);
  const [pick, setPick] = useState(task.assigneeUid ?? "");
  const selectRef = useRef<HTMLSelectElement>(null);
  const mineToAnswer = task.acceptance === "pending" && task.assigneeUid === myUid;
  const locked = task.caseLock !== null;

  useEffect(() => {
    if (editing) selectRef.current?.focus();
  }, [editing]);

  const closeEditor = () => {
    setEditing(false);
    window.setTimeout(() => document.getElementById("task-assignee-edit")?.focus(), 0);
  };

  return (
    <div className={styles.fieldStack}>
      <div className={styles.assigneeRow}>
        {assignee ? (
          <>
            <Avatar name={assignee.nickname} colorIndex={assignee.colorIndex} size={24} inactive={assignee.status !== "active"} />
            <span className={styles.strong}>
              {assignee.nickname}
              {assignee.status !== "active" ? " (나감)" : ""}
            </span>
            {task.acceptance === "pending" ? (
              <StatusBadge kind="pending">수락 대기</StatusBadge>
            ) : (
              <span className={styles.muted}>{acceptanceText(task)}</span>
            )}
          </>
        ) : (
          <span className={styles.muted}>담당 없음</span>
        )}
        {!disabled && !locked && !editing && task.status !== "done" ? (
          <Button
            id="task-assignee-edit"
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="담당 바꾸기"
            title="담당 바꾸기"
            icon={PENCIL}
            className={styles.editPencil}
            onClick={() => {
              setPick(task.assigneeUid ?? "");
              setEditing(true);
            }}
          />
        ) : null}
      </div>
      {task.acceptance === "pending" && isAssignmentStale(task, now) ? (
        <p className={styles.muted}>배정한 지 3일이 지나도록 응답이 없어요.</p>
      ) : null}

      {mineToAnswer && !disabled ? (
        declining ? (
          <fieldset className={styles.declineBox}>
            <legend>거절하는 이유</legend>
            {DECLINE_REASONS.map((r) => (
              <label key={r} className={styles.radioRow}>
                <input type="radio" name={`decline-${task.id}`} value={r} checked={reason === r} onChange={() => setReason(r)} />
                {r}
              </label>
            ))}
            <div className={styles.confirmActions}>
              <Button
                size="sm"
                onClick={() => {
                  setDeclining(false);
                  void actions.decline(task, reason).then((ok) => ok && announce("배정을 거절했어요. 담당이 비었어요."));
                }}
              >
                거절하기
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setDeclining(false)}>
                취소
              </Button>
            </div>
          </fieldset>
        ) : (
          <div className={styles.confirmActions}>
            <Button
              size="sm"
              icon={<Check size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={() => void actions.accept(task).then((ok) => ok && announce("배정을 수락했어요."))}
            >
              수락
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setDeclining(true)}>
              거절
            </Button>
          </div>
        )
      ) : null}

      {editing && !disabled && !locked && task.status !== "done" ? (
        <form
          className={styles.editBox}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              closeEditor();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const to = pick || null;
            if (to === task.assigneeUid) return;
            closeEditor();
            void actions.assign(task, to).then((ok) => {
              if (!ok) return;
              if (to === null) announce("담당을 비웠어요.");
              else if (to === myUid) announce("내가 맡았어요.");
              else announce(`${members.find((m) => m.uid === to)?.nickname ?? ""}님에게 배정했어요. 수락을 기다려요.`);
            });
          }}
        >
          <label htmlFor="task-assignee-select" className={styles.subLabel}>
            새 담당
          </label>
          <div className={styles.inlineRow}>
            <select id="task-assignee-select" ref={selectRef} className={styles.select} value={pick} onChange={(e) => setPick(e.target.value)}>
              <option value="">담당 없음</option>
              {members.map((m) => (
                <option key={m.uid} value={m.uid}>
                  {m.uid === myUid ? `${m.nickname} (나)` : m.nickname}
                </option>
              ))}
            </select>
            <Button type="submit" size="sm" disabled={(pick || null) === task.assigneeUid}>
              저장
            </Button>
            <Button size="sm" variant="ghost" onClick={closeEditor}>
              취소
            </Button>
          </div>
          <p className={styles.muted}>다른 팀원을 고르면 그 사람이 수락해야 맡게 돼요.</p>
        </form>
      ) : null}
    </div>
  );
}

/* ── 마감 (C4) ────────────────────────────────────────── */

function DueField({
  task,
  myUid,
  now,
  disabled,
  leaderUid,
}: {
  task: Task;
  myUid: string | null;
  now: number;
  disabled: boolean;
  leaderUid: string;
}) {
  const { actions, announce } = useTasksBoard();
  const current = task.dueAt === null ? "" : kstDateKey(task.dueAt);
  const [draft, setDraft] = useState(current);
  const [base, setBase] = useState(current);
  const [reason, setReason] = useState("");
  const [editing, setEditing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  if (current !== base) {
    // 다른 사람이 바꾸면 입력칸도 맞춘다
    setBase(current);
    setDraft(current);
  }
  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const badge = dueBadge(task, now);
  const nextDue = draft ? dueAtFromDateKey(draft) : null;
  // 이미 지난 마감은 팀장만, 이유를 적고 바꾼다 (2차 검수 N4 — 담당자에게 알림)
  const needsReason = task.assigneeUid !== null && myUid === leaderUid && task.assigneeUid !== myUid && isDuePast(task, now);
  const dirty = draft !== current;
  const error = myUid ? dueError(task, myUid, nextDue, now, false, leaderUid, needsReason && dirty ? reason : undefined) : null;
  // 아직 아무것도 안 고쳤으면 "이유를 적어 주세요"는 띄우지 않는다
  const shownError = dirty ? error : myUid ? dueError(task, myUid, task.dueAt === null ? now + 86_400_000 : task.dueAt + 86_400_000, now, false, leaderUid) : null;
  // 어떤 날짜로도 못 바꾸면(권한 없음) 연필을 숨기고 이유만 한 줄 (경고 근거 잠금은 위 안내에 이미 있다)
  const blocked = myUid && !editing ? dueError(task, myUid, task.dueAt === null ? now + 86_400_000 : task.dueAt + 86_400_000, now, false, leaderUid) : null;
  const leaderOnOthers = task.assigneeUid !== null && task.assigneeUid !== actions.uid && (task.acceptance === "self" || task.acceptance === "accepted");

  const closeEditor = () => {
    setDraft(current);
    setReason("");
    setEditing(false);
    window.setTimeout(() => document.getElementById("task-due-edit")?.focus(), 0);
  };

  return (
    <div className={styles.fieldStack}>
      <div className={styles.assigneeRow}>
        {task.dueAt !== null ? <span className={styles.strong}>{formatDate(task.dueAt)}</span> : <span className={styles.muted}>마감 없음</span>}
        {badge ? badge.tone === "overdue" ? <StatusBadge kind="overdue">{badge.label}</StatusBadge> : <span className={styles.muted}>{badge.label}</span> : null}
        {!disabled && !editing && !blocked ? (
          <Button
            id="task-due-edit"
            variant="ghost"
            size="sm"
            iconOnly
            aria-label="마감 바꾸기"
            title="마감 바꾸기"
            icon={PENCIL}
            className={styles.editPencil}
            onClick={() => setEditing(true)}
          />
        ) : null}
      </div>
      {blocked && !disabled && !task.caseLock ? (
        <>
          <p className={styles.muted}>{blocked}</p>
          {blocked === PERMISSION_TEXT.duePastOwn ? <p className={styles.muted}>팀장에게 마감 연장을 부탁하거나, 결과물 링크나 결과 설명을 붙여 완료해 주세요.</p> : null}
        </>
      ) : null}
      {editing && !disabled ? (
        <form
          className={styles.editBox}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              closeEditor();
            }
          }}
          onSubmit={(e) => {
            e.preventDefault();
            if (error || !dirty) return;
            void actions
              .setDue(task, nextDue, needsReason ? reason.trim() : undefined)
              .then((ok) => {
                if (!ok) return;
                announce(nextDue ? `마감을 ${withJosa(formatDate(nextDue), "으로/로")} 바꿨어요.` : "마감을 없앴어요.");
              });
            setReason("");
            setEditing(false);
            window.setTimeout(() => document.getElementById("task-due-edit")?.focus(), 0);
          }}
        >
          <label htmlFor="task-due-input" className={styles.subLabel}>
            새 마감
          </label>
          <div className={styles.inlineRow}>
            <input
              id="task-due-input"
              ref={inputRef}
              type="date"
              className={styles.select}
              value={draft}
              disabled={!dirty && shownError !== null}
              aria-invalid={dirty && error ? true : undefined}
              aria-describedby={shownError ? "task-due-error" : "task-due-help"}
              onChange={(e) => setDraft(e.target.value)}
            />
            <Button type="submit" size="sm" disabled={!dirty || error !== null}>
              저장
            </Button>
            <Button size="sm" variant="ghost" onClick={closeEditor}>
              취소
            </Button>
          </div>
          {needsReason && dirty ? (
            <TextField
              label="지난 마감을 바꾸는 이유"
              value={reason}
              maxLength={100}
              showCount
              help="이유는 활동 기록과 담당자 알림에 남아요."
              placeholder="예: 도윤님이 입원해서 이틀 늦춰요"
              onChange={(e) => setReason(e.target.value)}
            />
          ) : null}
          {shownError && !(needsReason && dirty && error === null) ? (
            <>
              <p id="task-due-error" className={dirty ? styles.fieldError : styles.muted} role={dirty ? "alert" : undefined}>
                {shownError}
              </p>
              {shownError === PERMISSION_TEXT.duePastOwn ? (
                <p className={styles.muted}>팀장에게 마감 연장을 부탁하거나, 결과물 링크나 결과 설명을 붙여 완료해 주세요.</p>
              ) : null}
            </>
          ) : (
            <>
              <p id="task-due-help" className={styles.muted}>
                그날 23:59까지예요.
              </p>
              {leaderOnOthers ? (
                <MoreRules>
                  <p>팀장은 담당자가 정한 마감을 늦추거나 없애기만 할 수 있어요.</p>
                </MoreRules>
              ) : null}
            </>
          )}
        </form>
      ) : null}
    </div>
  );
}

/* ── 상태 (구분 버튼 = 라디오) ─────────────────────────── */

function StatusField({ task, disabled, onChange }: { task: Task; disabled: boolean; onChange: (to: Task["status"]) => void }) {
  const block = completeBlockReason(task);
  return (
    <div className={styles.fieldStack}>
      <div className={styles.segmented} role="radiogroup" aria-labelledby="task-status-label">
        {TASK_STATUSES.map((s) => {
          const off = disabled || (s === "done" && task.status !== "done" && block !== null);
          return (
            <label key={s} className={[styles.segment, task.status === s ? styles.segmentOn : "", off ? styles.segmentOff : ""].join(" ")}>
              <input
                type="radio"
                name={`status-${task.id}`}
                value={s}
                checked={task.status === s}
                disabled={off}
                onChange={() => onChange(s)}
                className={styles.segmentInput}
              />
              {STATUS_LABEL[s]}
            </label>
          );
        })}
      </div>
      {block && task.status !== "done" && !task.caseLock ? <p className={styles.muted}>{block}</p> : null}
    </div>
  );
}

/* ── 제목 · 설명 고치기 ──────────────────────────────── */

function EditForm({ task, onDone }: { task: Task; onDone: () => void }) {
  const { actions } = useTasksBoard();
  const [title, setTitle] = useState(task.title);
  const [description, setDescription] = useState(task.description);
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  return (
    <form
      className={styles.form}
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const t = taskTitleField.safeParse(title);
        const d = taskDescriptionField.safeParse(description);
        const next = { title: t.success ? undefined : t.error.issues[0]?.message, description: d.success ? undefined : d.error.issues[0]?.message };
        setErrors(next);
        if (next.title || next.description) {
          document.getElementById(next.title ? "edit-task-title" : "edit-task-desc")?.focus();
          return;
        }
        void actions.edit(task, { title, description });
        onDone();
      }}
    >
      <TextField id="edit-task-title" label="제목" value={title} maxLength={TITLE_MAX} showCount error={errors.title} autoFocus onChange={(e) => setTitle(e.target.value)} />
      <TextField
        id="edit-task-desc"
        multiline
        rows={4}
        label="설명"
        optional
        value={description}
        maxLength={DESCRIPTION_MAX}
        showCount
        error={errors.description}
        onChange={(e) => setDescription(e.target.value)}
      />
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

/* ── 남이 완료를 취소한 일의 유예 안내 (3차 확인 H1 · H2) ── */

function ReopenGraceNotice({ task, myUid, now }: { task: Task; myUid: string | null; now: number }) {
  const { memberById } = useTeam();
  const ext = task.externalReopen;
  if (!ext || task.status === "done" || task.archived) return null;
  const until = reopenGraceUntil(ext, task.dueAt, task.acceptedAt);
  if (now >= until) return null;
  const who = ext.uids.map((u) => memberById(u)?.nickname ?? "나간 팀원").join(", ");
  const how = ext.kind === "dispute" ? `${who}님의 이의 합의로` : `팀장 ${who}님이`;
  const mine = myUid !== null && myUid === task.assigneeUid;
  const free = mine && !isLateCompletion(task, now) && task.dueAt !== null && now > task.dueAt;
  return (
    <div className={styles.notice} role="status">
      <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
      <div className={styles.noticeBody}>
        <p className={styles.noticeTitle}>
          {how} {formatShortDateTime(ext.at)}에 완료가 취소됐어요
        </p>
        <p>{formatShortDateTime(until)}까지 다시 완료하면 경고 근거가 되지 않아요.</p>
        {free ? (
          <MoreRules>
            <p>원래 마감 안에 끝냈던 일이라 결과 설명 없이도 완료할 수 있어요.</p>
          </MoreRules>
        ) : null}
      </div>
    </div>
  );
}

/* ── 이의 제기 (2차 검수 N3: 한 명이 올리고 다른 한 명이 동의하면 완료 취소) ── */

function DisputeBanner({ task, myUid }: { task: Task; myUid: string | null }) {
  const { memberById } = useTeam();
  const { actions, announce } = useTasksBoard();
  const now = useNow();
  const d = task.dispute;
  if (!d) return null;
  const agreeBlock = myUid ? agreeError(task, myUid, now) : "로그인이 필요해요";
  const by = memberById(d.byUid)?.nickname ?? "나간 팀원";
  return (
    <div className={[styles.notice, styles.noticeWarning].join(" ")} role="status">
      <Flag size={16} strokeWidth={1.75} aria-hidden="true" />
      <div className={styles.noticeBody}>
        <p className={styles.noticeTitle}>{by}님이 이 완료에 이의를 올렸어요</p>
        <p>&ldquo;{d.reason}&rdquo;</p>
        <p>다른 팀원 1명이 동의하면 완료가 취소돼요.</p>
        <MoreRules>
          <p>완료한 사람에게 알림이 갔어요.</p>
          <p>취소되면 담당자는 48시간 안에 다시 끝내면 돼요. 그러면 경고 근거가 되지 않아요.</p>
          <p>이의를 올리거나 동의한 사람은 14일 동안 이 일이 근거인 경고를 올리거나 동의할 수 없어요.</p>
        </MoreRules>
        <div className={styles.inlineRow}>
          {agreeBlock === null ? (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => void actions.agreeDispute(task).then((ok) => ok && announce("이의에 동의했어요. 완료가 취소됐어요."))}
            >
              이의에 동의
            </Button>
          ) : null}
          {myUid === d.byUid ? (
            <Button size="sm" variant="ghost" onClick={() => void actions.withdrawDispute(task).then((ok) => ok && announce("이의를 거뒀어요."))}>
              이의 거두기
            </Button>
          ) : null}
        </div>
        {agreeBlock !== null && myUid !== d.byUid ? <p className={styles.muted}>{agreeBlock}</p> : null}
      </div>
    </div>
  );
}

/* ── 팀장 대행 · 이의 올리기 (2차 검수 U1 · N3) ─────────── */

const ACTION_LABEL: Record<LeaderAction, string> = {
  reassign: "담당 넘기기",
  complete: "대신 완료",
  reopen: "완료 취소",
};

function OversightSection({ task, myUid, ctx }: { task: Task; myUid: string | null; ctx: OversightContext }) {
  const [leaderOpen, setLeaderOpen] = useState(false);
  const [disputeOpen, setDisputeOpen] = useState(false);
  if (!myUid) return null;
  const isLeader = myUid === ctx.leaderUid;
  const actionsAvail = (["reassign", "complete", "reopen"] as const).filter((a) => leaderActionError(task, myUid, a, ctx) === null);
  // 팀장이 볼 때: 할 수 있는 게 없으면 왜 못 하는지 한 줄 (경고 보호 등)
  const leaderBlock = isLeader && actionsAvail.length === 0 && task.assigneeUid !== myUid ? leaderActionError(task, myUid, task.status === "done" ? "reopen" : "reassign", ctx) : null;
  const disputeBlock = task.status === "done" && !task.dispute ? disputeError(task, myUid, ctx.now) : null;
  const canDispute = task.status === "done" && disputeError(task, myUid) === null && disputeBlock === null;
  // 같은 할 일 7일 1회 제한에 걸렸으면 이유를 보여 준다 (3차 확인 H1)
  const repeatBlock = disputeBlock !== null && disputeError(task, myUid) === null ? disputeBlock : null;
  if (actionsAvail.length === 0 && !leaderBlock && !canDispute && !repeatBlock) return null;
  return (
    <Fold title="막혔을 때">
      {actionsAvail.length > 0 ? (
        <div className={styles.fieldStack}>
          <p className={styles.muted}>담당자와 연락이 안 될 때 팀장이 이유를 적고 대신 처리해요.</p>
          <div className={styles.inlineRow}>
            <Button size="sm" variant="secondary" icon={<UserCog size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setLeaderOpen(true)}>
              팀장으로 대신 처리
            </Button>
          </div>
        </div>
      ) : null}
      {leaderBlock ? <p className={styles.muted}>{leaderBlock}</p> : null}
      {canDispute ? (
        <div className={styles.fieldStack}>
          <p className={styles.muted}>결과 없이 완료됐다면 이의를 올릴 수 있어요.</p>
          <div className={styles.inlineRow}>
            <Button size="sm" variant="secondary" icon={<Flag size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setDisputeOpen(true)}>
              완료에 이의 제기
            </Button>
          </div>
        </div>
      ) : null}
      {repeatBlock ? <p className={styles.muted}>{repeatBlock}</p> : null}
      <LeaderActionDialog open={leaderOpen} onClose={() => setLeaderOpen(false)} task={task} available={actionsAvail} />
      <DisputeDialog open={disputeOpen} onClose={() => setDisputeOpen(false)} task={task} />
    </Fold>
  );
}

function LeaderActionDialog({ open, onClose, task, available }: { open: boolean; onClose: () => void; task: Task; available: LeaderAction[] }) {
  const { members, memberById } = useTeam();
  const { actions, announce } = useTasksBoard();
  const now = useNow();
  const [action, setAction] = useState<LeaderAction | null>(null);
  const [assignee, setAssignee] = useState("");
  const [reason, setReason] = useState("");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<{ reason?: string; note?: string; assignee?: string }>({});
  const chosen = action && available.includes(action) ? action : (available[0] ?? null);
  const needsNote = chosen === "complete" && task.links.length === 0 && task.dueAt !== null && now > task.dueAt;
  const close = () => {
    setAction(null);
    setAssignee("");
    setReason("");
    setNote("");
    setErrors({});
    onClose();
  };
  const submit = () => {
    if (!chosen) return;
    const next: typeof errors = {};
    if ([...reason.trim()].length < 5) next.reason = "이유를 5자 이상 적어 주세요.";
    if (chosen === "reassign" && !assignee) next.assignee = "누구에게 맡길지 골라 주세요.";
    if (needsNote && [...note.trim()].length < COMPLETION_NOTE_MIN) next.note = `마감이 지난 일이라 결과 설명이 ${COMPLETION_NOTE_MIN}자 이상 필요해요.`;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const input = { action: chosen, reason: reason.trim(), ...(chosen === "reassign" ? { assigneeUid: assignee } : {}), ...(needsNote ? { note: note.trim() } : {}) };
    const who = memberById(task.assigneeUid)?.nickname;
    void actions.leaderAction(task, input).then((ok) => {
      if (ok) announce(`팀장으로서 ${quoted(task.title, "을/를")} 처리했어요.${who ? ` ${who}님에게 알림이 갔어요.` : ""}`);
    });
    close();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="팀장으로 대신 처리"
      description="이유는 활동 기록에 남고 담당자에게 알림이 가요."
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button onClick={submit} disabled={!chosen}>
            처리하기
          </Button>
        </>
      }
    >
      <div className={styles.fieldStack}>
        <p className={styles.dialogTarget}>{`“${task.title}”`}</p>
        <fieldset className={styles.radioGroup}>
          <legend className={styles.subLabel}>무엇을 할까요?</legend>
          {available.map((a) => (
            <label key={a} className={styles.radioRow}>
              <input type="radio" name="leader-action" value={a} checked={chosen === a} onChange={() => setAction(a)} />
              {ACTION_LABEL[a]}
            </label>
          ))}
        </fieldset>
        {chosen === "reassign" ? (
          <div className={styles.inlineField}>
            <label htmlFor="leader-assignee" className={styles.subLabel}>
              새 담당
            </label>
            <select
              id="leader-assignee"
              className={styles.select}
              value={assignee}
              aria-invalid={errors.assignee ? true : undefined}
              aria-describedby={errors.assignee ? "leader-assignee-error" : "leader-assignee-help"}
              onChange={(e) => setAssignee(e.target.value)}
            >
              <option value="">고르기</option>
              {members
                .filter((m) => m.uid !== task.assigneeUid)
                .map((m) => (
                  <option key={m.uid} value={m.uid}>
                    {m.nickname}
                    {m.uid === actions.uid ? " (내가 넘겨받기)" : ""}
                  </option>
                ))}
            </select>
            {errors.assignee ? (
              <p id="leader-assignee-error" className={styles.fieldError} role="alert">
                {errors.assignee}
              </p>
            ) : (
              <p id="leader-assignee-help" className={styles.muted}>
                다른 팀원을 고르면 그 사람이 수락해야 맡게 돼요.
              </p>
            )}
          </div>
        ) : null}
        <TextField
          label="이유"
          value={reason}
          maxLength={200}
          showCount
          error={errors.reason}
          placeholder="예: 도윤님이 입원해서 사흘째 연락이 안 돼요"
          onChange={(e) => setReason(e.target.value)}
        />
        {chosen === "reopen" ? <p className={styles.muted}>취소되면 담당자는 48시간 안에 다시 끝내면 돼요.</p> : null}
        {needsNote ? (
          <TextField
            multiline
            rows={3}
            label="결과 설명"
            value={note}
            maxLength={300}
            showCount
            error={errors.note}
            help="마감이 지난 일이라 결과물 링크가 없으면 무엇을 했는지 적어야 해요."
            onChange={(e) => setNote(e.target.value)}
          />
        ) : null}
        <MoreRules>
          <p>진행 중인 경고와 관련된 할 일은 대신 처리할 수 없어요.</p>
          {chosen === "reopen" ? (
            <>
              <p>48시간 안에 다시 완료하면 경고 근거가 되지 않아요.</p>
              <p>완료를 취소한 팀장은 14일 동안 이 일이 근거인 경고를 올리거나 동의할 수 없어요.</p>
              <p>같은 할 일은 7일에 한 번만 완료를 취소할 수 있어요.</p>
            </>
          ) : null}
        </MoreRules>
      </div>
    </Dialog>
  );
}

function DisputeDialog({ open, onClose, task }: { open: boolean; onClose: () => void; task: Task }) {
  const { memberById } = useTeam();
  const { actions, announce } = useTasksBoard();
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const ownerName = memberById(task.completedBy ?? task.assigneeUid)?.nickname;
  const close = () => {
    setReason("");
    setError(null);
    onClose();
  };
  const submit = () => {
    if ([...reason.trim()].length < 10) {
      setError("무엇이 빠졌는지 10자 이상 적어 주세요.");
      return;
    }
    void actions.raiseDispute(task, reason.trim()).then((ok) => ok && announce("이의를 올렸어요. 다른 팀원 1명이 동의하면 완료가 취소돼요."));
    close();
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title="완료에 이의를 제기할까요?"
      description={`다른 팀원 1명이 동의하면 완료가 취소돼요. ${ownerName ? `${ownerName}님에게` : "완료한 사람에게"} 알림이 가요.`}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button onClick={submit}>이의 올리기</Button>
        </>
      }
    >
      <div className={styles.fieldStack}>
        <TextField
          multiline
          rows={3}
          label="이의 내용"
          value={reason}
          maxLength={200}
          showCount
          error={error}
          placeholder="예: 올린 링크가 빈 문서예요. 조사 내용이 없어요."
          onChange={(e) => {
            setReason(e.target.value);
            if (error) setError(null);
          }}
        />
        <MoreRules>
          <p>이의와 동의는 활동 기록에 남아요.</p>
          <p>이의를 올린 사람은 14일 동안 이 일이 근거인 경고를 올리거나 동의할 수 없어요.</p>
        </MoreRules>
      </div>
    </Dialog>
  );
}
