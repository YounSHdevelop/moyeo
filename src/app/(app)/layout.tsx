import type { Metadata } from "next";
import { AuthGate } from "@/components/layout/AuthGate";

export const metadata: Metadata = { robots: { index: false } };

// 앱 영역은 로그인 확인(브라우저)과 실시간 구독으로 그린다 → 서버 프리렌더로 즉시 그릴 수 있는 화면이 아니다.
// 이동 중에는 각 화면의 스켈레톤이 먼저 보인다.
export const instant = false;

/** 앱 영역 공통: 로그인 확인. 로그인 안 했으면 /login?next= 로 */
export default function AppLayout({ children }: LayoutProps<"/">) {
  return <AuthGate>{children}</AuthGate>;
}
