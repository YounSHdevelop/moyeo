"use client";

// 경고 상세 (4.4 화면 8, S13). 보는 사람(올린 사람 · 동의한 사람 · 일반 팀원 · 대상자)에 따라 버튼이 다르다.
// 전체 톤은 주황(빨강 없음), 사실 중심 낱말만. 상태 판정은 서버가 하고 화면은 같은 규칙(domain/case)으로 미리 보여 준다.
import { ArrowLeft, CircleAlert, FileText, Info, RotateCw, ShieldAlert, ThumbsDown, ThumbsUp } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { MoreRules } from "@/components/ui/MoreRules";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { TeamPageTitle } from "@/components/layout/TeamPageTitle";
import {
  DEFENSE_MAX,
  caseTransition,
  caseViewerActions,
  currentDeadline,
  evidenceTaskIds,
  isCaseActive,
  referenceNotes,
} from "@/domain/case";
import { caseBadgeText, caseOutcomeText, shortDateTime } from "@/domain/caseView";
import { formatDateTime, formatRemaining } from "@/domain/date";
import { quoted, withJosa } from "@/domain/josa";
import type { Case, Meeting, Task, Vote } from "@/domain/types";
import { KICK_MIN_TEAM_SIZE, KICK_NO, KICK_YES, participantCount } from "@/domain/vote";
import { useAuth } from "@/hooks/useAuth";
import { useCase, useKickVote, useMyBallot } from "@/hooks/useCases";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import { useTeam } from "@/hooks/useTeam";
import { useTeamRecords } from "@/hooks/useTeamRecords";
import { ApiError, errorMessage } from "@/services/apiClient";
import {
  castKickBallot,
  closeCase,
  closeVote,
  openKickVote,
  saveDefense,
  secondCase,
  syncCase,
  withdrawCase,
} from "@/services/caseApi";
import { CASE_LIMIT_NOTICE, CaseStepper, DefenseText, EvidenceTable, ReasonBlock, ReferenceNotes, type NameOf } from "./CaseParts";
import styles from "./Case.module.css";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
const STALE_MESSAGE = "처리하지 못했어요. 다른 팀원이 방금 상태를 바꿨을 수 있어요.";

type ConfirmKind = "second" | "withdraw" | "close" | "vote";

export function CaseView({ caseId }: { caseId: string }) {
  const { teamId, team, memberById } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? null;
  const caseState = useCase(teamId, caseId);
  const records = useTeamRecords(teamId);
  const now = useNow(30_000);
  const raw = caseState.data;
  const voteState = useKickVote(teamId, raw?.voteId ?? null);
  const vote = voteState.data;

  const nameOf = useCallback<NameOf>(
    (u) => {
      if (!u) return "";
      const m = memberById(u);
      if (m) return m.nickname;
      return raw && u === raw.targetUid ? raw.targetNickname : "알 수 없는 사용자";
    },
    [memberById, raw],
  );

  // 시간 경과를 반영한 "지금의" 경고 (서버 동기화 전에도 화면이 기한을 넘기지 않게)
  const view = useMemo(() => {
    if (!raw) return null;
    const r = caseTransition(raw, { type: "tick" }, { now, memberUids: team.memberUids, tasks: records.tasks, vote: voteOutcome(vote, now) });
    return r.ok ? r.case : raw;
  }, [raw, now, team.memberUids, records.tasks, vote]);

  // 서버 동기화(#26): 처음 열 때 + 화면 계산이 저장된 상태와 달라졌을 때(기한 경과 · 근거 완료 · 투표 확정)
  const syncedKey = useRef<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const runSync = useCallback(async () => {
    setSyncing(true);
    try {
      await syncCase(teamId, caseId);
    } catch {
      // 실패해도 화면은 구독으로 맞춰진다
    } finally {
      setSyncing(false);
    }
  }, [teamId, caseId]);
  useEffect(() => {
    if (!raw || !view) return;
    const key = `${raw.status}>${view.status}`;
    const first = syncedKey.current === null;
    if (!first && (raw.status === view.status || syncedKey.current === key)) return;
    syncedKey.current = key;
    if (first && raw.status === view.status && !isCaseActive(raw.status)) return; // 끝난 사건은 동기화할 것이 없다
    void runSync();
  }, [raw, view, runSync]);

  if (caseState.status === "error" || records.status === "error") {
    return (
      <PageBody>
        <TeamPageTitle page="경고" />
        <Card>
          <EmptyState
            icon={<CircleAlert size={20} strokeWidth={1.75} />}
            title="경고 기록을 불러오지 못했어요"
            action={
              <Button
                variant="secondary"
                size="sm"
                icon={<RotateCw {...ICON} aria-hidden="true" />}
                onClick={() => {
                  caseState.retry();
                  records.retry();
                }}
              >
                다시 시도
              </Button>
            }
          />
        </Card>
      </PageBody>
    );
  }
  if (caseState.status === "loading" || records.status === "loading") return <CaseSkeleton />;
  if (!raw || !view) {
    return (
      <PageBody>
        <TeamPageTitle page="경고" />
        <Card>
          <EmptyState
            title="찾을 수 없는 경고예요"
            description="주소를 다시 확인해 주세요."
            action={
              <ButtonLink href={`/teams/${teamId}/report`} variant="secondary" size="sm">
                기여도 리포트 보기
              </ButtonLink>
            }
          />
        </Card>
      </PageBody>
    );
  }

  return (
    <CaseBody
      c={view}
      vote={vote}
      tasks={records.tasks}
      votes={records.votes}
      meetings={records.meetings}
      now={now}
      uid={uid}
      nameOf={nameOf}
      syncing={syncing}
      onSync={runSync}
    />
  );
}

/** 확정된 투표 → 상태 기계 입력 (서버 voteOutcomeOf와 같은 규칙) */
function voteOutcome(v: Vote | null, now: number) {
  if (!v) return null;
  if (v.status === "cancelled") return { outcome: "void_quorum" as const, closedAt: Math.min(now, v.closesAt) };
  if ((v.status !== "closed" && v.status !== "void") || !v.result) return null;
  return { outcome: v.result.outcome, closedAt: Math.min(v.result.finalizedAt, v.closesAt) };
}

interface BodyProps {
  c: Case;
  vote: Vote | null;
  tasks: Task[];
  votes: Vote[];
  meetings: Meeting[];
  now: number;
  uid: string | null;
  nameOf: NameOf;
  syncing: boolean;
  onSync: () => Promise<void>;
}

function CaseBody({ c, vote, tasks, votes, meetings, now, uid, nameOf, syncing, onSync }: BodyProps) {
  const { teamId, team } = useTeam();
  const toast = useToast();
  const online = useOnline();
  const [confirm, setConfirm] = useState<ConfirmKind | null>(null);
  const [pending, setPending] = useState<ConfirmKind | "defense" | "ballot" | null>(null);
  const [stale, setStale] = useState(false);

  const target = nameOf(c.targetUid);
  const isTarget = uid === c.targetUid;
  const active = isCaseActive(c.status);
  const actions = caseViewerActions(c, uid ?? "", { now, memberUids: team.memberUids, tasks, vote: voteOutcome(vote, now) });
  const notes = useMemo(() => referenceNotes(c.targetUid, tasks, votes, now, meetings), [c.targetUid, tasks, votes, now, meetings]);
  const outcome = caseOutcomeText(c, nameOf, tasks, isTarget);
  const firstTask = evidenceTaskIds(c)[0];
  const firstTaskLabel = c.evidence.find((e) => e.refId === firstTask)?.label;

  async function run(kind: ConfirmKind | "defense", fn: () => Promise<unknown>, success: string): Promise<boolean> {
    if (pending) return false;
    setPending(kind);
    setStale(false);
    try {
      await fn();
      toast.success(success);
      return true;
    } catch (e) {
      if (e instanceof ApiError && (e.code === "CASE_WRONG_STATE" || e.code === "TEAM_TOO_SMALL")) setStale(true);
      if (!(e instanceof ApiError && e.code === "VALIDATION_FAILED")) toast.error(e instanceof ApiError && e.code === "CASE_WRONG_STATE" ? STALE_MESSAGE : errorMessage(e));
      if (e instanceof ApiError && e.code === "VALIDATION_FAILED") throw e;
      return false;
    } finally {
      setPending(null);
      setConfirm(null);
    }
  }

  const confirmCopy: Record<ConfirmKind, { title: string; body: string; rules: string[]; ok: string; action: () => Promise<unknown>; done: string }> = {
    second: {
      title: `${target}님 경고에 동의할까요?`,
      body: "동의하면 해명 기간이 시작돼요.",
      rules: ["근거가 지금 기록으로 고정돼요.", "동의한 사실과 이름은 기록과 기여도 리포트에 남아요."],
      ok: "동의하기",
      action: () => secondCase(teamId, c.id),
      done: "동의했어요. 해명 기간이 시작됐어요.",
    },
    withdraw: {
      title: "경고를 거둘까요?",
      body: `거두면 7일 동안 ${target}님에게 새 경고를 올릴 수 없어요.`,
      rules: ["이번 근거는 다시 쓸 수 없어요."],
      ok: "거두기",
      action: () => withdrawCase(teamId, c.id),
      done: "경고를 거뒀어요.",
    },
    close: {
      title: "경고를 끝낼까요?",
      body: "끝내면 경고가 풀린 것으로 기록돼요.",
      rules: [`7일 동안 ${target}님에게 새 경고를 올릴 수 없어요.`, "이번 근거는 다시 쓸 수 없어요."],
      ok: "끝내기",
      action: () => closeCase(teamId, c.id),
      done: "경고를 끝냈어요.",
    },
    vote: {
      title: "내보내기 투표를 열까요?",
      body: `${target}님을 뺀 ${team.memberUids.filter((u) => u !== c.targetUid).length}명이 모두 찬성해야 통과돼요.`,
      rules: ["48시간 동안 이름 비공개로 투표해요.", "한 명이라도 반대하거나 투표하지 않으면 통과되지 않아요.", "투표가 열리면 경고를 거둘 수 없어요."],
      ok: "투표 열기",
      action: () => openKickVote(teamId, c.id),
      done: "내보내기 투표를 열었어요.",
    },
  };
  const dialog = confirm ? confirmCopy[confirm] : null;
  const deadline = currentDeadline(c);

  return (
    <PageBody>
      <TeamPageTitle page={isTarget ? "내 경고" : `${c.targetNickname}님 경고`} />
      <ButtonLink href={`/teams/${teamId}/report`} variant="ghost" size="sm" className={styles.backLink} icon={<ArrowLeft {...ICON} aria-hidden="true" />}>
        기여도 리포트로 돌아가기
      </ButtonLink>
      <PageHeader
        eyebrow={team.name}
        title={isTarget ? "내 경고" : `${target}님 경고`}
        description={`${formatDateTime(c.proposedAt)} · ${nameOf(c.proposerUid)}님이 올림`}
        actions={
          <div className={styles.headBadges} aria-live="polite">
            {syncing ? <span className={styles.syncing}>최신 상태 확인 중</span> : null}
            <StatusBadge kind={active ? "case" : "closed"}>{caseBadgeText(c, now, formatRemaining)}</StatusBadge>
          </div>
        }
      />
      <p className={styles.limitNotice}>
        <Info size={16} strokeWidth={1.75} aria-hidden="true" />
        {CASE_LIMIT_NOTICE}
      </p>

      <CaseStepper c={c} nameOf={nameOf} />

      {stale ? (
        <div className={styles.staleAlert} role="alert">
          <CircleAlert size={18} strokeWidth={1.75} aria-hidden="true" />
          <span>{STALE_MESSAGE}</span>
          <Button size="sm" variant="secondary" icon={<RotateCw {...ICON} aria-hidden="true" />} onClick={() => void onSync().then(() => setStale(false))}>
            다시 불러오기
          </Button>
        </div>
      ) : null}

      <div className={styles.layout}>
        <div className={styles.main}>
          {outcome ? (
            <p className={[styles.outcome, c.status === "passed" ? styles.outcomePassed : ""].join(" ")} role="status">
              {outcome}
            </p>
          ) : null}

          {c.status === "voting" || (vote && c.voteId) ? (
            <KickVotePanel c={c} vote={vote} now={now} uid={uid} nameOf={nameOf} online={online} onSync={onSync} />
          ) : null}

          <ReasonBlock c={c} nameOf={nameOf} />
          <EvidenceTable c={c} tasks={tasks} now={now} teamId={teamId} />
          <ReferenceNotes notes={notes} />

          <section className={styles.section} aria-labelledby="case-defense">
            <h2 id="case-defense" className={styles.sectionTitle}>
              {isTarget ? (actions.canWriteDefense ? "내 입장 쓰기" : "내 해명") : `${target}님 해명`}
              {!isTarget ? <span className={styles.sectionMeta}>대상자만 쓸 수 있어요</span> : null}
            </h2>
            {actions.canWriteDefense ? (
              <DefenseForm
                c={c}
                online={online}
                pending={pending === "defense"}
                onSave={(body) => run("defense", () => saveDefense(teamId, c.id, body), "해명을 저장했어요.")}
              />
            ) : (
              <>
                <DefenseText c={c} nameOf={nameOf} isTarget={isTarget} />
                {c.status === "defense" && c.defenseDueAt !== null && !c.defense ? (
                  <p className={styles.meta}>{formatDateTime(c.defenseDueAt)}까지 쓸 수 있어요.</p>
                ) : null}
              </>
            )}
          </section>
        </div>

        <aside className={styles.aside} aria-label="절차 안내와 할 수 있는 일">
          <Card aria-labelledby="case-next">
            <CardHeader id="case-next" level="h2" title="앞으로 어떻게 되나요" />
            <ul className={styles.nextList}>
              {nextSteps(c, target, nameOf, team.memberUids.length, firstTaskLabel, deadline, isTarget).map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </Card>

          <Card aria-labelledby="case-actions">
            <CardHeader id="case-actions" level="h2" title="할 수 있는 일" />
            <div className={styles.actionStack}>
              {isTarget && active ? (
                <>
                  {firstTask ? (
                    <ButtonLink href={`/teams/${teamId}/tasks/${firstTask}`} variant="secondary" fullWidth icon={<FileText {...ICON} aria-hidden="true" />}>
                      {firstTaskLabel ?? "근거가 된 일"} 열기
                    </ButtonLink>
                  ) : null}
                  {!firstTask ? <p className={styles.help}>근거가 회의 불참이라 저절로 풀리지는 않아요. 해명 칸에 사정을 남겨 주세요.</p> : null}
                </>
              ) : null}

              {actions.canSecond ? (
                <Button fullWidth disabled={!online} loading={pending === "second"} onClick={() => setConfirm("second")}>
                  경고에 동의하기
                </Button>
              ) : null}
              {actions.secondBlockedReason ? (
                <>
                  <Button fullWidth disabled aria-describedby="second-off-reason">
                    경고에 동의하기
                  </Button>
                  <p id="second-off-reason" className={styles.offReason}>
                    {actions.secondBlockedReason}
                  </p>
                </>
              ) : null}
              {actions.canClose ? (
                <Button variant="secondary" fullWidth disabled={!online} loading={pending === "close"} onClick={() => setConfirm("close")}>
                  경고 끝내기
                </Button>
              ) : null}
              {actions.isDriver && (c.status === "defense" || c.status === "review") ? (
                <>
                  <Button
                    fullWidth
                    disabled={!online || !actions.canOpenVote}
                    loading={pending === "vote"}
                    aria-describedby={!actions.canOpenVote ? "vote-off-reason" : undefined}
                    onClick={() => setConfirm("vote")}
                  >
                    내보내기 투표 열기
                  </Button>
                  {!actions.canOpenVote ? (
                    <p id="vote-off-reason" className={styles.offReason}>
                      {actions.openVoteAvailableAt !== null
                        ? `${shortDateTime(actions.openVoteAvailableAt)}부터 열 수 있어요.`
                        : team.memberUids.length < KICK_MIN_TEAM_SIZE
                          ? "내보내기 투표는 팀원이 4명 이상일 때만 열 수 있어요."
                          : "지금은 열 수 없어요."}
                    </p>
                  ) : null}
                </>
              ) : null}
              {actions.canWithdraw ? (
                <Button variant="secondary" fullWidth disabled={!online} loading={pending === "withdraw"} onClick={() => setConfirm("withdraw")}>
                  경고 거두기
                </Button>
              ) : null}

              {active && !isTarget && !actions.isDriver && !actions.canSecond && !actions.secondBlockedReason ? (
                <p className={styles.help}>
                  {c.status === "voting" ? "투표는 왼쪽 내보내기 투표 칸에서 할 수 있어요." : "경고를 올린 사람과 동의한 사람만 다음 단계로 넘길 수 있어요."}
                </p>
              ) : null}
              {active && c.status === "proposed" && isTarget ? <p className={styles.help}>다른 팀원 1명이 동의해야 경고가 시작돼요.</p> : null}
              {!active ? <p className={styles.help}>끝난 경고예요. 기록은 기여도 리포트의 처리 내역에 남아요.</p> : null}
              {!online && active ? (
                <p className={styles.offReason} role="status">
                  인터넷 연결이 끊겼어요. 연결되면 다시 시도해 주세요.
                </p>
              ) : null}

              <Link href={`/teams/${teamId}/report`} className={styles.reportLink}>
                기여도 리포트의 처리 내역 보기
              </Link>
            </div>
          </Card>

          <div className={styles.rules}>
            <MoreRules summary="경고 절차 자세한 규칙">
              <ul>
                <li>근거는 기록에서 자동으로 붙어요. 수락한 일이 마감 뒤 하루 넘게 미완료이거나, 참석 기록이 고정된 회의에서 연속 2회 불참한 경우예요.</li>
                <li>다른 팀원 동의: 다른 팀원 1명이 48시간 안에 동의해야 경고가 시작돼요. 동의가 없으면 사라져요.</li>
                <li>해명 기간: 동의 뒤 3일 이상(마지막 날 23:59까지) 대상자가 자기 입장을 쓸 수 있어요.</li>
                <li>검토: 해명 기간이 끝나면 7일 안에 올린 사람과 동의한 사람이 경고를 끝내거나 내보내기 투표를 열어요.</li>
                <li>내보내기 투표: 팀원이 4명 이상일 때만 열 수 있고, 대상자를 뺀 모두가 찬성해야 통과돼요.</li>
                <li>경고가 끝나면 7일 동안 같은 사람에게 새 경고를 올릴 수 없고, 같은 근거는 다시 쓸 수 없어요.</li>
                <li>발표일 3일 전부터는 새 경고를 올릴 수 없어요. 모든 단계는 지울 수 없는 기록으로 남아요.</li>
              </ul>
            </MoreRules>
          </div>
        </aside>
      </div>

      <Dialog
        open={dialog !== null}
        onClose={() => (pending ? undefined : setConfirm(null))}
        title={dialog?.title ?? ""}
        description={dialog?.body}
        footer={
          dialog ? (
            <>
              <Button variant="secondary" onClick={() => setConfirm(null)} disabled={pending !== null}>
                취소
              </Button>
              <Button loading={pending === confirm} disabled={!online} onClick={() => void run(confirm as ConfirmKind, dialog.action, dialog.done)}>
                {dialog.ok}
              </Button>
            </>
          ) : null
        }
      >
        {dialog && dialog.rules.length ? (
          <MoreRules>
            {dialog.rules.map((r) => (
              <p key={r}>{r}</p>
            ))}
          </MoreRules>
        ) : null}
      </Dialog>
    </PageBody>
  );
}

/** "앞으로 어떻게 되나요" (단계별). 대상자 본인에게는 1인칭으로 쓴다 */
function nextSteps(
  c: Case,
  target: string,
  nameOf: NameOf,
  teamSize: number,
  taskLabel: string | undefined,
  deadline: number | null,
  isTarget: boolean,
): string[] {
  const drivers = c.seconderUid ? `${nameOf(c.proposerUid)}님과 ${nameOf(c.seconderUid)}` : nameOf(c.proposerUid);
  const voters = teamSize - 1;
  const me = isTarget ? "나" : `${target}님`;
  const voteRule =
    teamSize >= KICK_MIN_TEAM_SIZE
      ? `투표는 ${withJosa(me, "을/를")} 뺀 ${voters}명이 모두 참여해 모두 찬성해야 통과돼요. 이름 비공개로 48시간 동안 열려요.`
      : "팀원이 4명 미만이라 내보내기 투표는 열 수 없어요. 경고와 해명 기록은 기여도 리포트에 남아요.";
  const resolveLine = taskLabel
    ? isTarget
      ? `내가 ${quoted(taskLabel, "을/를")} 결과물 링크와 함께 완료하면 경고가 풀려요.`
      : `${target}님이 ${quoted(taskLabel, "을/를")} 결과물 링크와 함께 완료하면 경고가 풀려요.`
    : null;
  const cooldown = "통과되지 않으면 7일 동안 같은 사람에게 다시 경고할 수 없어요.";
  switch (c.status) {
    case "proposed":
      return [
        `올린 사람과 대상자가 아닌 팀원 1명이 ${deadline ? shortDateTime(deadline) : "48시간 안"}까지 동의해야 경고가 시작돼요. 동의가 없으면 사라져요.`,
        "동의가 있으면 3일 이상의 해명 기간이 시작돼요.",
        `${nameOf(c.proposerUid)}님은 투표가 열리기 전까지 언제든 경고를 거둘 수 있어요.`,
      ];
    case "defense":
      return [resolveLine, `해명 기간이 끝나면 ${drivers}님이 7일 안에 경고를 끝내거나 내보내기 투표를 열 수 있어요.`, voteRule, cooldown].filter(
        (x): x is string => Boolean(x),
      );
    case "review":
      return [
        resolveLine,
        `${deadline ? shortDateTime(deadline) : "7일 안"}까지 ${drivers}님이 경고를 끝내거나 내보내기 투표를 열 수 있어요. 열지 않으면 경고는 사라져요.`,
        voteRule,
        cooldown,
      ].filter((x): x is string => Boolean(x));
    case "voting":
      return [
        voteRule,
        "반대하거나 투표하지 않은 사람이 한 명이라도 있으면 통과되지 않아요.",
        "결과는 마감 뒤에 통과 여부만 공개되고, 누가 어떻게 골랐는지는 공개되지 않아요.",
        isTarget
          ? "통과되면 나는 팀 공간에서 빠지고, 맡던 미완료 일은 담당 없음이 돼요. 기록은 지워지지 않아요."
          : `통과되면 ${target}님은 팀 공간에서 빠지고, 맡던 미완료 일은 담당 없음이 돼요. 기록은 지워지지 않아요.`,
      ];
    default:
      return ["모든 단계는 지울 수 없는 기록으로 남고, 기여도 리포트의 처리 내역에 실려요.", "모여는 누가 옳은지 정하지 않아요."];
  }
}

/** 해명 입력 (대상자 · 해명 기간) */
function DefenseForm({ c, online, pending, onSave }: { c: Case; online: boolean; pending: boolean; onSave: (body: string) => Promise<boolean> }) {
  const [body, setBody] = useState(c.defense?.body ?? "");
  const [error, setError] = useState<string | null>(null);
  const length = Array.from(body.trim()).length;
  const changed = body.trim() !== (c.defense?.body ?? "");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (length < 1) return setError("내 입장을 적어 주세요.");
    if (length > DEFENSE_MAX) return setError(`${DEFENSE_MAX}자까지 쓸 수 있어요.`);
    setError(null);
    try {
      await onSave(body.trim());
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields?.body ?? err.message) : "저장하지 못했어요. 내용은 그대로 두었어요.");
    }
  }
  return (
    <form className={styles.defenseForm} onSubmit={submit} noValidate>
      <TextField
        multiline
        label={<span className="sr-only">내 입장</span>}
        help={c.defenseDueAt !== null ? `사정이나 계획을 적어 주세요. ${formatDateTime(c.defenseDueAt)}까지 고칠 수 있어요.` : "사정이나 계획을 적어 주세요."}
        placeholder="예: 알바 일정이 겹쳐 연락이 늦었어요. 자료 조사는 11/27 (금)까지 올릴게요."
        value={body}
        onChange={(e) => setBody(e.target.value)}
        maxLength={DEFENSE_MAX}
        showCount
        rows={5}
        error={error}
      />
      <div className={styles.formRow}>
        {c.defense ? <span className={styles.meta}>{shortDateTime(c.defense.updatedAt)}에 저장했어요</span> : <span />}
        <Button type="submit" loading={pending} disabled={!online || !changed}>
          저장
        </Button>
      </div>
    </form>
  );
}

/** 내보내기 투표 칸: 진행 중이면 찬성 / 반대, 마감 뒤 확정 전이면 "집계 중" (투표하기 #15 · 마감 #17은 투표 API) */
function KickVotePanel({
  c,
  vote,
  now,
  uid,
  nameOf,
  online,
  onSync,
}: {
  c: Case;
  vote: Vote | null;
  now: number;
  uid: string | null;
  nameOf: NameOf;
  online: boolean;
  onSync: () => Promise<void>;
}) {
  const { teamId } = useTeam();
  const toast = useToast();
  const ballot = useMyBallot(teamId, c.voteId, uid);
  const [pending, setPending] = useState<"yes" | "no" | null>(null);
  const closing = useRef(false);
  const ended = vote ? now >= vote.closesAt : false;

  // 마감 시각이 지났는데 아직 확정 전 → 처음 본 화면이 확정을 요청 (멱등, 3.3 마감 처리)
  useEffect(() => {
    if (!vote || vote.status !== "open" || now < vote.closesAt || closing.current) return;
    closing.current = true;
    void closeVote(teamId, vote.id)
      .catch(() => undefined)
      .then(() => onSync());
  }, [vote, now, teamId, onSync]);

  if (!vote) {
    return (
      <section className={styles.votePanel} aria-label="내보내기 투표">
        <Skeleton count={2} />
      </section>
    );
  }
  const eligible = uid !== null && vote.eligibleUids.includes(uid);
  const mine = ballot.data?.optionIds[0] ?? null;
  const count = participantCount(vote);

  async function cast(choice: "yes" | "no") {
    if (pending || !vote) return;
    setPending(choice);
    try {
      await castKickBallot(teamId, vote.id, choice);
      toast.success(choice === "yes" ? "찬성으로 투표했어요." : "반대로 투표했어요.");
    } catch (e) {
      toast.error(e instanceof ApiError && e.code === "VOTE_CLOSED" ? "방금 마감된 투표예요." : e instanceof ApiError ? e.message : "투표하지 못했어요. 다시 눌러 주세요.");
    } finally {
      setPending(null);
    }
  }

  if (vote.status !== "open") {
    return (
      <section className={styles.votePanel} aria-labelledby="kick-vote">
        <h2 id="kick-vote" className={styles.sectionTitle}>
          내보내기 투표 결과
        </h2>
        <p className="tabular">
          {shortDateTime(vote.createdAt)}에 열림 · {shortDateTime(vote.closesAt)} 마감 · {count}/{vote.eligibleUids.length}명 참여
        </p>
        <p className={styles.voteResult}>
          {vote.status === "cancelled"
            ? "투표가 취소됐어요."
            : vote.result?.outcome === "passed"
              ? "통과됐어요."
              : vote.result?.outcome === "rejected"
                ? "통과되지 않았어요."
                : "무효가 됐어요."}
        </p>
      </section>
    );
  }

  return (
    <section className={[styles.votePanel, styles.votePanelOpen].join(" ")} aria-labelledby="kick-vote">
      <h2 id="kick-vote" className={styles.sectionTitle}>
        <ShieldAlert size={18} strokeWidth={1.75} aria-hidden="true" />
        {ended ? "내보내기 투표 집계 중" : "내보내기 투표 진행 중"}
      </h2>
      <p className="tabular">
        {shortDateTime(vote.createdAt)}에 열림 · {shortDateTime(vote.closesAt)} 마감 · {count}/{vote.eligibleUids.length}명 참여
      </p>
      {ended ? (
        <p className={styles.help}>마감 시각이 지나 결과를 확정하고 있어요.</p>
      ) : eligible ? (
        <>
          <div className={styles.voteButtons} role="group" aria-label={`${nameOf(c.targetUid)}님 내보내기 투표에서 내 선택`}>
            <Button
              variant={mine === KICK_YES ? "primary" : "secondary"}
              aria-pressed={mine === KICK_YES}
              loading={pending === "yes"}
              disabled={!online || pending !== null}
              icon={<ThumbsUp {...ICON} aria-hidden="true" />}
              onClick={() => void cast("yes")}
            >
              찬성
            </Button>
            <Button
              variant={mine === KICK_NO ? "primary" : "secondary"}
              aria-pressed={mine === KICK_NO}
              loading={pending === "no"}
              disabled={!online || pending !== null}
              icon={<ThumbsDown {...ICON} aria-hidden="true" />}
              onClick={() => void cast("no")}
            >
              반대
            </Button>
          </div>
          <p className={styles.help} aria-live="polite">
            {mine ? `내 선택: ${mine === KICK_YES ? "찬성" : "반대"} · 마감 전까지 바꿀 수 있어요.` : "아직 투표하지 않았어요."}
          </p>
        </>
      ) : (
        <p className={styles.help}>
          {uid === c.targetUid ? "내가 대상인 투표라 투표권이 없어요." : "투표가 열린 뒤에 팀에 들어와서 이번 투표권은 없어요."}
        </p>
      )}
      <p className={styles.meta}>결과는 마감 뒤에 통과 여부만 공개돼요.</p>
      <MoreRules>
        <p>누가 어떻게 골랐는지와 표 수는 공개되지 않아요.</p>
        <p>인원이 적어서 누가 무엇을 골랐는지 짐작될 수 있어요.</p>
      </MoreRules>
    </section>
  );
}

function CaseSkeleton() {
  return (
    <PageBody>
      <Skeleton count={2} width="40%" />
      <div className={styles.skeletonGap} />
      <Skeleton variant="card" height={84} />
      <div className={styles.layout}>
        <div className={styles.main}>
          <Skeleton variant="card" height={120} />
          <Skeleton variant="card" height={180} />
        </div>
        <div className={styles.aside}>
          <Skeleton variant="card" height={220} />
        </div>
      </div>
    </PageBody>
  );
}
