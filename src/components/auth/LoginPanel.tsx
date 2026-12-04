"use client";

import { TriangleAlert } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { Button } from "@/components/ui/Button";
import { useToast } from "@/components/ui/Toast";
import { safeNextPath } from "@/domain/safeNext";
import { useAuth } from "@/hooks/useAuth";
import { USE_EMULATORS } from "@/lib/firebase/client";
import { GoogleMark } from "./GoogleMark";
import styles from "./LoginPanel.module.css";

/** 에뮬레이터 전용 테스트 계정 (/api/dev/seed가 만든다) */
export const TEST_ACCOUNTS = [
  { name: "민지", note: "팀장", email: "minji@test.dev", colorIndex: 0 },
  { name: "서준", note: "백엔드", email: "seojun@test.dev", colorIndex: 1 },
  { name: "하은", note: "디자인", email: "haeun@test.dev", colorIndex: 2 },
  { name: "도윤", note: "조사", email: "doyun@test.dev", colorIndex: 3 },
  { name: "나", note: "프론트", email: "me@test.dev", colorIndex: 4 },
] as const;
const TEST_PASSWORD = "moyeo1234";

function firebaseCode(e: unknown): string {
  return typeof e === "object" && e !== null && "code" in e ? String((e as { code: unknown }).code) : "";
}

export function LoginPanel() {
  const { status, signIn, signInWithRedirectFlow, signInWithTestAccount } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNextPath(params.get("next"));
  const expired = params.get("expired") === "1";
  const toast = useToast();
  const [pending, setPending] = useState<string | null>(null);
  const [popupBlocked, setPopupBlocked] = useState(false);

  // 이미 로그인했으면 가려던 곳으로
  useEffect(() => {
    if (status === "in") router.replace(next);
  }, [status, next, router]);

  async function google() {
    setPending("google");
    setPopupBlocked(false);
    try {
      await signIn();
    } catch (e) {
      const code = firebaseCode(e);
      if (code === "auth/popup-blocked") setPopupBlocked(true);
      else if (code !== "auth/popup-closed-by-user" && code !== "auth/cancelled-popup-request") {
        toast.error("로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.");
      }
      // 로그인 창을 닫으면 조용히 원래 화면 유지 (3.2 A1)
    } finally {
      setPending(null);
    }
  }

  async function testLogin(email: string) {
    setPending(email);
    try {
      await signInWithTestAccount(email, TEST_PASSWORD);
    } catch (e) {
      const code = firebaseCode(e);
      toast.error(
        code === "auth/user-not-found" || code === "auth/invalid-credential"
          ? "테스트 계정이 없어요. 먼저 예시 데이터(/api/dev/seed)를 넣어 주세요."
          : "로그인하지 못했어요. 에뮬레이터가 켜져 있는지 확인해 주세요.",
      );
    } finally {
      setPending(null);
    }
  }

  const busy = pending !== null || status === "in";

  return (
    <>
      <div className={styles.head}>
        <h1>로그인</h1>
        <p className={styles.sub}>구글 계정 하나로 시작해요. 팀원은 초대 링크로 들어와요.</p>
      </div>

      {expired ? (
        <div className={styles.notice} role="alert">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <div className={styles.noticeBody}>
            <span>로그인이 만료됐어요. 다시 로그인해 주세요.</span>
          </div>
        </div>
      ) : null}

      <Button onClick={google} loading={pending === "google"} disabled={busy} fullWidth className={styles.google} icon={<GoogleMark />}>
        구글로 로그인
      </Button>

      {popupBlocked ? (
        <div className={styles.notice} role="alert">
          <TriangleAlert size={16} strokeWidth={1.75} aria-hidden="true" />
          <div className={styles.noticeBody}>
            <span>팝업이 차단됐어요. 주소창 오른쪽에서 허용해 주세요.</span>
            <Button size="sm" variant="secondary" onClick={() => signInWithRedirectFlow()}>
              이 창에서 로그인하기
            </Button>
          </div>
        </div>
      ) : null}

      <p className={styles.info}>가입 시 저장되는 정보: 구글 계정 식별값, 팀에서 쓸 닉네임. 이메일은 팀원에게 보이지 않아요.</p>

      {USE_EMULATORS ? (
        <section aria-labelledby="test-accounts" className={styles.testSection}>
          <p className={styles.divider} id="test-accounts">
            테스트 계정으로 로그인 (에뮬레이터 전용)
          </p>
          <ul className={styles.testList}>
            {TEST_ACCOUNTS.map((a) => (
              <li key={a.email}>
                <button type="button" className={styles.testButton} onClick={() => testLogin(a.email)} disabled={busy} aria-busy={pending === a.email || undefined}>
                  <Avatar name={a.name} colorIndex={a.colorIndex} size={24} />
                  <span className={styles.testName}>
                    {a.name} · {a.note}
                    <span className={styles.testEmail}>{a.email}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <p className={styles.testNote}>비밀번호는 모두 {TEST_PASSWORD} — 실제 서비스에서는 보이지 않아요.</p>
        </section>
      ) : null}
    </>
  );
}
