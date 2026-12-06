"use client";

// 선택지 + 득표 막대 + 투표하기 (VoteCard 본체, 5.6). 투표 상세 패널과 일정 화면의 장소 투표 카드가 함께 쓴다.
// 득표는 막대 + 숫자 + (기명이면) 이름으로 — 색만으로 구분하지 않는다. 내 선택에는 체크 아이콘과 "내 선택" 글자.
import { Check, CircleCheck, ExternalLink, Plus } from "lucide-react";
import { useId, useMemo, useState, type FormEvent, type KeyboardEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import type { Vote } from "@/domain/types";
import { applyBallotChange, isVoteEnded, percentOf, resultAccess } from "@/domain/vote";
import { useApiMutation } from "@/hooks/useApiMutation";
import { useAuth } from "@/hooks/useAuth";
import { useOnline } from "@/hooks/useOnline";
import { displayName, useTeam } from "@/hooks/useTeam";
import { ballotErrorMessage, useBallots, useCastBallot, useMyBallot } from "@/hooks/useVotes";
import { ApiError } from "@/services/apiClient";
import { addOption } from "@/services/voteApi";
import styles from "./VoteBallot.module.css";

export interface VoteBallotProps {
  vote: Vote;
  now: number;
  /** 선택지 묶음의 이름 (화면 읽기 프로그램용 legend) */
  legend: string;
  /** 일정 화면 오른쪽 카드처럼 좁은 곳 */
  compact?: boolean;
  /** 지난 기록으로만 보여 줄 때 (결선이 있는 1차 투표 등) */
  readOnly?: boolean;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

export function VoteBallot({ vote, now, legend, compact, readOnly }: VoteBallotProps) {
  const { teamId, memberById } = useTeam();
  const { user } = useAuth();
  const uid = user?.uid ?? "";
  const toast = useToast();
  const online = useOnline();
  const groupId = useId();

  const my = useMyBallot(teamId, vote.id);
  const ballots = useBallots(teamId, vote, uid || null);
  const cast = useCastBallot(teamId, vote.id);
  const [draft, setDraft] = useState<string[] | null>(null);

  const saved = useMemo(() => my.data?.optionIds ?? [], [my.data]);
  const voted = vote.votedUids.includes(uid);
  const ended = isVoteEnded(vote, now);
  const eligible = vote.eligibleUids.includes(uid);
  const canVote = !readOnly && !ended && eligible && vote.status === "open";
  const selected = cast.pendingOptionIds ?? draft ?? saved;
  const changed = selected.length > 0 && (selected.length !== saved.length || selected.some((id) => !saved.includes(id)));
  const access = resultAccess(vote, uid, now);

  // 낙관적 표시: 서버 응답 전에는 "구독 값 + 내 새 선택"을 겹쳐 보여 준다 (6.10)
  const counts = useMemo(() => {
    if (!cast.pendingOptionIds) return vote.tally;
    return applyBallotChange(vote.tally, voted ? saved : null, cast.pendingOptionIds);
  }, [vote.tally, cast.pendingOptionIds, voted, saved]);
  const participants =
    vote.votedUids.filter((u) => vote.eligibleUids.includes(u)).length + (cast.pendingOptionIds && !voted ? 1 : 0);

  const namesByOption = useMemo(() => {
    const map = new Map<string, string[]>();
    if (!ballots.canRead) return map;
    const order = new Map(vote.eligibleUids.map((u, i) => [u, i]));
    const sorted = [...ballots.data].sort((a, b) => (order.get(a.uid) ?? 99) - (order.get(b.uid) ?? 99));
    for (const b of sorted) {
      for (const id of b.optionIds) {
        map.set(id, [...(map.get(id) ?? []), displayName(memberById(b.uid))]);
      }
    }
    return map;
  }, [ballots.canRead, ballots.data, vote.eligibleUids, memberById]);

  const winners = vote.result && vote.result.outcome !== "tie_runoff" ? vote.result.winnerOptionIds : [];

  function toggle(id: string) {
    if (vote.multiple) {
      setDraft(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
    } else {
      setDraft([id]);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!changed || cast.pending) return;
    try {
      const r = await cast.cast(selected);
      setDraft(null);
      toast.success(r.autoClosed ? "투표했어요. 모두 투표해서 투표가 마감됐어요." : voted ? "표를 바꿨어요." : "투표했어요.");
    } catch (err) {
      setDraft(null);
      toast.error(ballotErrorMessage(err));
    }
  }

  const hiddenNote = !access.counts
    ? vote.resultVisibility === "afterVote"
      ? "투표하면 지금까지의 결과가 보여요."
      : "결과는 마감 뒤에 공개돼요."
    : null;

  return (
    <form className={[styles.ballot, compact ? styles.compact : ""].join(" ")} onSubmit={submit} aria-describedby={hiddenNote ? `${groupId}-hidden` : undefined}>
      <fieldset className={styles.fieldset} disabled={!canVote || cast.pending}>
        <legend className="sr-only">{legend}</legend>
        <ul className={styles.options}>
          {vote.options.map((o) => {
            const inputId = `${groupId}-${o.id}`;
            const isSelected = selected.includes(o.id);
            const isMine = saved.includes(o.id) && !cast.pendingOptionIds;
            const count = counts[o.id] ?? 0;
            const pct = percentOf(count, Math.max(participants, 1));
            const names = namesByOption.get(o.id);
            const isWinner = winners.includes(o.id);
            return (
              <li key={o.id} className={[styles.option, isSelected && canVote ? styles.selected : "", isWinner ? styles.winner : ""].join(" ")}>
                <div className={styles.head}>
                  {canVote ? (
                    <input
                      id={inputId}
                      className={styles.input}
                      type={vote.multiple ? "checkbox" : "radio"}
                      name={groupId}
                      value={o.id}
                      checked={isSelected}
                      onChange={() => toggle(o.id)}
                    />
                  ) : null}
                  <label htmlFor={canVote ? inputId : undefined} className={styles.label}>
                    {o.label}
                  </label>
                  {isWinner ? (
                    <span className={styles.tagWinner}>
                      <CircleCheck size={14} strokeWidth={1.75} aria-hidden="true" />
                      {vote.result?.outcome === "draw" ? "추첨으로 결정" : "결정"}
                    </span>
                  ) : null}
                  {isMine ? (
                    <span className={styles.tagMine}>
                      <Check size={14} strokeWidth={2} aria-hidden="true" />내 선택
                    </span>
                  ) : null}
                  {access.counts ? (
                    <span className={styles.count}>
                      {count}표<span className="sr-only"> ({pct}%)</span>
                    </span>
                  ) : null}
                </div>
                {o.note || o.url ? (
                  <p className={styles.meta}>
                    {o.note ? <span>{o.note}</span> : null}
                    {o.url ? (
                      <a href={o.url} target="_blank" rel="noopener noreferrer" className={styles.link}>
                        {hostOf(o.url)}
                        <ExternalLink size={12} strokeWidth={1.75} aria-hidden="true" />
                        <span className="sr-only">(새 탭)</span>
                      </a>
                    ) : null}
                  </p>
                ) : null}
                {access.counts ? (
                  <span className={styles.bar} aria-hidden="true">
                    <span className={styles.fill} style={{ transform: `scaleX(${pct / 100})` }} />
                  </span>
                ) : null}
                {names && names.length > 0 ? <p className={styles.names}>{names.join(", ")}</p> : null}
              </li>
            );
          })}
        </ul>
      </fieldset>

      {hiddenNote ? (
        <p id={`${groupId}-hidden`} className={styles.note}>
          {hiddenNote}
        </p>
      ) : null}

      {canVote ? (
        <div className={styles.actions}>
          <Button type="submit" size={compact ? "sm" : "md"} loading={cast.pending} disabled={!changed || !online}>
            {voted ? "표 바꾸기" : "투표하기"}
          </Button>
          <p className={styles.hint} aria-live="polite">
            {!online
              ? "연결되면 다시 시도해 주세요."
              : voted
                ? "마감 전까지 표를 바꿀 수 있어요."
                : vote.multiple
                  ? "여러 개를 고를 수 있어요."
                  : "하나를 고른 뒤 투표하기를 눌러 주세요."}
          </p>
        </div>
      ) : null}

      {!readOnly && vote.allowAddOption && vote.type !== "kick" && !ended && vote.options.length < 10 ? (
        <AddOptionForm teamId={teamId} vote={vote} compact={compact} />
      ) : null}
    </form>
  );
}

/** 후보 추가 (#16). 투표 form 안에 중첩 form을 둘 수 없으므로 버튼 + 입력칸으로 처리 */
function AddOptionForm({ teamId, vote, compact }: { teamId: string; vote: Vote; compact?: boolean }) {
  const toast = useToast();
  const online = useOnline();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [note, setNote] = useState("");
  const [url, setUrl] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const mutation = useApiMutation((body: { label: string; note: string; url: string | null }) => addOption(teamId, vote.id, body), {
    throwOnError: true,
  });

  async function save() {
    const e: Record<string, string> = {};
    if (!label.trim()) e.label = "후보 이름을 입력해 주세요.";
    else if (label.trim().length > 40) e.label = "후보 이름은 40자까지 쓸 수 있어요.";
    if (url.trim() && !/^https:\/\//i.test(url.trim())) e.url = "https:// 로 시작하는 주소만 넣을 수 있어요.";
    setErrors(e);
    if (Object.keys(e).length) return;
    try {
      const r = await mutation.run({ label: label.trim(), note: note.trim(), url: url.trim() || null });
      if (!r) return;
      toast.success("후보를 추가했어요.");
      setLabel("");
      setNote("");
      setUrl("");
      setOpen(false);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
    }
  }

  // 바깥 투표 form이 제출되지 않게 Enter는 여기서 처리한다
  const onEnter = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    }
  };

  if (!open) {
    return (
      <Button variant="ghost" size="sm" icon={<Plus size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setOpen(true)}>
        후보 추가
      </Button>
    );
  }
  return (
    <div className={[styles.addBox, compact ? styles.addCompact : ""].join(" ")} role="group" aria-label="후보 추가">
      <TextField label="후보 이름" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} onKeyDown={onEnter} error={errors.label} autoFocus />
      <TextField label="메모" optional value={note} maxLength={60} placeholder="예: 무료 · 예약 필요" onChange={(e) => setNote(e.target.value)} onKeyDown={onEnter} error={errors.note} />
      {vote.type === "place" ? (
        <TextField label="지도 링크" optional value={url} inputMode="url" placeholder="https://" onChange={(e) => setUrl(e.target.value)} onKeyDown={onEnter} error={errors.url} />
      ) : null}
      <div className={styles.addActions}>
        <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
          취소
        </Button>
        <Button size="sm" loading={mutation.pending} disabled={!online} onClick={save}>
          추가
        </Button>
      </div>
    </div>
  );
}
