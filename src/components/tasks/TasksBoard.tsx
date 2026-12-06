"use client";

// 역할분담 (4.4 화면 3, S7) — KanbanBoardContainer (6.7).
// tasks/layout.tsx가 그린다: 다른 카드를 눌러도 보드는 다시 그려지지 않고(스크롤 · 필터 유지) 오른쪽 패널(children)만 바뀐다.
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { Archive, CircleAlert, Plus, RotateCw, Search, SearchX, UserRound } from "lucide-react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { MoreRules } from "@/components/ui/MoreRules";
import { Skeleton } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { quoted } from "@/domain/josa";
import {
  DONE_PREVIEW,
  STATUS_LABEL,
  TASK_STATUSES,
  archiveBlockReason,
  COMPLETION_NOTE_MIN,
  PERMISSION_TEXT,
  completeBlockReason,
  completionProofError,
  filterToSearch,
  isFilterActive,
  matchesFilter,
  moveError,
  orderAt,
  type TaskFilter,
} from "@/domain/task";
import type { Task, TaskStatus } from "@/domain/types";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useTaskActions } from "@/hooks/useTaskActions";
import { useTasks } from "@/hooks/useTasks";
import { useTeam } from "@/hooks/useTeam";
import { ArchiveDialog } from "./ArchiveDialog";
import { KanbanCard, KanbanCardGhost } from "./KanbanCard";
import { KanbanColumn } from "./KanbanColumn";
import { TaskCreateDialog } from "./TaskCreateDialog";
import { TasksContext, type TasksContextValue } from "./TasksContext";
import styles from "./Tasks.module.css";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
const SUGGESTIONS = ["자료 조사", "발표 자료", "발표 대본"];

/** 포인터가 있는 곳 먼저, 없으면 겹친 영역 (열 사이 빈틈에서도 놓을 수 있게) */
const collision: CollisionDetection = (args) => {
  const hits = pointerWithin(args);
  if (hits.length > 0) {
    // 카드 위면 카드를, 아니면 열을
    const card = hits.find((h) => String(h.id).startsWith("card:"));
    return card ? [card] : hits;
  }
  return rectIntersection(args);
};

export function TasksBoard({ children }: { children: ReactNode }) {
  const { teamId, team, members, memberById, me } = useTeam();
  const { user } = useAuth();
  const myUid = user?.uid ?? null;
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const params = useParams<{ taskId?: string }>();
  const selectedId = params.taskId ? decodeURIComponent(params.taskId) : null;

  const tasks = useTasks(teamId);
  const actions = useTaskActions(teamId);
  const now = useNow();

  /* ── 필터 (주소 ↔ 입력칸) ───────────────────────────── */
  const urlQ = searchParams.get("q") ?? "";
  const assignee = searchParams.get("assignee") ?? "";
  const [qInput, setQInput] = useState(urlQ);
  const [lastUrlQ, setLastUrlQ] = useState(urlQ);
  if (urlQ !== lastUrlQ) {
    // 뒤로 가기 등으로 주소가 바뀌면 입력칸도 맞춘다
    setLastUrlQ(urlQ);
    setQInput(urlQ);
  }
  const filter: TaskFilter = useMemo(() => ({ q: qInput, assignee }), [qInput, assignee]);
  const urlFilter: TaskFilter = useMemo(() => ({ q: urlQ, assignee }), [urlQ, assignee]);
  const search = filterToSearch(urlFilter);

  const replaceFilter = useCallback(
    (next: TaskFilter) => {
      router.replace(`${pathname}${filterToSearch(next)}`, { scroll: false });
    },
    [pathname, router],
  );

  // 입력할 때마다 걸러 내되, 주소 반영은 입력이 0.3초 멈춘 뒤에 (C8 — 타이핑마다 기록이 쌓이지 않게)
  const qTimer = useRef<number | null>(null);
  const onQueryChange = (value: string) => {
    setQInput(value);
    if (qTimer.current !== null) window.clearTimeout(qTimer.current);
    qTimer.current = window.setTimeout(() => {
      setLastUrlQ(value.trim());
      replaceFilter({ q: value, assignee });
    }, 300);
  };
  useEffect(
    () => () => {
      if (qTimer.current !== null) window.clearTimeout(qTimer.current);
    },
    [],
  );

  const setAssignee = (value: string) => replaceFilter({ q: qInput, assignee: value });
  const clearFilter = () => {
    if (qTimer.current !== null) window.clearTimeout(qTimer.current);
    setQInput("");
    setLastUrlQ("");
    replaceFilter({ q: "", assignee: "" });
  };

  /* ── 알림 · 포커스 ─────────────────────────────────── */
  const [liveMessage, setLiveMessage] = useState("");
  const announce = useCallback((message: string) => {
    setLiveMessage("");
    window.setTimeout(() => setLiveMessage(message), 30);
  }, []);
  const focusCard = useCallback((taskId: string) => {
    window.setTimeout(() => {
      document.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"] a`)?.focus();
    }, 60);
  }, []);

  const lastSelected = useRef<string | null>(selectedId);
  useEffect(() => {
    if (selectedId) lastSelected.current = selectedId;
  }, [selectedId]);

  const taskHref = useCallback((taskId: string) => `/teams/${teamId}/tasks/${encodeURIComponent(taskId)}${search}`, [teamId, search]);
  const closePanel = useCallback(() => {
    const back = lastSelected.current;
    router.push(`/teams/${teamId}/tasks${search}`, { scroll: false });
    if (back) focusCard(back);
  }, [router, teamId, search, focusCard]);

  /* ── 만들기 · 보관함 ───────────────────────────────── */
  const [createOpen, setCreateOpen] = useState(false);
  const [createTitle, setCreateTitle] = useState("");
  const [archiveOpen, setArchiveOpen] = useState(false);
  const openCreate = useCallback((title = "") => {
    setCreateTitle(title);
    setCreateOpen(true);
  }, []);
  // 대시보드의 "할 일 추가"(?new=1)로 들어오면 바로 만들기 창 (닫으면 주소에서 뺀다)
  const wantsNew = searchParams.get("new") === "1";
  const dialogOpen = createOpen || wantsNew;
  const closeCreate = () => {
    setCreateOpen(false);
    if (wantsNew) replaceFilter(urlFilter);
  };

  /* ── 이동 ──────────────────────────────────────────── */
  const byId = useMemo(() => new Map(tasks.all.map((t) => [t.id, t])), [tasks.all]);

  const toast = useToast();
  // 완료에서 되돌리기: 완료한 담당자만, 이유를 적어야 한다 (보안 리뷰 C2 — 서버도 같은 규칙으로 확인)
  const [reopen, setReopen] = useState<{ task: Task; to: TaskStatus; order: number } | null>(null);
  // 기한이 지난 맡은 일을 완료: 결과물 링크가 없으면 결과 설명 20자 이상 (2차 검수 N3 — 서버도 같은 규칙)
  const [proof, setProof] = useState<{ task: Task; order: number } | null>(null);
  const move = useCallback(
    (task: Task, to: TaskStatus, order: number, reason?: string, note?: string) => {
      if (to === "done" && task.status !== "done") {
        const block = completeBlockReason(task);
        if (block) {
          announce(block);
          return;
        }
        if (myUid && !note && completionProofError(task, now, undefined) === PERMISSION_TEXT.completeNeedsProof && !moveError(task, myUid, to, undefined)) {
          setProof({ task, order });
          return;
        }
      }
      if (myUid && to !== task.status) {
        const blocked = moveError(task, myUid, to, task.status === "done" ? (reason ?? "이유") : undefined);
        if (blocked) {
          announce(blocked);
          toast.info(blocked);
          return;
        }
        if (task.status === "done" && !reason) {
          setReopen({ task, to, order });
          return;
        }
      }
      void actions.move(task, to, order, reason, note);
      if (to !== task.status) announce(`${quoted(task.title, "을/를")} ${STATUS_LABEL[to]} 열로 옮겼어요.`);
    },
    [actions, announce, myUid, toast, now],
  );

  const moveToTop = useCallback(
    (taskId: string, to: TaskStatus) => {
      const task = byId.get(taskId);
      if (!task || task.status === to) return;
      const column = tasks.byStatus[to].filter((t) => t.id !== taskId);
      move(task, to, orderAt(column, 0));
      focusCard(taskId);
    },
    [byId, tasks.byStatus, move, focusCard],
  );

  const onMenuMove = useCallback((task: Task, to: TaskStatus) => moveToTop(task.id, to), [moveToTop]);
  const onChangeAssignee = useCallback(
    (task: Task) => {
      router.push(`${taskHref(task.id)}#assignee`, { scroll: false });
    },
    [router, taskHref],
  );
  const onArchive = useCallback(
    (task: Task) => {
      void actions.archive(task).then((ok) => {
        if (ok) announce(`${quoted(task.title, "을/를")} 보관했어요. 보관함에서 다시 꺼낼 수 있어요.`);
      });
      if (selectedId === task.id) closePanel();
    },
    [actions, announce, selectedId, closePanel],
  );

  /* ── 드래그 (@dnd-kit) ─────────────────────────────── */
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));
  const [activeId, setActiveId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<TaskStatus | null>(null);

  const statusOfOver = (overId: string | number | undefined): TaskStatus | null => {
    if (overId === undefined) return null;
    const id = String(overId);
    if (id.startsWith("col:")) return id.slice(4) as TaskStatus;
    if (id.startsWith("card:")) return byId.get(id.slice(5))?.status ?? null;
    return null;
  };

  const onDragStart = (e: DragStartEvent) => setActiveId(String(e.active.id));
  const onDragOver = (e: DragOverEvent) => setOverStatus(statusOfOver(e.over?.id));
  const onDragCancel = () => {
    setActiveId(null);
    setOverStatus(null);
  };
  const onDragEnd = (e: DragEndEvent) => {
    setActiveId(null);
    setOverStatus(null);
    const task = byId.get(String(e.active.id));
    const over = e.over;
    if (!task || !over) return;
    const overId = String(over.id);
    const to = statusOfOver(overId);
    if (!to) return;
    const column = tasks.byStatus[to].filter((t) => t.id !== task.id);
    let index = column.length;
    if (overId.startsWith("card:")) {
      const overTaskId = overId.slice(5);
      if (overTaskId === task.id) return;
      const i = column.findIndex((t) => t.id === overTaskId);
      if (i >= 0) {
        const activeRect = e.active.rect.current.translated;
        const after = activeRect ? activeRect.top + activeRect.height / 2 > over.rect.top + over.rect.height / 2 : false;
        index = after ? i + 1 : i;
      }
    }
    // 같은 자리면 아무것도 하지 않는다
    const original = tasks.byStatus[task.status];
    const originalIndex = original.findIndex((t) => t.id === task.id);
    if (to === task.status && index === originalIndex) return;
    move(task, to, orderAt(column, index));
  };

  /* ── 열에 보일 카드 ─────────────────────────────────── */
  const [doneExpanded, setDoneExpanded] = useState(false);
  const filterOn = isFilterActive(filter);
  const visible = useMemo(() => {
    const out: Record<TaskStatus, Task[]> = { todo: [], doing: [], done: [] };
    for (const s of TASK_STATUSES) out[s] = tasks.byStatus[s].filter((t) => matchesFilter(t, filter, myUid));
    return out;
  }, [tasks.byStatus, filter, myUid]);
  const totalVisible = visible.todo.length + visible.doing.length + visible.done.length;

  const ctx = useMemo<TasksContextValue>(
    () => ({ teamId, tasks, actions, search, taskHref, closePanel, announce, moveToTop, openCreate }),
    [teamId, tasks, actions, search, taskHref, closePanel, announce, moveToTop, openCreate],
  );

  const activeTask = activeId ? byId.get(activeId) : undefined;
  const emptyFilterTitle = (value: string) =>
    value === "none"
      ? "담당 없는 할 일이 없어요"
      : value === "me"
        ? "내가 맡은 할 일이 없어요"
        : `${memberById(value)?.nickname ?? "이 팀원"}님이 맡은 할 일이 없어요`;

  /* ── 그리기 ────────────────────────────────────────── */
  let boardBody: ReactNode;
  if (tasks.status === "loading") {
    boardBody = (
      <div className={styles.board} aria-busy="true">
        {TASK_STATUSES.map((s) => (
          <section key={s} className={styles.column} aria-label={`${STATUS_LABEL[s]} 불러오는 중`}>
            <h2 className={styles.columnHead}>{STATUS_LABEL[s]}</h2>
            <div className={styles.skeletonStack}>
              <Skeleton variant="card" height={104} />
              <Skeleton variant="card" height={104} />
              <Skeleton variant="card" height={104} />
            </div>
          </section>
        ))}
      </div>
    );
  } else if (tasks.status === "error") {
    boardBody = (
      <div className={styles.boardMessage} role="alert">
        <EmptyState
          icon={<CircleAlert {...ICON} />}
          title="역할분담을 불러오지 못했어요"
          description="잠시 뒤 다시 시도해 주세요."
          action={
            <Button variant="secondary" icon={<RotateCw {...ICON} aria-hidden="true" />} onClick={tasks.retry}>
              다시 시도
            </Button>
          }
        />
      </div>
    );
  } else if (tasks.tasks.length === 0) {
    boardBody = (
      <div className={styles.boardMessage}>
        <EmptyState
          title="아직 할 일이 없어요"
          action={
            <div className={styles.emptyActions}>
              <Button icon={<Plus {...ICON} aria-hidden="true" />} onClick={() => openCreate()}>
                할 일 추가
              </Button>
              <div className={styles.suggestions} aria-label="예시로 시작하기">
                {SUGGESTIONS.map((s) => (
                  <button key={s} type="button" className={styles.chip} onClick={() => openCreate(s)}>
                    {s}
                  </button>
                ))}
              </div>
            </div>
          }
        />
      </div>
    );
  } else if (filterOn && totalVisible === 0) {
    boardBody = (
      <div className={styles.boardMessage}>
        <EmptyState
          icon={<SearchX {...ICON} />}
          title={filter.q.trim() ? `“${filter.q.trim()}”에 맞는 할 일이 없어요` : emptyFilterTitle(assignee)}
          action={
            <Button variant="secondary" onClick={clearFilter}>
              필터 지우기
            </Button>
          }
        />
      </div>
    );
  } else {
    boardBody = (
      <DndContext
        sensors={sensors}
        collisionDetection={collision}
        onDragStart={onDragStart}
        onDragOver={onDragOver}
        onDragEnd={onDragEnd}
        onDragCancel={onDragCancel}
        accessibility={{
          announcements: {
            onDragStart: ({ active }) => `“${byId.get(String(active.id))?.title ?? ""}” 카드를 집었어요.`,
            onDragOver: ({ over }) => {
              const s = statusOfOver(over?.id);
              return s ? `${STATUS_LABEL[s]} 열 위에 있어요.` : "놓을 곳이 없어요.";
            },
            onDragEnd: ({ over }) => {
              const s = statusOfOver(over?.id);
              return s ? `${STATUS_LABEL[s]} 열에 놓았어요.` : "옮기지 않았어요.";
            },
            onDragCancel: () => "옮기기를 취소했어요.",
          },
          screenReaderInstructions: { draggable: "카드 메뉴에서 열을 골라 옮길 수 있어요." },
        }}
      >
        <div className={styles.board}>
          {TASK_STATUSES.map((s) => {
            const list = visible[s];
            const selectedHidden = s === "done" && selectedId !== null && list.findIndex((t) => t.id === selectedId) >= DONE_PREVIEW;
            const showAll = s !== "done" || doneExpanded || filterOn || selectedHidden;
            const shown = showAll ? list : list.slice(0, DONE_PREVIEW);
            return (
              <KanbanColumn
                key={s}
                status={s}
                count={list.length}
                highlighted={activeId !== null && overStatus === s}
                hiddenCount={list.length - shown.length}
                expanded={s === "done" && doneExpanded && list.length > DONE_PREVIEW && !filterOn}
                onToggleExpand={() => setDoneExpanded((v) => !v)}
                filtered={filterOn}
                onAdd={() => openCreate()}
              >
                {shown.map((t) => (
                  <li key={t.id} className={styles.cardItem}>
                    <KanbanCard
                      task={t}
                      assignee={memberById(t.assigneeUid)}
                      selected={t.id === selectedId}
                      saving={tasks.pendingIds.has(t.id)}
                      now={now}
                      href={taskHref(t.id)}
                      archiveBlock={myUid ? archiveBlockReason(t, myUid) : "로그인이 필요해요"}
                      onMove={onMenuMove}
                      onChangeAssignee={onChangeAssignee}
                      onArchive={onArchive}
                    />
                  </li>
                ))}
              </KanbanColumn>
            );
          })}
        </div>
        <DragOverlay dropAnimation={null}>{activeTask ? <KanbanCardGhost task={activeTask} assignee={memberById(activeTask.assigneeUid)} /> : null}</DragOverlay>
      </DndContext>
    );
  }

  const progress = tasks.progress;
  return (
    <TasksContext.Provider value={ctx}>
      <div className={styles.page}>
        <TeamPageTitle page="역할분담" />
        <div>
          <PageHeader
            eyebrow={team.name}
            title="역할분담"
            description={
              tasks.status === "ready" && progress.total > 0 ? (
                <span className={styles.progress}>
                  전체 진행률 <strong className="tabular">{progress.percent}%</strong> · {progress.total}개 중 {progress.done}개 완료
                </span>
              ) : undefined
            }
            actions={
              <Button icon={<Plus {...ICON} aria-hidden="true" />} onClick={() => openCreate()}>
                할 일 추가
              </Button>
            }
          />
          <div className={styles.toolbar} role="search" aria-label="할 일 찾기">
            <div className={styles.searchBox}>
              <Search size={16} strokeWidth={1.75} aria-hidden="true" className={styles.searchIcon} />
              <label htmlFor="task-search" className="sr-only">
                할 일 검색
              </label>
              <input
                id="task-search"
                type="search"
                className={styles.searchInput}
                placeholder="할 일 검색"
                value={qInput}
                maxLength={60}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && qInput) {
                    e.preventDefault();
                    onQueryChange("");
                  }
                }}
              />
            </div>
            <label htmlFor="task-assignee" className="sr-only">
              담당자
            </label>
            <select id="task-assignee" className={styles.select} value={assignee} onChange={(e) => setAssignee(e.target.value)}>
              <option value="">전체 팀원</option>
              <option value="none">담당 없음</option>
              {members.map((m) => (
                <option key={m.uid} value={m.uid === myUid ? "me" : m.uid}>
                  {m.uid === myUid ? `${m.nickname} (나)` : m.nickname}
                </option>
              ))}
            </select>
            <button
              type="button"
              className={[styles.toggle, assignee === "me" ? styles.toggleOn : ""].join(" ")}
              aria-pressed={assignee === "me"}
              onClick={() => setAssignee(assignee === "me" ? "" : "me")}
            >
              <UserRound size={16} strokeWidth={1.75} aria-hidden="true" />
              {me ? "내 할 일만" : "나"}
            </button>
            {filterOn ? (
              <button type="button" className={styles.linkButton} onClick={clearFilter}>
                필터 지우기
              </button>
            ) : null}
            <div className={styles.toolbarEnd}>
              <Button variant="ghost" icon={<Archive {...ICON} aria-hidden="true" />} onClick={() => setArchiveOpen(true)}>
                보관함{tasks.archived.length > 0 ? ` ${tasks.archived.length}` : ""}
              </Button>
            </div>
          </div>
        </div>

        <div className={styles.workspace}>
          {boardBody}
          <aside className={[styles.panel, selectedId ? styles.panelOpen : ""].join(" ")} aria-label="할 일 상세">
            {children}
          </aside>
        </div>

        <p className="sr-only" aria-live="polite">
          {liveMessage}
        </p>
        <TaskCreateDialog
          open={dialogOpen}
          initialTitle={createTitle}
          onClose={closeCreate}
          onCreated={(id, title) => {
            setCreateOpen(false);
            announce(`${quoted(title, "을/를")} 추가했어요.`);
            router.push(taskHref(id), { scroll: false });
          }}
        />
        <ArchiveDialog open={archiveOpen} onClose={() => setArchiveOpen(false)} />
        <ReopenDialog
          target={reopen}
          onClose={() => setReopen(null)}
          onConfirm={(reason) => {
            if (reopen) move(reopen.task, reopen.to, reopen.order, reason);
            setReopen(null);
          }}
        />
        <CompletionNoteDialog
          target={proof}
          onClose={() => setProof(null)}
          onConfirm={(note) => {
            if (proof) move(proof.task, "done", proof.order, undefined, note);
            setProof(null);
          }}
        />
      </div>
    </TasksContext.Provider>
  );
}


/** 완료에서 되돌리는 이유 (기록에 남는다) */
function ReopenDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: { task: Task; to: TaskStatus } | null;
  onClose: () => void;
  onConfirm: (reason: string) => void;
}) {
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setReason("");
    setError(null);
    onClose();
  };
  const submit = () => {
    const r = reason.trim();
    if (!r) {
      setError("완료에서 되돌리는 이유를 적어 주세요.");
      return;
    }
    setReason("");
    setError(null);
    onConfirm(r);
  };
  return (
    <Dialog
      open={target !== null}
      onClose={close}
      title="완료를 취소할까요?"
      description={target ? `${quoted(target.task.title, "을/를")} ${STATUS_LABEL[target.to]} 열로 되돌려요.` : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button onClick={submit}>되돌리기</Button>
        </>
      }
    >
      <TextField
        label="되돌리는 이유"
        value={reason}
        maxLength={100}
        showCount
        error={error}
        placeholder="예: 검토에서 고칠 곳이 나왔어요"
        onChange={(e) => {
          setReason(e.target.value);
          if (error) setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        }}
      />
      <MoreRules>
        <p>이유는 활동 기록에 남아요.</p>
      </MoreRules>
    </Dialog>
  );
}

/** 마감이 지난 맡은 일을 완료할 때 결과 설명 (2차 검수 N3). 결과물 링크를 올렸다면 묻지 않는다 */
function CompletionNoteDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: { task: Task } | null;
  onClose: () => void;
  onConfirm: (note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setNote("");
    setError(null);
    onClose();
  };
  const submit = () => {
    const n = note.trim();
    if ([...n].length < COMPLETION_NOTE_MIN) {
      setError(`무엇을 어디에 했는지 ${COMPLETION_NOTE_MIN}자 이상 적어 주세요. (지금 ${[...n].length}자)`);
      return;
    }
    setNote("");
    setError(null);
    onConfirm(n);
  };
  return (
    <Dialog
      open={target !== null}
      onClose={close}
      title="결과를 남기고 완료할까요?"
      description={
        target ? `${quoted(target.task.title, "은/는")} 마감이 지나서 무엇을 했는지 적어야 완료돼요.` : undefined
      }
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            취소
          </Button>
          <Button onClick={submit}>완료하기</Button>
        </>
      }
    >
      <TextField
        multiline
        rows={3}
        label="결과 설명"
        value={note}
        maxLength={300}
        showCount
        error={error}
        placeholder="예: 조사 결과를 팀 드라이브 “자료 조사” 폴더에 표 3장으로 정리했어요"
        onChange={(e) => {
          setNote(e.target.value);
          if (error) setError(null);
        }}
      />
      <MoreRules>
        <p>결과물 링크를 올리면 설명 없이도 완료돼요.</p>
        <p>설명은 할 일과 활동 기록에 남아요.</p>
      </MoreRules>
    </Dialog>
  );
}
