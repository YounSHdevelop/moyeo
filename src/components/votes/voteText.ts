// 투표 화면 문구 (4.4 화면 5). 화면에 보이는 문장은 저장하지 않고 투표 문서에서 만든다.
import { formatMonthDay } from "@/domain/date";
import { withJosa } from "@/domain/josa";
import type { Vote, VoteType } from "@/domain/types";
import type { VoteCardState } from "@/domain/vote";
import type { BadgeKind } from "@/components/ui/StatusBadge";

export const TYPE_LABEL: Record<VoteType, string> = { place: "장소", agenda: "안건", role: "역할", kick: "내보내기" };

export const STATE_BADGE: Record<VoteCardState, { kind: BadgeKind; label: string }> = {
  before: { kind: "info", label: "투표 전" },
  voted: { kind: "done", label: "투표 완료" },
  not_eligible: { kind: "neutral", label: "투표권 없음" },
  tallying: { kind: "pending", label: "집계 중" },
  closed: { kind: "closed", label: "마감" },
  void: { kind: "closed", label: "무효" },
  runoff: { kind: "info", label: "결선 중" },
};

/** 메타 줄: "안건 · 이름 공개 · 하나만 선택" */
export function voteSettingsLabel(v: Vote): string {
  const parts = [TYPE_LABEL[v.type], v.anonymous ? "이름 비공개" : "이름 공개", v.multiple ? "여러 개 선택" : "하나만 선택"];
  if (v.resultVisibility === "afterVote") parts.push("투표한 뒤 결과 공개");
  if (v.resultVisibility === "afterClose") parts.push("마감 뒤 결과 공개");
  return parts.join(" · ");
}

export function labelsOf(v: Vote, ids: readonly string[]): string {
  return v.options
    .filter((o) => ids.includes(o.id))
    .map((o) => o.label)
    .join(", ");
}

/** 마감 탭 한 줄 결과: 결과 “팀플 관리 서비스” 4표 / 동점이라 결선에서 하은으로 결정 / 무효 (2/5명 참여) */
export function resultSummary(root: Vote, runoff: Vote | null): string {
  const final = runoff ?? root;
  if (root.status === "cancelled") return "취소됨";
  const r = final.result;
  if (!r) return "집계 중";
  if (r.outcome === "void_quorum") return `무효 (${participationText(final)}명 참여)`;
  if (r.outcome === "void_empty") return "무효 (참여 0명)";
  if (r.outcome === "tie_runoff") return "동점이라 결선 중";
  if (r.outcome === "passed") return "통과";
  if (r.outcome === "rejected") return "통과 안 됨";
  const winner = labelsOf(final, r.winnerOptionIds);
  if (runoff) return `동점이라 결선에서 ${withJosa(winner, "으로/로")} 결정${r.outcome === "draw" ? " (추첨)" : ""}`;
  if (r.outcome === "draw") return `결과 “${winner}” (추첨)`;
  const count = final.tally[r.winnerOptionIds[0]] ?? 0;
  return `결과 “${winner}” ${count}표`;
}

/** 참여 인원 "4/5" (단위 "명"은 부르는 쪽에서 붙인다: "4/5명 참여") */
export function participationText(v: Vote): string {
  const n = v.votedUids.filter((u) => v.eligibleUids.includes(u)).length;
  return `${n}/${v.eligibleUids.length}`;
}

export function endedDateText(v: Vote): string {
  return formatMonthDay(v.result?.finalizedAt ?? v.closesAt);
}
