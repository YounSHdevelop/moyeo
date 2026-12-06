"use client";

import { Ban, CircleCheck, Clock, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { nicknameField } from "@/domain/schemas";
import { useAuth } from "@/hooks/useAuth";
import { useMyTeams } from "@/hooks/useMyTeams";
import { USE_EMULATORS } from "@/lib/firebase/client";
import { ApiError, errorMessage } from "@/services/apiClient";
import { joinByInvite } from "@/services/teamApi";
import styles from "./JoinCard.module.css";
import { JoinStateView } from "./JoinStateView";

export interface JoinFormProps {
  code: string;
  teamId: string;
  teamName: string;
  course: string;
  memberCount: number;
  capacity: number;
  full: boolean;
}

type Outcome = "removed" | "full" | "expired" | "pendingDelete" | null;

/** 로그인하러 다녀오는 동안 입력한 이름을 잃지 않게 초대 코드별로 잠시 보관한다 (탭을 닫으면 사라짐) */
function draftKey(code: string): string {
  return `moyeo:join-name:${code.toUpperCase()}`;
}

function readDraft(code: string): string {
  try {
    return window.sessionStorage.getItem(draftKey(code)) ?? "";
  } catch {
    return "";
  }
}

function writeDraft(code: string, value: string) {
  try {
    if (value) window.sessionStorage.setItem(draftKey(code), value);
    else window.sessionStorage.removeItem(draftKey(code));
  } catch {
    // 저장 공간이 막혀 있으면 보관만 건너뛴다
  }
}

function firebaseCode(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
}

/** 초대 수락 (S3). 로그인 상태 · 팀원 여부에 따라 버튼과 상태 카드가 바뀐다 */
export function JoinForm({ code, teamId, teamName, course, memberCount, capacity, full }: JoinFormProps) {
  const { status, signIn } = useAuth();
  const { teams, status: teamsStatus } = useMyTeams();
  const router = useRouter();
  const toast = useToast();
  const [nickname, setNickname] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<Outcome>(full ? "full" : null);
  // 방금 들어온 경우: 팀 목록 구독이 먼저 갱신돼 "이미 팀원이에요"가 잠깐 보이지 않게, 이동할 때까지 뼈대만
  const [entered, setEntered] = useState(false);

  const alreadyMember = status === "in" && teams.some((t) => t.id === teamId);
  const checking = status === "loading" || (status === "in" && teamsStatus === "loading");

  // 로그인 확인이 끝난 첫 렌더(브라우저에서만)에 보관해 둔 이름을 되살린다. 서버 렌더와 첫 화면은 뼈대라 hydration 차이가 없다
  const [restored, setRestored] = useState(false);
  if (!restored && !checking) {
    setRestored(true);
    const saved = readDraft(code);
    if (saved && !nickname) setNickname(saved);
  }

  if (checking || entered) return <Skeleton count={3} />;

  if (alreadyMember) {
    return (
      <JoinStateView
        tone="info"
        icon={<CircleCheck size={22} strokeWidth={1.75} />}
        title={`이미 ${teamName}의 팀원이에요`}
        actions={<ButtonLink href={`/teams/${teamId}`}>팀으로 이동</ButtonLink>}
      />
    );
  }
  if (outcome === "full") {
    return (
      <JoinStateView
        icon={<Users size={22} strokeWidth={1.75} />}
        title={`팀이 가득 찼어요 (${capacity}/${capacity}명)`}
        description="팀장에게 문의해 주세요."
        actions={<ButtonLink href="/" variant="secondary">홈으로</ButtonLink>}
      />
    );
  }
  if (outcome === "expired") {
    return (
      <JoinStateView
        tone="warning"
        icon={<Clock size={22} strokeWidth={1.75} />}
        title="만료된 초대예요"
        description="팀장에게 새 초대 링크를 받아 주세요."
        actions={<ButtonLink href="/" variant="secondary">홈으로</ButtonLink>}
      />
    );
  }
  if (outcome === "removed") {
    return (
      <JoinStateView
        icon={<Ban size={22} strokeWidth={1.75} />}
        title="이 팀에는 다시 들어올 수 없어요"
        description="경고와 내보내기 투표로 팀에서 나간 기록이 있어요."
        actions={<ButtonLink href="/teams" variant="secondary">내 팀 목록</ButtonLink>}
      />
    );
  }
  if (outcome === "pendingDelete") {
    return (
      <JoinStateView
        tone="warning"
        icon={<Clock size={22} strokeWidth={1.75} />}
        title="삭제 예정인 팀이에요"
        description="팀원이 삭제를 취소하면 다시 들어올 수 있어요."
        actions={<ButtonLink href="/" variant="secondary">홈으로</ButtonLink>}
      />
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    const parsed = nicknameField.safeParse(nickname);
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "이름을 확인해 주세요.");
      return;
    }
    setFieldError(null);
    setPending(true);
    try {
      if (status !== "in") {
        try {
          await signIn();
        } catch (err) {
          const c = firebaseCode(err);
          if (c === "auth/popup-blocked") toast.error("팝업이 차단됐어요. 주소창 오른쪽에서 허용해 주세요.");
          return; // 로그인 창을 닫으면 조용히 그대로
        }
      }
      const result = await joinByInvite(code, parsed.data);
      writeDraft(code, "");
      setEntered(true);
      toast.success(result.joined ? `${teamName}에 들어왔어요.` : `이미 ${teamName}의 팀원이에요.`);
      router.push(`/teams/${result.teamId}`);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === "NICKNAME_TAKEN") setFieldError("이미 쓰는 이름이에요. 다른 이름을 골라 주세요.");
        else if (err.code === "VALIDATION_FAILED") setFieldError(err.fields?.nickname ?? err.message);
        else if (err.code === "REMOVED_MEMBER") setOutcome("removed");
        else if (err.code === "TEAM_FULL") setOutcome("full");
        else if (err.code === "INVITE_EXPIRED") setOutcome("expired");
        else if (err.code === "TEAM_PENDING_DELETE") setOutcome("pendingDelete");
        else toast.error(err.message);
      } else {
        toast.error(errorMessage(err));
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <>
      <div className={styles.head}>
        <p className={styles.eyebrow}>초대받았어요</p>
        <h1 className={styles.teamName}>{teamName}</h1>
        <p className={styles.meta}>
          {course ? <span className={styles.metaItem}>{course}</span> : null}
          <span className={styles.metaItem}>
            <Users size={16} strokeWidth={1.75} aria-hidden="true" />
            <span className="tabular">
              {memberCount}/{capacity}명
            </span>
          </span>
        </p>
      </div>
      <form className={styles.form} onSubmit={submit} noValidate>
        <TextField
          label="이름"
          help="실명이 아니어도 돼요. 팀원에게만 보여요."
          value={nickname}
          onChange={(e) => {
            setNickname(e.target.value);
            writeDraft(code, e.target.value);
          }}
          maxLength={10}
          showCount
          autoComplete="nickname"
          error={fieldError}
          required
        />
        <Button type="submit" loading={pending} fullWidth>
          {status === "in" ? `${teamName}에 들어가기` : "구글로 로그인하고 들어가기"}
        </Button>
        {status !== "in" && USE_EMULATORS ? (
          <p className={styles.alt}>
            <a href={`/login?next=${encodeURIComponent(`/join/${code}`)}`}>시연용 계정으로 로그인하기</a>
          </p>
        ) : null}
      </form>
    </>
  );
}
