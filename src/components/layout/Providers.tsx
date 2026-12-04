"use client";

import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/Toast";
import { AuthProvider } from "@/hooks/useAuth";
import { OfflineBanner } from "./OfflineBanner";
import { SessionExpiredDialog } from "./SessionExpiredDialog";

/** 앱 전체 공통: 로그인 상태, 토스트, 오프라인 띠, 로그인 만료 창 */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <ToastProvider>
        <OfflineBanner />
        {children}
        <SessionExpiredDialog />
      </ToastProvider>
    </AuthProvider>
  );
}
