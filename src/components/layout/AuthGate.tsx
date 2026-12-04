"use client";

import { useRouter } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuth } from "@/hooks/useAuth";
import styles from "./AuthGate.module.css";

/** 로그인 확인 (앱 영역 공통). 로그인 안 했으면 /login?next=지금 주소 로, 직접 로그아웃했으면 / 로 */
export function AuthGate({ children }: { children: ReactNode }) {
  const { status, signedOutByUser } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (status === "out") {
      // 직접 로그아웃했으면 첫 화면으로 (로그인 화면으로 보내지 않는다)
      if (signedOutByUser) {
        router.replace("/");
        return;
      }
      const here = `${window.location.pathname}${window.location.search}`;
      router.replace(`/login?next=${encodeURIComponent(here)}`);
    }
  }, [status, signedOutByUser, router]);

  if (status !== "in") {
    return (
      <div className={styles.wait}>
        <Skeleton count={3} />
      </div>
    );
  }
  return <>{children}</>;
}
