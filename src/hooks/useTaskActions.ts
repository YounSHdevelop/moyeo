"use client";

// 할 일 쓰기 동작 (6.8 컴포넌트 → Hook → Service). 쓰기는 서버 API로 가고(보안 리뷰 C2 · C3),
// 화면은 낙관적 반영(src/lib/optimistic.ts)으로 먼저 바뀌며 서버가 거부하면 원래 값으로 돌아간다 → 여기서는 실패 토스트만(6.10).
import { useMemo } from "react";
import { useToast } from "@/components/ui/Toast";
import type { LinkInput } from "@/domain/task";
import type { Ms, Task, TaskStatus, Uid } from "@/domain/types";
import { getClientDb } from "@/lib/firebase/client";
import * as svc from "@/services/taskService";
import { useAuth } from "./useAuth";

export const MOVE_FAILED = "옮기지 못했어요. 원래 자리로 되돌렸어요.";
export const SAVE_FAILED = "저장하지 못했어요. 내용은 그대로 두었어요.";

export interface TaskActions {
  uid: Uid | null;
  create: (input: svc.NewTaskInput) => { id: string; committed: Promise<boolean> } | null;
  /** 완료에서 되돌릴 때는 reason(이유)이 필요하다 — 완료한 담당자만 (보안 리뷰 C2). 늦은 완료는 note(결과 설명) */
  move: (task: Task, to: TaskStatus, order: number, reason?: string, note?: string) => Promise<boolean>;
  assign: (task: Task, assigneeUid: Uid | null) => Promise<boolean>;
  accept: (task: Task) => Promise<boolean>;
  decline: (task: Task, reason: string) => Promise<boolean>;
  setDue: (task: Task, dueAt: Ms | null, reason?: string) => Promise<boolean>;
  leaderAction: (task: Task, input: svc.LeaderActionInput) => Promise<boolean>;
  raiseDispute: (task: Task, reason: string) => Promise<boolean>;
  agreeDispute: (task: Task) => Promise<boolean>;
  withdrawDispute: (task: Task) => Promise<boolean>;
  edit: (task: Task, patch: { title?: string; description?: string }) => Promise<boolean>;
  addLink: (task: Task, input: LinkInput) => Promise<boolean>;
  removeLink: (task: Task, linkId: string) => Promise<boolean>;
  archive: (task: Task) => Promise<boolean>;
  restore: (task: Task) => Promise<boolean>;
  addComment: (task: Task, body: string) => Promise<boolean>;
  editComment: (task: Task, commentId: string, body: string) => Promise<boolean>;
  deleteComment: (task: Task, commentId: string) => Promise<boolean>;
}

/** 대시보드 "내 할 일"의 수락 · 거절 버튼도 이 훅을 쓰면 된다 */
export function useTaskActions(teamId: string): TaskActions {
  const { user } = useAuth();
  const toast = useToast();
  const uid = user?.uid ?? null;

  return useMemo<TaskActions>(() => {
    const db = getClientDb();
    const actor = uid ? { teamId, uid } : null;
    const run = async (p: (a: svc.TaskActor) => Promise<void>, failMessage = SAVE_FAILED): Promise<boolean> => {
      if (!actor) return false;
      try {
        await p(actor);
        return true;
      } catch (e) {
        console.warn("[taskService] 쓰기 실패", svc.firestoreErrorCode(e));
        toast.error(`${failMessage} ${svc.writeErrorHint(e)}`);
        return false;
      }
    };
    return {
      uid,
      create: (input) => {
        if (!actor) return null;
        const r = svc.createTask(db, actor, input);
        return { id: r.id, committed: run(() => r.committed) };
      },
      move: (task, to, order, reason, note) => run((a) => svc.moveTask(db, a, task, to, order, reason, note), MOVE_FAILED),
      assign: (task, assigneeUid) => run((a) => svc.assignTask(db, a, task, assigneeUid)),
      accept: (task) => run((a) => svc.acceptTask(db, a, task)),
      decline: (task, reason) => run((a) => svc.declineTask(db, a, task, reason)),
      setDue: (task, dueAt, reason) => run((a) => svc.setDue(db, a, task, dueAt, reason)),
      leaderAction: (task, input) => run((a) => svc.leaderAction(db, a, task, input)),
      raiseDispute: (task, reason) => run((a) => svc.raiseDispute(db, a, task, reason)),
      agreeDispute: (task) => run((a) => svc.agreeDispute(db, a, task)),
      withdrawDispute: (task) => run((a) => svc.withdrawDispute(db, a, task)),
      edit: (task, patch) => run((a) => svc.editTask(db, a, task, patch)),
      addLink: (task, input) => run((a) => svc.addLink(db, a, task, input)),
      removeLink: (task, linkId) => run((a) => svc.removeLink(db, a, task, linkId)),
      archive: (task) => run((a) => svc.archiveTask(db, a, task)),
      restore: (task) => run((a) => svc.restoreTask(db, a, task)),
      addComment: (task, body) => run((a) => svc.addComment(db, a, task, body).committed, "의견을 보내지 못했어요. 쓴 내용은 입력칸에 그대로 두었어요."),
      editComment: (task, commentId, body) => run((a) => svc.editComment(db, a, task.id, commentId, body)),
      deleteComment: (task, commentId) => run((a) => svc.deleteComment(db, a, task, commentId)),
    };
  }, [teamId, uid, toast]);
}
