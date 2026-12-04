"use client";

// 투표 상세 패널 (4.4 화면 5 오른쪽 패널 · 3.3 투표 엔진). 주소 /teams/{t}/votes/{voteId}.
// 결선이 있으면 1차 투표와 결선을 한 패널에 함께 보여 준다 (결선 투표 주소로 들어와도 같은 화면).
import { ArrowRight, CircleAlert, Clock, Link2, RotateCcw, TriangleAlert, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useToast } from "@/components/ui/Toast";
import { formatDeadline, formatMonthDay, formatRemaining } from "@/domain/date";
import type { Uid, Vote } from "@/domain/types";
import { isVoteEnded } from "@/domain/vote";
import { useApiMutation } from "@/hooks/useApiMutation";
import { useAuth } from "@/hooks/useAuth";
import { useNow } from "@/hooks/useNow";
import { useOnline } from "@/hooks/useOnline";
import { displayName, useTeam } from "@/hooks/useTeam";
import { threadState, type VoteThread } from "@/hooks/useVotes";
import { cancelVote, closeVote } from "@/services/voteApi";
import { VoteBallot } from "./VoteBallot";
import { PanelFrame, useVoteTab, useVotesContext, votesHref } from "./VotesBoard";
import { labelsOf, participationText, STATE_BADGE, voteSettingsLabel } from "./voteText";
import styles from "./VoteDetailPanel.module.css";

export function VoteDetailPanel({ voteId }: { voteId: string }) {
  const { teamId } = useTeam();
  const { byId, status, retry } = useVotesContext();
  const tab = useVoteTab();
  const router = useRouter();
  const listHref = votesHref(teamId, "", tab);

  // Esc로 닫기 (입력 중 · 창이 열려 있을 때는 제외)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT")) return;
      router.push(listHref, { scroll: false });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, listHref]);

  const thread = useMemo((): VoteThread | null => {
    const v = byId.get(voteId);
    if (!v) return null;
    const root = v.round === 2 && v.parentVoteId ? (byId.get(v.parentVoteId) ?? v) : v;
    const runoff = root.runoffVoteId ? (byId.get(root.runoffVoteId) ?? null) : null;
    return { root, runoff, active: runoff ?? root };
  }, [byId, voteId]);

  if (status === "loading") {
    return (
      <PanelFrame>
        <Skeleton count={2} width="70%" />
        <Skeleton variant="card" height={220} />
      </PanelFrame>
    );
  }
  if (status === "error") {
    return (
      <PanelFrame>
        <EmptyState
          icon={<CircleAlert size={20} strokeWidth={1.75} />}
          title="투표를 불러오지 못했어요"
          action={
            <Button variant="secondary" size="sm" onClick={retry}>
              다시 시도
            </Button>
          }
        />
      </PanelFrame>
    );
  }
  if (!thread) {
    return (
      <PanelFrame>
        <EmptyState
          icon={<CircleAlert size={20} strokeWidth={1.75} />}
          title="지워졌거나 없는 투표예요"
          action={
            <ButtonLink href={listHref} variant="secondary" size="sm">
              목록으로
            </ButtonLink>
          }
        />
      </PanelFrame>
    );
  }
  if (thread.root.type === "kick") {
    return (
      <PanelFrame>
        <EmptyState
          icon={<TriangleAlert size={20} strokeWidth={1.75} />}
          title="추방 투표는 사건 화면에서 진행해요"
          description="결과는 마감 뒤에 가결 · 부결로만 공개돼요."
          action={
            thread.root.caseId ? (
              <ButtonLink href={`/teams/${encodeURIComponent(teamId)}/cases/${encodeURIComponent(thread.root.caseId)}`} variant="secondary" size="sm">
                사건 보기
              </ButtonLink>
            ) : undefined
          }
        />
      </PanelFrame>
    );
  }
  return <VoteDetail key={thread.root.id} thread={thread} listHref={listHref} />;
}

function VoteDetail({ thread, listHref }: { thread: VoteThread; listHref: string }) {
  const { root, runoff, active } = thread;
  const { teamId, memberById } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const now = useNow(30_000);
  const toast = useToast();
  const online = useOnline();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const finalize = useApiMutation(() => closeVote(teamId, active.id));
  const cancel = useApiMutation(() => cancelVote(teamId, root.id));

  // 패널이 열리면 제목으로 포커스 (5.6 SidePanel)
  useEffect(() => {
    headingRef.current?.focus();
  }, [root.id]);

  const state = threadState(thread, uid, now);
  const badge = STATE_BADGE[state];
  const name = (u: Uid) => displayName(memberById(u));
  const isOpen = active.status === "open";
  const tallying = isOpen && now >= active.closesAt;
  const canCancel = root.round === 1 && root.createdBy === uid && root.status === "open" && root.votedUids.length === 0 && !isVoteEnded(root, now);

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/teams/${encodeURIComponent(teamId)}/votes/${encodeURIComponent(root.id)}`);
      toast.success("링크를 복사했어요. 단톡에 붙여넣어 보세요.");
    } catch {
      toast.error("복사하지 못했어요. 주소창의 주소를 직접 복사해 주세요.");
    }
  }

  return (
    <PanelFrame labelledBy="vote-detail-title">
      <div className={styles.head}>
        <h2 id="vote-detail-title" ref={headingRef} tabIndex={-1} className={styles.title}>
          {root.title}
        </h2>
        <div className={styles.headActions}>
          <Button variant="ghost" size="sm" iconOnly aria-label="투표 링크 복사" onClick={copyLink} icon={<Link2 size={18} strokeWidth={1.75} aria-hidden="true" />} />
          <ButtonLink href={listHref} scroll={false} variant="ghost" size="sm" iconOnly aria-label="패널 닫기" icon={<X size={18} strokeWidth={1.75} aria-hidden="true" />} />
        </div>
      </div>

      <div className={styles.summary}>
        <StatusBadge kind={badge.kind}>{root.status === "cancelled" ? "취소됨" : badge.label}</StatusBadge>
        <p className={styles.settings}>
          {voteSettingsLabel(root)} · 만든 사람 {name(root.createdBy)}
        </p>
        {root.description ? <p className={styles.description}>{root.description}</p> : null}
        {isOpen ? (
          <p className={styles.deadline}>
            <Clock size={16} strokeWidth={1.75} aria-hidden="true" />
            {tallying ? (
              <span>마감 시각이 지나 결과를 확정하고 있어요</span>
            ) : (
              <span>
                {formatDeadline(active.closesAt, now)} · {formatRemaining(active.closesAt, now)} · <span className="tabular">{participationText(active)}명 참여</span>
              </span>
            )}
          </p>
        ) : null}
        {isOpen && !tallying && !active.eligibleUids.includes(uid) ? (
          <p className={styles.notice} role="note">
            투표가 열린 뒤에 합류해서 이번 투표권은 없어요.
          </p>
        ) : null}
      </div>

      {runoff ? (
        <>
          <section className={styles.round} aria-labelledby="round-1">
            <h3 id="round-1" className={styles.roundTitle}>
              1차 투표 <span className={styles.roundMeta}>{roundMeta(root)}</span>
            </h3>
            <VoteBallot vote={root} now={now} legend="1차 투표 선택지" readOnly />
            <p className={styles.notice}>동점이라 결선 투표가 열렸어요</p>
          </section>
          <section className={styles.round} aria-labelledby="round-2">
            <h3 id="round-2" className={styles.roundTitle}>
              결선 <span className={styles.roundMeta}>{roundMeta(runoff)}</span>
            </h3>
            <VoteBallot vote={runoff} now={now} legend="결선 선택지" />
            <ResultLine vote={runoff} root={root} teamId={teamId} />
          </section>
        </>
      ) : (
        <section className={styles.round} aria-label="선택지">
          <VoteBallot vote={root} now={now} legend={`${root.title} 선택지`} />
          <ResultLine vote={root} root={root} teamId={teamId} />
        </section>
      )}

      <NotVoted thread={thread} name={name} />
      <Timeline thread={thread} name={name} />

      {tallying || canCancel ? (
        <div className={styles.footer}>
          {tallying ? (
            <Button
              variant="secondary"
              loading={finalize.pending}
              disabled={!online}
              icon={<RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />}
              onClick={async () => {
                const r = await finalize.run();
                if (r) toast.success("결과를 확정했어요.");
              }}
            >
              결과 확정하기
            </Button>
          ) : null}
          {canCancel ? (
            <Button variant="secondary" disabled={!online} onClick={() => setConfirmCancel(true)}>
              투표 취소
            </Button>
          ) : null}
        </div>
      ) : null}

      <Dialog
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="투표를 취소할까요?"
        description="아직 아무도 투표하지 않아 취소할 수 있어요. 취소한 사실은 기록에 남아요."
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmCancel(false)}>
              그대로 두기
            </Button>
            <Button
              loading={cancel.pending}
              onClick={async () => {
                const r = await cancel.run();
                setConfirmCancel(false);
                if (r) toast.success("투표를 취소했어요.");
              }}
            >
              투표 취소
            </Button>
          </>
        }
      />
    </PanelFrame>
  );
}

function roundMeta(v: Vote): string {
  const when = v.status === "open" ? `${formatMonthDay(v.closesAt)} 마감 예정` : `${formatMonthDay(v.result?.finalizedAt ?? v.closesAt)} 마감`;
  return `${when} · ${participationText(v)} 참여`;
}

/** 결과 한 줄 + 무효 · 취소면 "같은 내용으로 다시 열기" */
function ResultLine({ vote, root, teamId }: { vote: Vote; root: Vote; teamId: string }) {
  const reopen = (
    <ButtonLink href={votesHref(teamId, "", "open", `new=${root.type}&from=${root.id}`)} variant="secondary" size="sm">
      같은 내용으로 다시 열기
    </ButtonLink>
  );
  if (root.status === "cancelled") {
    return (
      <div className={styles.resultVoid}>
        <p>만든 사람이 취소한 투표예요.</p>
        {reopen}
      </div>
    );
  }
  const r = vote.result;
  if (!r || r.outcome === "tie_runoff") return null;
  if (r.outcome === "void_quorum" || r.outcome === "void_empty") {
    return (
      <div className={styles.resultVoid}>
        <p>
          {r.outcome === "void_empty"
            ? "아무도 투표하지 않아 무효가 됐어요."
            : `무효(참여 ${participationText(vote)}) · 과반 ${vote.quorum}명이 참여해야 결과가 인정돼요.`}
        </p>
        {reopen}
      </div>
    );
  }
  const winner = labelsOf(vote, r.winnerOptionIds);
  return (
    <p className={styles.result}>
      결과: <strong>{winner}</strong>
      {r.outcome === "draw" ? <span className={styles.drawn}> · 결선도 동점이라 추첨으로 결정했어요</span> : null}
    </p>
  );
}

/** 미참여 (기명 · 익명 모두 참여 여부는 공개) */
function NotVoted({ thread, name }: { thread: VoteThread; name: (u: Uid) => string }) {
  const { root, runoff } = thread;
  if (root.status === "cancelled") return null;
  const missing = (v: Vote) => v.eligibleUids.filter((u) => !v.votedUids.includes(u));
  const a = missing(root);
  const b = runoff ? missing(runoff) : null;
  const label = (runoff ? runoff.status : root.status) === "open" ? "아직 투표하지 않은 사람" : "미참여";
  let text: string;
  if (!b) {
    if (a.length === 0) return null;
    text = a.map(name).join(", ");
  } else {
    const both = a.filter((u) => b.includes(u));
    const onlyA = a.filter((u) => !b.includes(u));
    const onlyB = b.filter((u) => !a.includes(u));
    const parts = [
      ...both.map((u) => `${name(u)}(1차 · 결선 모두)`),
      ...onlyA.map((u) => `${name(u)}(1차)`),
      ...onlyB.map((u) => `${name(u)}(결선)`),
    ];
    if (parts.length === 0) return null;
    text = parts.join(", ");
  }
  return (
    <p className={styles.missing}>
      <span className={styles.missingLabel}>{label}</span> {text}
    </p>
  );
}

/** 기록: "11/17 민지님이 투표를 만듦 → 11/18 동점으로 결선 자동 생성 → 11/19 결과 확정" (문서 값에서 만든다) */
function Timeline({ thread, name }: { thread: VoteThread; name: (u: Uid) => string }) {
  const { root, runoff } = thread;
  const events: { at: number; text: string }[] = [{ at: root.createdAt, text: `${name(root.createdBy)}님이 투표를 만듦` }];
  if (root.status === "cancelled") events.push({ at: root.closesAt, text: "만든 사람이 취소함" });
  if (root.result?.outcome === "tie_runoff") events.push({ at: root.result.finalizedAt, text: "동점으로 결선 자동 생성" });
  const final = runoff ?? root;
  if (final.result && final.result.outcome !== "tie_runoff") {
    const o = final.result.outcome;
    events.push({
      at: final.result.finalizedAt,
      text: o === "void_quorum" || o === "void_empty" ? "무효로 마감" : o === "draw" ? "추첨으로 결과 확정" : "결과 확정",
    });
  }
  return (
    <section aria-labelledby="vote-log" className={styles.timelineBox}>
      <h3 id="vote-log" className={styles.smallTitle}>
        기록
      </h3>
      <ol className={styles.timeline}>
        {events.map((e, i) => (
          <li key={i}>
            {i > 0 ? <ArrowRight size={14} strokeWidth={1.75} aria-hidden="true" className={styles.arrow} /> : null}
            <span className="tabular">{formatMonthDay(e.at)}</span> {e.text}
          </li>
        ))}
      </ol>
    </section>
  );
}
