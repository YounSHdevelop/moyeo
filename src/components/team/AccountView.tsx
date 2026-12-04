"use client";

// 내 계정 (S15, 3.2 A9): 로그인한 계정, 참여 중인 팀, 로그아웃, 계정 삭제
import { LogOut, Trash2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { Dialog } from "@/components/ui/Dialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TextField } from "@/components/ui/TextField";
import { useToast } from "@/components/ui/Toast";
import { PageHeader } from "@/components/layout/PageHeader";
import { MyCasesCard } from "@/components/case/MyCasesCard";
import { useAuth } from "@/hooks/useAuth";
import { useMyTeams } from "@/hooks/useMyTeams";
import { ApiError } from "@/services/apiClient";
import { deleteAccount } from "@/services/teamApi";
import styles from "./AccountView.module.css";

const CONFIRM_WORD = "계정 삭제";

export function AccountView() {
  const { user, signOut, reauthenticate } = useAuth();
  const { teams, status } = useMyTeams();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [pending, setPending] = useState(false);
  const [needLogin, setNeedLogin] = useState(false);

  async function logout() {
    await signOut();
    router.replace("/");
  }

  async function remove() {
    if (confirm.trim() !== CONFIRM_WORD || pending) return;
    setPending(true);
    try {
      await deleteAccount();
      await signOut().catch(() => undefined);
      toast.success("계정을 삭제했어요.");
      router.replace("/");
    } catch (e) {
      if (e instanceof ApiError && e.code === "RECENT_LOGIN_REQUIRED") {
        // 최근 로그인이 오래됨 → 다시 로그인한 뒤 한 번 더 시도
        try {
          const ok = await reauthenticate();
          if (ok) {
            await deleteAccount();
            await signOut().catch(() => undefined);
            toast.success("계정을 삭제했어요.");
            router.replace("/");
            return;
          }
        } catch {
          // 팝업을 닫았거나 실패 → 아래 안내
        }
        setNeedLogin(true);
      } else {
        toast.error(e instanceof ApiError ? e.message : "계정을 삭제하지 못했어요.");
      }
    } finally {
      setPending(false);
    }
  }

  return (
    <div className={styles.stack}>
      <PageHeader title="내 계정" />

      <Card aria-labelledby="account-info">
        <CardHeader id="account-info" title="로그인한 계정" />
        <dl className={styles.dl}>
          <dt>이메일</dt>
          <dd>{user?.email ?? "—"}</dd>
          <dt>로그인 방식</dt>
          <dd>{user?.providerData.some((p) => p.providerId === "google.com") ? "구글" : "테스트 계정 (에뮬레이터)"}</dd>
        </dl>
        <p className={[styles.muted, styles.note].join(" ")}>
          이메일은 팀원에게 보이지 않아요. 팀에서는 팀마다 정한 이름으로 보여요.
        </p>
      </Card>

      <Card aria-labelledby="account-teams">
        <CardHeader id="account-teams" title="참여 중인 팀" />
        {status === "loading" ? (
          <Skeleton count={3} />
        ) : teams.length === 0 ? (
          <EmptyState compact title="참여 중인 팀이 없어요" action={<Link href="/teams">팀 만들기 · 초대 코드로 들어가기</Link>} />
        ) : (
          <ul className={styles.teamList}>
            {teams.map((t) => (
              <li key={t.id} className={styles.teamItem}>
                <span>
                  <Link href={`/teams/${t.id}`}>{t.name}</Link>
                  <br />
                  <span className={styles.muted}>{t.course || "과목 미정"}</span>
                </span>
                {t.leaderUid === user?.uid ? (
                  <StatusBadge kind="info" showIcon={false}>
                    팀장
                  </StatusBadge>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <MyCasesCard />

      <Card aria-labelledby="account-actions">
        <CardHeader id="account-actions" title="로그아웃" />
        <div className={styles.row}>
          <p className={styles.muted}>이 기기에서 로그아웃해요. 팀과 기록은 그대로예요.</p>
          <Button variant="secondary" icon={<LogOut size={18} strokeWidth={1.75} aria-hidden="true" />} onClick={logout}>
            로그아웃
          </Button>
        </div>
      </Card>

      <Card className={styles.danger} aria-labelledby="account-delete">
        <CardHeader id="account-delete" title={<span className={styles.dangerTitle}>계정 삭제</span>} />
        <div className={styles.row}>
          <ul className={styles.list}>
            <li>참여 중인 모든 팀에서 나가요. 팀장인 팀은 가장 먼저 들어온 팀원에게 넘어가요.</li>
            <li>팀 기록의 내 이름은 &ldquo;탈퇴한 사용자&rdquo;로 바뀌어요.</li>
            <li>혼자인 팀은 바로 삭제돼요. 되돌릴 수 없어요.</li>
          </ul>
          <Button variant="danger" icon={<Trash2 size={18} strokeWidth={1.75} aria-hidden="true" />} onClick={() => setOpen(true)}>
            계정 삭제
          </Button>
        </div>
      </Card>

      <Dialog
        open={open}
        onClose={() => {
          setOpen(false);
          setConfirm("");
          setNeedLogin(false);
        }}
        variant="danger"
        title="계정을 삭제할까요?"
        description="모든 팀에서 나가고 계정이 지워져요. 되돌릴 수 없어요."
        footer={
          needLogin ? (
            <Button
              onClick={async () => {
                await signOut();
                router.replace("/login?next=/me");
              }}
            >
              다시 로그인하기
            </Button>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setOpen(false)}>
                취소
              </Button>
              <Button variant="danger" loading={pending} disabled={confirm.trim() !== CONFIRM_WORD} onClick={remove}>
                계정 삭제
              </Button>
            </>
          )
        }
      >
        {needLogin ? (
          <p role="alert">안전을 위해 다시 로그인한 뒤 시도해 주세요.</p>
        ) : (
          <TextField label={`확인을 위해 "${CONFIRM_WORD}"를 입력해 주세요`} value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
        )}
      </Dialog>
    </div>
  );
}
