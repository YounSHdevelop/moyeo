"use client";

// 팀 만들기 (S5, 3.2 A2): 팀 이름 · 과목 · 발표일 · 내 이름 → 만든 뒤 초대 링크 복사 안내
import { CircleCheck, Copy } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "@/components/layout/PageHeader";
import { dueAtFromDateKey, kstDateKey } from "@/domain/date";
import { INVITE_TTL_MS } from "@/domain/invite";
import { withJosa } from "@/domain/josa";
import { createTeamBody } from "@/domain/schemas";
import { inviteUrl } from "@/hooks/useCopyInvite";
import { useNow } from "@/hooks/useNow";
import { ApiError, errorMessage } from "@/services/apiClient";
import { createTeam } from "@/services/teamApi";
import styles from "./CreateTeamForm.module.css";

type Fields = { name: string; course: string; date: string; nickname: string };
type Errors = Partial<Record<keyof Fields, string>>;

export function CreateTeamForm() {
  const router = useRouter();
  const toast = useToast();
  const [fields, setFields] = useState<Fields>({ name: "", course: "", date: "", nickname: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<{ teamId: string; inviteCode: string; name: string } | null>(null);
  const [copyState, setCopyState] = useState<"idle" | "done" | "failed">("idle");
  const now = useNow(60_000);
  const today = kstDateKey(now);

  const set = (key: keyof Fields) => (e: { target: { value: string } }) => setFields((f) => ({ ...f, [key]: e.target.value }));

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return; // 두 번 눌러도 한 번만 (A2)
    setFormError(null);
    const nextErrors: Errors = {};
    let dueAt: number | null = null;
    if (fields.date) {
      const due = dueAtFromDateKey(fields.date);
      if (due === null) nextErrors.date = "날짜를 확인해 주세요.";
      else if (fields.date < today) nextErrors.date = "지난 날짜는 고를 수 없어요.";
      else dueAt = due;
    }
    const parsed = createTeamBody.safeParse({ name: fields.name, course: fields.course, dueAt, nickname: fields.nickname });
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? "") as keyof Fields;
        if (key && !nextErrors[key]) nextErrors[key] = issue.message;
      }
    }
    setErrors(nextErrors);
    if (!parsed.success || Object.keys(nextErrors).length > 0) {
      const first = (["name", "course", "date", "nickname"] as const).find((k) => nextErrors[k]);
      if (first) document.getElementById(`team-${first}`)?.focus(); // 첫 오류 칸으로
      return;
    }

    setPending(true);
    try {
      const result = await createTeam(parsed.data);
      setCreated({ ...result, name: parsed.data.name }); // 완료 화면 제목이 "…을 만들었어요"라 토스트는 띄우지 않는다
    } catch (err) {
      if (err instanceof ApiError && err.code === "VALIDATION_FAILED" && err.fields) {
        setErrors({
          name: err.fields.name,
          course: err.fields.course,
          date: err.fields.dueAt,
          nickname: err.fields.nickname,
        });
      } else if (err instanceof ApiError && err.code === "TEAM_LIMIT") {
        setFormError(err.message);
      } else {
        toast.error(err instanceof ApiError && err.code !== "INTERNAL" ? err.message : "저장하지 못했어요. 내용은 그대로 두었어요.");
        if (!(err instanceof ApiError)) console.error(errorMessage(err));
      }
    } finally {
      setPending(false);
    }
  }

  if (created) {
    const url = inviteUrl(created.inviteCode);
    async function copyLink() {
      try {
        await navigator.clipboard.writeText(url);
        setCopyState("done");
      } catch {
        setCopyState("failed");
      }
    }
    return (
      <div className={styles.wrap}>
        <Card>
          <div className={styles.done}>
            <span className={styles.doneIcon} aria-hidden="true">
              <CircleCheck size={22} strokeWidth={1.75} />
            </span>
            <h1>{withJosa(created.name, "을/를")} 만들었어요</h1>
            <p>
              팀원에게 초대 링크를 보내 주세요. 링크는 {Math.round(INVITE_TTL_MS / 86_400_000)}일 뒤 만료되고, 팀 설정에서 다시 만들 수 있어요.
            </p>
            <div className={styles.linkBox}>
              <span className={styles.linkText}>{url}</span>
            </div>
            <p className={copyState === "failed" ? styles.copyFailed : styles.copyDone} aria-live="polite">
              {copyState === "done"
                ? "복사했어요. 단톡방에 붙여 넣어 주세요."
                : copyState === "failed"
                  ? "복사하지 못했어요. 위 주소를 직접 선택해 복사해 주세요."
                  : ""}
            </p>
            <div className={styles.actions}>
              <ButtonLink href={`/teams/${created.teamId}`} variant="secondary">
                팀으로 가기
              </ButtonLink>
              <Button icon={<Copy size={16} strokeWidth={1.75} aria-hidden="true" />} onClick={copyLink}>
                초대 링크 복사
              </Button>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  return (
    <div className={styles.wrap}>
      <PageHeader title="팀 만들기" description="만든 사람이 팀장이 돼요. 팀원은 초대 링크로 들어와요." />
      <Card>
        <form className={styles.form} onSubmit={submit} noValidate>
          {formError ? (
            <p className={styles.formError} role="alert">
              {formError}
            </p>
          ) : null}
          <TextField
            id="team-name"
            label="팀 이름"
            placeholder="예: 웹프 3조"
            value={fields.name}
            onChange={set("name")}
            maxLength={20}
            showCount
            error={errors.name}
            required
          />
          <TextField
            id="team-course"
            label="과목"
            optional
            placeholder="예: 고급웹프로그래밍"
            value={fields.course}
            onChange={set("course")}
            maxLength={30}
            showCount
            error={errors.course}
          />
          <TextField
            id="team-date"
            label="발표일"
            optional
            type="date"
            min={today}
            value={fields.date}
            onChange={set("date")}
            error={errors.date}
            help="정하면 대시보드에 D-day가 보여요. 나중에 정해도 돼요."
          />
          <TextField
            id="team-nickname"
            label="내 이름"
            value={fields.nickname}
            onChange={set("nickname")}
            maxLength={10}
            showCount
            error={errors.nickname}
            help="실명이 아니어도 돼요. 팀원에게만 보여요."
            required
          />
          <div className={styles.actions}>
            <Button variant="ghost" onClick={() => router.back()}>
              취소
            </Button>
            <Button type="submit" loading={pending}>
              팀 만들기
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
