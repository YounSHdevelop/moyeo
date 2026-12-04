"use client";

// 투표 화면 오른쪽 패널 자리: 목록만 볼 때(page.tsx) · 상세(/votes/[voteId]).
import { MousePointerClick } from "lucide-react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import type { VoteFormType } from "@/domain/voteForm";
import { useTeam } from "@/hooks/useTeam";
import { VoteDetailPanel } from "./VoteDetailPanel";
import { VoteForm } from "./VoteForm";
import { PanelFrame, useVoteTab, useVotesContext, votesHref } from "./VotesBoard";

const FORM_TYPES: readonly VoteFormType[] = ["place", "agenda", "role"];

/** /votes — ?new=place|agenda|role이면 만들기 양식, 아니면 안내 */
export function VotesIndexPanel() {
  const params = useSearchParams();
  const raw = params.get("new");
  const fromId = params.get("from");
  if (raw !== null) {
    const type = (FORM_TYPES as readonly string[]).includes(raw) ? (raw as VoteFormType) : "agenda";
    return <CreatePanel type={type} fromId={fromId} />;
  }
  return (
    <PanelFrame>
      <EmptyState
        icon={<MousePointerClick size={20} strokeWidth={1.75} />}
        title="투표를 고르면 여기에 자세한 내용이 보여요"
        description="새로 정할 게 있으면 위의 투표 만들기를 눌러 주세요."
      />
    </PanelFrame>
  );
}

function CreatePanel({ type, fromId }: { type: VoteFormType; fromId: string | null }) {
  const { teamId } = useTeam();
  const router = useRouter();
  const tab = useVoteTab();
  const { byId, status } = useVotesContext();
  const from = fromId ? (byId.get(fromId) ?? null) : null;
  if (fromId && status === "loading") {
    return (
      <PanelFrame>
        <Skeleton count={6} />
      </PanelFrame>
    );
  }
  return (
    <PanelFrame>
      <VoteForm
        key={`${type}:${from?.id ?? ""}`}
        initialType={type}
        from={from}
        onCreated={(voteId) => router.push(votesHref(teamId, `/${voteId}`, "open"))}
        onCancel={() => router.push(votesHref(teamId, "", tab))}
      />
    </PanelFrame>
  );
}

/** /votes/[voteId] */
export function VoteDetailRoute() {
  const params = useParams<{ voteId: string }>();
  return <VoteDetailPanel voteId={decodeURIComponent(params.voteId)} />;
}
