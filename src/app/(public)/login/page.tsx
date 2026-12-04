// 로그인 (S2) — 정적 껍데기 + CSR. ?next= 지원
import type { Metadata } from "next";
import { Suspense } from "react";
import { CenterCard } from "@/components/auth/CenterCard";
import { LoginPanel } from "@/components/auth/LoginPanel";
import { Skeleton } from "@/components/ui/Skeleton";

export const metadata: Metadata = { title: "로그인", robots: { index: false } };

export default function LoginPage() {
  return (
    <CenterCard below="로그인하면 개인정보 처리 안내에 동의한 것으로 봐요.">
      <Suspense fallback={<Skeleton count={4} />}>
        <LoginPanel />
      </Suspense>
    </CenterCard>
  );
}
