"use client";

// 시작하기 3단계 (UX 리뷰 2): 새 팀의 대시보드 맨 위에 "무엇부터" 순서를 보여 준다.
// ① 팀원 초대(2명 이상) ② 회의 시간 맞추기(일정 또는 회의 1개 이상) ③ 할 일 만들기(할 일 1개 이상).
// 셋 다 끝나거나 닫기를 누르면 카드가 사라진다(닫기는 이 브라우저 · 팀별로 기억).
// 데이터는 대시보드가 이미 구독하는 할 일 · 팀원과 일정 · 회의 구독만 쓴다.
// 카드가 보이는 동안 아래 빈 카드들은 같은 버튼(초대 링크 복사 · 할 일)을 숨긴다 → Dashboard가 useStartSteps로 판단을 나눠 쓴다.
import { CircleCheck, Link as LinkIcon, X } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useCopyInvite } from "@/hooks/useCopyInvite";
import { useMeetings } from "@/hooks/useMeetings";
import { useSchedules } from "@/hooks/useSchedule";
import type { TasksState } from "@/hooks/useTasks";
import { useTeam } from "@/hooks/useTeam";
import styles from "./StartCard.module.css";

interface Step {
  key: string;
  title: string;
  hint: string;
  done: boolean;
  doneText: string;
  action: ReactNode;
}

const dismissKey = (teamId: string) => `moyeo:start-dismissed:${teamId}`;

function readDismissed(teamId: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(dismissKey(teamId)) === "1";
  } catch {
    return false;
  }
}

export interface StartState {
  visible: boolean;
  steps: Step[];
  doneCount: number;
  dismiss: () => void;
}

/** 시작하기 카드를 보일지 · 단계 상태 (대시보드가 한 번 계산해 카드와 빈 카드들에 나눠 준다) */
export function useStartSteps(tasks: TasksState): StartState {
  const { team, teamId, members } = useTeam();
  const copyInvite = useCopyInvite();
  const schedules = useSchedules(teamId);
  const meetings = useMeetings(teamId);
  const base = `/teams/${teamId}`;
  const [dismissed, setDismissed] = useState<{ teamId: string; value: boolean }>(() => ({ teamId, value: readDismissed(teamId) }));
  if (dismissed.teamId !== teamId) setDismissed({ teamId, value: readDismissed(teamId) });
  const dismiss = useCallback(() => {
    try {
      window.localStorage.setItem(dismissKey(teamId), "1");
    } catch {
      // 저장이 막혀 있어도 이번 화면에서는 닫는다
    }
    setDismissed({ teamId, value: true });
  }, [teamId]);

  const steps: Step[] = [
    {
      key: "invite",
      title: "팀원 초대하기",
      hint: "초대 링크를 단톡방에 보내 주세요.",
      done: members.length >= 2,
      doneText: `팀원 ${members.length}명`,
      action: (
        <Button variant="secondary" icon={<LinkIcon size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => void copyInvite(team)}>
          초대 링크 복사
        </Button>
      ),
    },
    {
      key: "schedule",
      title: "회의 시간 맞추기",
      hint: "각자 되는 시간을 칠하면 겹치는 시간이 보여요.",
      done: schedules.schedules.length > 0 || meetings.data.length > 0,
      doneText: schedules.schedules.length > 0 ? "일정을 만들었어요" : "회의를 만들었어요",
      action: (
        <ButtonLink href={`${base}/schedule?new=1`} variant="secondary">
          일정 만들기
        </ButtonLink>
      ),
    },
    {
      key: "task",
      title: "할 일 만들기",
      hint: "누가 무엇을 언제까지 할지 나눠요.",
      done: tasks.all.length > 0,
      doneText: "할 일을 만들었어요",
      action: (
        <ButtonLink href={`${base}/tasks?new=1`} variant="secondary">
          할 일 추가
        </ButtonLink>
      ),
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  // 불러오는 중이거나 실패하면 그리지 않는다(잠깐 보였다 사라지는 깜빡임 방지)
  const ready = team.status === "active" && tasks.status === "ready" && schedules.status === "ready" && meetings.status === "ready";
  return { visible: ready && !dismissed.value && doneCount < steps.length, steps, doneCount, dismiss };
}

export function StartCard({ start }: { start: StartState }) {
  if (!start.visible) return null;
  const { steps, doneCount, dismiss } = start;
  return (
    <Card className={styles.card} aria-labelledby="card-start">
      <CardHeader
        id="card-start"
        title="시작하기"
        action={
          <span className={styles.headActions}>
            <span className={styles.count}>3단계 중 {doneCount}단계 끝남</span>
            <Button
              variant="ghost"
              size="sm"
              iconOnly
              aria-label="시작하기 카드 닫기"
              title="닫기 (이 브라우저에서 다시 보이지 않아요)"
              icon={<X size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={dismiss}
            />
          </span>
        }
      />
      <ol className={styles.steps}>
        {steps.map((s, i) => (
          <li key={s.key} className={[styles.step, s.done ? styles.done : ""].filter(Boolean).join(" ")}>
            <span className={styles.marker} aria-hidden="true">
              {s.done ? <CircleCheck size={22} strokeWidth={1.75} /> : <span className={styles.number}>{i + 1}</span>}
            </span>
            <span className={styles.text}>
              <span className={styles.title}>{s.title}</span>
              <span className={styles.hint}>{s.done ? s.doneText : s.hint}</span>
            </span>
            {s.done ? <span className={styles.doneLabel}>끝남</span> : <span className={styles.action}>{s.action}</span>}
          </li>
        ))}
      </ol>
    </Card>
  );
}
