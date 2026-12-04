// 팀 공통 (Nested Layout): 사이드바 · 팀 데이터 제공. 페이지를 옮겨도 이 틀은 유지된다
import { Suspense, type ReactNode } from "react";
import { TeamProvider } from "@/components/layout/TeamProvider";
import { TeamShell, TeamShellSkeleton } from "@/components/layout/TeamShell";

// 팀 데이터는 브라우저에서 실시간 구독으로 받는다 (앱 영역 layout과 같은 이유)
export const instant = false;

export default function TeamLayout({ children, params }: LayoutProps<"/teams/[teamId]">) {
  return (
    <Suspense fallback={<TeamShellSkeleton />}>
      <TeamGate params={params}>{children}</TeamGate>
    </Suspense>
  );
}

async function TeamGate({ params, children }: { params: Promise<{ teamId: string }>; children: ReactNode }) {
  const { teamId } = await params;
  return (
    <TeamProvider teamId={decodeURIComponent(teamId)} fallback={<TeamShellSkeleton />}>
      <TeamShell>{children}</TeamShell>
    </TeamProvider>
  );
}
