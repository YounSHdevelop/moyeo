"use client";

// 경고 올리기 흐름 (3.4 규칙 1 · 3): 가능 여부 조회(#19), 이유 입력 창, 올리기(#20), 경고 화면.
// 근거가 없으면 버튼을 끄고 옆에 이유를 보여 준다. 리포트 행 · 대시보드 · 팀 설정 어디서든 쓸 수 있다.
import { CircleAlert, TriangleAlert } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { MoreRules } from "@/components/ui/MoreRules";
import { Skeleton } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { proposalBlockMessage, REASON_MAX, REASON_MIN, type ProposalBlock } from "@/domain/case";
import { useOnline } from "@/hooks/useOnline";
import { useTeam } from "@/hooks/useTeam";
import { ApiError } from "@/services/apiClient";
import { getEligibility, proposeCase } from "@/services/caseApi";
import styles from "./Case.module.css";

type Eligibility = Awaited<ReturnType<typeof getEligibility>>;

export function ProposeCaseButton({ targetUid, targetName }: { targetUid: string; targetName: string }) {
  const { teamId } = useTeam();
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const reasonId = useId();
  const [elig, setElig] = useState<Eligibility | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  const load = useCallback(async () => {
    setLoadError(false);
    try {
      setElig(await getEligibility(teamId, targetUid));
    } catch {
      setLoadError(true);
    }
  }, [teamId, targetUid]);

  useEffect(() => {
    let alive = true;
    getEligibility(teamId, targetUid)
      .then((r) => alive && setElig(r))
      .catch(() => alive && setLoadError(true));
    return () => {
      alive = false;
    };
  }, [teamId, targetUid]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const n = Array.from(reason.trim()).length;
    if (n < REASON_MIN) return setFieldError(`이유는 ${REASON_MIN}자 이상 적어 주세요. 지금 ${n}자예요.`);
    if (n > REASON_MAX) return setFieldError(`이유는 ${REASON_MAX}자까지 쓸 수 있어요.`);
    setFieldError(null);
    setFormError(null);
    setPending(true);
    try {
      const r = await proposeCase(teamId, targetUid, reason.trim());
      toast.success("경고를 올렸어요. 다른 팀원의 동의를 기다려요.");
      setOpen(false);
      router.push(`/teams/${teamId}/cases/${r.caseId}`);
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_FAILED") {
        setFieldError(err.fields?.reason ?? err.message);
      } else {
        setFormError(err instanceof ApiError ? err.message : "처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
        void load(); // 상태가 바뀌었을 수 있으니 다시 확인
      }
    } finally {
      setPending(false);
    }
  }

  if (loadError) {
    return (
      <div className={styles.proposeBox}>
        <p className={styles.offReason}>경고를 올릴 수 있는지 확인하지 못했어요.</p>
        <Button size="sm" variant="secondary" onClick={() => void load()}>
          다시 확인
        </Button>
      </div>
    );
  }
  if (!elig) return <Skeleton count={1} width="160px" />;

  const offId = `${reasonId}-off`;
  return (
    <div className={styles.proposeBox}>
      <Button
        size="sm"
        variant="secondary"
        icon={<TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />}
        disabled={!elig.allowed || !online}
        aria-describedby={!elig.allowed ? offId : undefined}
        onClick={() => setOpen(true)}
      >
        {targetName}님에게 경고 올리기
      </Button>
      {!elig.allowed && elig.reasonCode ? (
        <p id={offId} className={styles.offReason}>
          {proposalBlockMessage(elig.reasonCode as ProposalBlock, elig.availableAt)}
        </p>
      ) : null}

      <Dialog
        open={open}
        onClose={() => (pending ? undefined : setOpen(false))}
        title={`${targetName}님에게 경고 올리기`}
        description="다른 팀원 1명이 48시간 안에 동의해야 경고가 시작돼요."
      >
        <form onSubmit={submit} noValidate>
          <div className={styles.dialogBody}>
            <p className={styles.dialogLabel}>기록에서 자동으로 붙은 근거</p>
            <ul className={styles.evidenceList}>
              {elig.evidence.map((ev) => (
                <li key={ev.key}>
                  {ev.kind === "task_overdue" ? "수락한 할 일 마감 지남" : "회의 불참"} · &ldquo;{ev.label}&rdquo; · {ev.detail}
                </li>
              ))}
            </ul>
            {elig.notes.length ? (
              <div className={styles.notes}>
                <p className={styles.notesTitle}>
                  참고 기록 <span className={styles.notesSub}>근거는 아니에요</span>
                </p>
                <ul>
                  {elig.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              </div>
            ) : null}
            <TextField
              id={reasonId}
              multiline
              label="경고 이유"
              help="사람에 대한 평가 말고 일어난 일만 적어 주세요 (20~300자)."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={REASON_MAX}
              showCount
              rows={4}
              error={fieldError}
            />
            <MoreRules>
              <p>근거는 고를 수 없고, 기록에서 자동으로 붙어요.</p>
              <p>올린 사람과 이유는 기록과 기여도 리포트에 남아요.</p>
            </MoreRules>
            {formError ? (
              <p className={styles.dialogError} role="alert">
                <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" /> {formError}
              </p>
            ) : null}
          </div>
          <div className={styles.formRow}>
            <span />
            <span className={styles.recordActions}>
              <Button variant="secondary" onClick={() => setOpen(false)} disabled={pending}>
                취소
              </Button>
              <Button type="submit" loading={pending} disabled={!online}>
                경고 올리기
              </Button>
            </span>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
