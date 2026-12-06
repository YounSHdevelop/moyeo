"use client";

// 시작하기 3단계 (UX 리뷰 2): 새 팀의 대시보드 맨 위에 "무엇부터" 순서를 보여 준다.
// ① 팀원 초대(2명 이상) ② 회의 시간 맞추기(일정 1개 이상) ③ 할 일 만들기(할 일 1개 이상). 셋 다 끝나면 카드가 사라진다.
// 데이터는 대시보드가 이미 구독하는 할 일 · 팀원과 일정 구독(useSchedules)만 쓴다.
import { CircleCheck, Link as LinkIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { useCopyInvite } from "@/hooks/useCopyInvite";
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

export function StartCard({ tasks }: { tasks: TasksState }) {
  const { team, teamId, members } = useTeam();
  const copyInvite = useCopyInvite();
  const schedules = useSchedules(teamId);
  const base = `/teams/${teamId}`;

  // 불러오는 중이거나 실패하면 그리지 않는다(잠깐 보였다 사라지는 깜빡임 방지)
  if (team.status !== "active" || tasks.status !== "ready" || schedules.status !== "ready") return null;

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
      done: schedules.schedules.length > 0,
      doneText: "일정을 만들었어요",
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
  if (doneCount === steps.length) return null;

  return (
    <Card className={styles.card} aria-labelledby="card-start">
      <CardHeader id="card-start" title="시작하기" action={<span className={styles.count}>3단계 중 {doneCount}단계 끝남</span>} />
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
