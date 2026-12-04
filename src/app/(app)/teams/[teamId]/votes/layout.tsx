// 투표 (S9, 4.2 "votes/layout.tsx + page.tsx"): 목록은 layout이라 다른 투표를 골라도 유지되고 오른쪽 패널만 바뀐다
import { Suspense, type ReactNode } from "react";
import { VotesBoard } from "@/components/votes/VotesBoard";
import { VotesSkeleton } from "@/components/votes/VotesSkeleton";

export const instant = false;

export default function VotesLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<VotesSkeleton />}>
      <VotesBoard>{children}</VotesBoard>
    </Suspense>
  );
}
