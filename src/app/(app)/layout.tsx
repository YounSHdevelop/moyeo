import type { Metadata } from "next";
import { AuthGate } from "@/components/layout/AuthGate";

export const metadata: Metadata = { robots: { index: false } };

/** 앱 영역 공통: 로그인 확인. 로그인 안 했으면 /login?next= 로 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <AuthGate>{children}</AuthGate>;
}
