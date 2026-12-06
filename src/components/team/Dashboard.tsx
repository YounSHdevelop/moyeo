"use client";

// 대시보드 (4.4 화면 2 · 3.2 B1~B6). 머리말 → 경고 진행 배너 → 3열 격자 카드 6개.
// 할 일은 한 번만 구독해서 D-day 진행률 · 내 할 일 · 팀원 현황이 함께 쓴다(6.9). 카드마다 로딩 · 빈 상태 · 오류를 따로 둔다.
// 팀 삭제 유예 배너는 TeamShell이 모든 화면 위에 띄운다(4.5). 여기서 다시 만들지 않는다.
import { PencilLine, Plus, Vote } from "lucide-react";
import { useState } from "react";
import { ActiveCaseBanner } from "@/components/case/ActiveCaseBanner";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import { dday, formatDate } from "@/domain/date";
import { useAuth } from "@/hooks/useAuth";
import { useMarkNoticeRead } from "@/hooks/useActivity";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import { useTasks, type TasksState } from "@/hooks/useTasks";
import { displayName, useTeam } from "@/hooks/useTeam";
import { getClientDb } from "@/lib/firebase/client";
import { NOTICE_MAX, setPinnedNotice } from "@/services/dashboardService";
import { firestoreErrorCode, writeErrorHint } from "@/services/taskService";
import { ActivityCard } from "./dashboard/ActivityCard";
import { CardError, CardLoading } from "./dashboard/CardStates";
import { MembersCard } from "./dashboard/MembersCard";
import { MyTasksCard } from "./dashboard/MyTasksCard";
import { StartCard, useStartSteps } from "./dashboard/StartCard";
import { VotesCard } from "./dashboard/VotesCard";
import styles from "./Dashboard.module.css";

const ICON = { size: 20, strokeWidth: 1.75 } as const;

export function Dashboard() {
  const { team, teamId } = useTeam();
  const tasks = useTasks(teamId);
  const start = useStartSteps(tasks);
  const base = `/teams/${teamId}`;
  const active = team.status === "active";
  return (
    <PageBody>
      <TeamPageTitle page="대시보드" />
      <PageHeader
        eyebrow={team.name}
        title="대시보드"
        description={team.course || undefined}
        actions={
          active ? (
            <>
              <ButtonLink href={`${base}/votes?new=agenda`} variant="secondary" icon={<Vote {...ICON} aria-hidden="true" />}>
                투표 만들기
              </ButtonLink>
              <ButtonLink href={`${base}/tasks?new=1`} icon={<Plus {...ICON} aria-hidden="true" />}>
                할 일 추가
              </ButtonLink>
            </>
          ) : undefined
        }
      />
      <div className={styles.banner}>
        <ActiveCaseBanner />
      </div>
      <StartCard start={start} />
      <div className={styles.grid}>
        <DdayCard tasks={tasks} />
        <NoticeCard />
        <MyTasksCard tasks={tasks} hideEmptyAction={start.visible} />
        <VotesCard />
        <MembersCard tasks={tasks} hideEmptyAction={start.visible} />
        <ActivityCard />
      </div>
    </PageBody>
  );
}

/** ① D-day · 진행률 (B1) */
function DdayCard({ tasks }: { tasks: TasksState }) {
  const { team, teamId, isLeader } = useTeam();
  const now = useNow();
  const cls = [styles.card, styles.wide].join(" ");
  const progress = tasks.progress;

  const progressBlock =
    tasks.status === "loading" ? (
      <CardLoading rows={2} />
    ) : tasks.status === "error" ? (
      <CardError onRetry={tasks.retry} message="진행률을 불러오지 못했어요" />
    ) : progress.percent === null ? (
      <p className={styles.progressText}>할 일을 만들면 진행률이 보여요</p>
    ) : (
      <>
        <p className={styles.progressText} id="dash-progress-label">
          전체 진행률 <strong className={styles.progressStrong}>{progress.percent}%</strong> · {progress.total}개 중 {progress.done}개 완료
        </p>
        <div
          className={styles.progressBar}
          role="progressbar"
          aria-labelledby="dash-progress-label"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress.percent}
          aria-valuetext={`${progress.total}개 중 ${progress.done}개 완료, ${progress.percent}%`}
        >
          {/* 진행 막대 폭은 데이터 값이라 CSS 변수로만 넘긴다 */}
          <span className={styles.progressFill} style={{ ["--progress" as string]: `${progress.percent}%` }} />
        </div>
      </>
    );

  if (team.dueAt === null) {
    return (
      <Card className={cls} aria-labelledby="card-dday">
        <CardHeader id="card-dday" title="최종 발표" />
        <div className={styles.ddayEmpty}>
          <EmptyState
            compact
            title="발표일을 정하면 D-day가 보여요"
            description={isLeader ? undefined : "발표일은 팀장이 정할 수 있어요."}
            action={
              isLeader ? (
                <ButtonLink href={`/teams/${teamId}/settings#team-info`} variant="secondary">
                  발표일 정하기
                </ButtonLink>
              ) : undefined
            }
          />
        </div>
        <div className={styles.ddayBottom}>{progressBlock}</div>
      </Card>
    );
  }
  const d = dday(team.dueAt, now);
  return (
    <Card className={cls} aria-labelledby="card-dday">
      <CardHeader id="card-dday" title="최종 발표" />
      <p className={styles.ddayTop}>{formatDate(team.dueAt)}</p>
      <p className={styles.ddayNumber} aria-label={d.phase === "before" ? `발표까지 ${d.days}일 남음` : d.label}>
        {d.label}
      </p>
      {d.phase === "after" ? (
        <p className={styles.ddayAfter}>
          <ButtonLink href={`/teams/${teamId}/report`} variant="secondary">
            리포트 보기
          </ButtonLink>
        </p>
      ) : null}
      <div className={styles.ddayBottom}>
        {progressBlock}
        <p className={styles.goal}>
          <span className={styles.goalLabel}>이번 주 목표</span>
          <span>{team.weeklyGoal || "아직 정하지 않았어요"}</span>
        </p>
      </div>
    </Card>
  );
}

/** ② 고정 공지 (B2): 누구나 쓰고 바꿀 수 있고(200자), 바꾸면 읽음이 초기화된다. 본 사람은 읽음에 자동으로 더해진다 */
function NoticeCard() {
  const { team, teamId, members, memberById } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const notice = team.pinnedNotice;
  const active = team.status === "active";
  const online = useOnline();
  const [editing, setEditing] = useState(false);
  useMarkNoticeRead(teamId, uid, notice, active);

  const readCount = notice ? notice.readBy.filter((u) => team.memberUids.includes(u)).length : 0;
  const canEdit = active && uid !== null;

  return (
    <Card className={styles.card} aria-labelledby="card-notice">
      <CardHeader
        id="card-notice"
        title="고정 공지"
        action={
          canEdit && notice ? (
            <Button variant="ghost" className={styles.headerLink} icon={<PencilLine size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setEditing(true)} disabled={!online}>
              공지 고치기
            </Button>
          ) : undefined
        }
      />
      {notice ? (
        <>
          <p className={styles.noticeBy}>
            {displayName(memberById(notice.byUid))}
            {team.leaderUid === notice.byUid ? " (팀장)" : ""}
          </p>
          <p className={styles.noticeText}>{notice.text}</p>
          <p className={styles.noticeMeta}>
            <span>{formatDate(notice.at)}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular" aria-live="polite">
              읽음 {readCount}/{members.length}명
            </span>
          </p>
        </>
      ) : (
        <div className={styles.cardBody}>
          <EmptyState
            compact
            title="고정된 공지가 없어요"
            action={
              canEdit ? (
                <Button variant="secondary" icon={<PencilLine size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setEditing(true)} disabled={!online}>
                  공지 올리기
                </Button>
              ) : undefined
            }
          />
        </div>
      )}
      {editing ? <NoticeDialog initial={notice?.text ?? ""} onClose={() => setEditing(false)} /> : null}
    </Card>
  );
}

function NoticeDialog({ initial, onClose }: { initial: string; onClose: () => void }) {
  const { teamId } = useTeam();
  const { user } = useAuth();
  const toast = useToast();
  const [text, setText] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const submit = async () => {
    const body = text.trim();
    if (!body) {
      setError("공지 내용을 입력해 주세요.");
      return;
    }
    if (Array.from(body).length > NOTICE_MAX) {
      setError(`공지는 ${NOTICE_MAX}자까지 쓸 수 있어요.`);
      return;
    }
    if (!user) return;
    setPending(true);
    try {
      await setPinnedNotice(getClientDb(), teamId, user.uid, body);
      toast.success(initial ? "공지를 고쳤어요." : "공지를 올렸어요.");
      onClose();
    } catch (e) {
      console.warn("[NoticeDialog] 저장 실패", firestoreErrorCode(e));
      toast.error(`저장하지 못했어요. ${writeErrorHint(e)}`);
      setPending(false);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={initial ? "공지 고치기" : "공지 올리기"}
      description={initial ? "공지를 고치면 읽음 수를 다시 0부터 세어요." : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            취소
          </Button>
          <Button loading={pending} onClick={() => void submit()}>
            {initial ? "저장" : "공지 올리기"}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <TextField
          multiline
          label="공지 내용"
          value={text}
          maxLength={NOTICE_MAX}
          showCount
          rows={4}
          error={error}
          onChange={(e) => {
            setText(e.target.value);
            if (error) setError(null);
          }}
        />
      </form>
    </Dialog>
  );
}
