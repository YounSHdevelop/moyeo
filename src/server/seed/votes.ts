import "server-only";
// 투표 7건 (원고 4.4 화면 5 · 화면 4 장소 투표): 마감 5건(그중 "발표자"는 동점 → 결선 → 하은) + 결선 1건 + 진행 중 장소 투표 1건.
// 투표 참여 수는 원고의 기여도 표와 맞춘다: 민지 · 하은 · 윤서 5/5, 서준 4/5, 도윤 1/5 (마감된 1차 투표 5건 기준).
import { Timestamp, type WriteBatch } from "firebase-admin/firestore";
import { DAY, HOUR, startOfKstDay } from "@/domain/date";
import type { LogType, Vote, VoteOption, VoteOutcome, VoteType } from "@/domain/types";
import { tallyBallots } from "@/domain/vote";
import { voteToFirestore } from "../votes";
import type { SeedContext, SeedUserKey } from "./context";

type Pick = Partial<Record<SeedUserKey, string[]>>;

interface SeedVote {
  id: string;
  type: VoteType;
  title: string;
  options: { id: string; label: string; note?: string }[];
  by: SeedUserKey;
  createdAt: number;
  closesAt: number;
  ballots: Pick;
  allowAddOption?: boolean;
  outcome?: VoteOutcome; // 없으면 진행 중
  winner?: string[];
  round?: 1 | 2;
  parentVoteId?: string;
  runoffVoteId?: string;
}

/** 진행 중인 장소 투표의 마감: 원고는 "오늘(11/26) 18:00". 시연 때 실제로 투표할 수 있게 지금 이후의 18:00으로 살려 둔다 */
export function placeVoteClosesAt(ctx: SeedContext): number {
  const example = ctx.kst("2026-11-26T18:00");
  if (example - ctx.now >= HOUR) return example;
  let t = startOfKstDay(ctx.now) + 18 * HOUR;
  if (t - ctx.now < HOUR) t += DAY;
  return t;
}

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { db, kst, uid } = ctx;
  const teamRef = db.collection("teams").doc(ctx.teamId.web3);
  const everyone = [uid.minji, uid.seojun, uid.haeun, uid.doyun, uid.me];

  const votes: SeedVote[] = [
    {
      id: "v1",
      type: "agenda",
      title: "프로젝트 주제 정하기",
      options: [
        { id: "v1-a", label: "팀플 관리 서비스" },
        { id: "v1-b", label: "학식 메뉴 알리미" },
        { id: "v1-c", label: "동아리 홍보 게시판" },
      ],
      by: "minji",
      createdAt: kst("2026-11-04T10:00"),
      closesAt: kst("2026-11-05T10:00"),
      ballots: { minji: ["v1-a"], seojun: ["v1-a"], haeun: ["v1-a"], me: ["v1-a"], doyun: ["v1-b"] },
      outcome: "decided",
      winner: ["v1-a"],
    },
    {
      id: "v2",
      type: "agenda",
      title: "회의 요일 정하기",
      options: [
        { id: "v2-a", label: "화 · 금" },
        { id: "v2-b", label: "월 · 목" },
        { id: "v2-c", label: "수 · 토" },
      ],
      by: "minji",
      createdAt: kst("2026-11-06T12:00"),
      closesAt: kst("2026-11-07T12:00"),
      ballots: { minji: ["v2-a"], haeun: ["v2-a"], me: ["v2-a"], seojun: ["v2-b"] },
      outcome: "decided",
      winner: ["v2-a"],
    },
    {
      id: "v3",
      type: "place",
      title: "첫 회의 장소",
      options: [
        { id: "v3-a", label: "중앙도서관 스터디룸 3", note: "무료 · 예약 필요" },
        { id: "v3-b", label: "정문 앞 스터디카페", note: "1인 3,000원" },
      ],
      by: "minji",
      createdAt: kst("2026-11-08T14:00"),
      closesAt: kst("2026-11-09T14:00"),
      ballots: { minji: ["v3-a"], haeun: ["v3-a"], me: ["v3-a"], seojun: ["v3-b"] },
      outcome: "decided",
      winner: ["v3-a"],
    },
    {
      id: "v4",
      type: "agenda",
      title: "발표자는 누가 할까?",
      options: [
        { id: "v4-a", label: "하은" },
        { id: "v4-b", label: "윤서" },
        { id: "v4-c", label: "민지" },
      ],
      by: "minji",
      createdAt: kst("2026-11-17T16:00"),
      closesAt: kst("2026-11-18T16:00"),
      // 1차: 하은 2표(민지, 서준) / 윤서 2표(하은, 윤서) / 민지 0표 → 동점
      ballots: { minji: ["v4-a"], seojun: ["v4-a"], haeun: ["v4-b"], me: ["v4-b"] },
      allowAddOption: false,
      outcome: "tie_runoff",
      winner: ["v4-a", "v4-b"],
      runoffVoteId: "v4r",
    },
    {
      id: "v4r",
      type: "agenda",
      title: "발표자는 누가 할까?",
      options: [
        { id: "v4-a", label: "하은" },
        { id: "v4-b", label: "윤서" },
      ],
      by: "minji",
      createdAt: kst("2026-11-18T16:00"),
      closesAt: kst("2026-11-19T16:00"),
      // 결선: 하은 3표 / 윤서 1표
      ballots: { minji: ["v4-a"], seojun: ["v4-a"], me: ["v4-a"], haeun: ["v4-b"] },
      allowAddOption: false,
      outcome: "decided",
      winner: ["v4-a"],
      round: 2,
      parentVoteId: "v4",
    },
    {
      id: "v5",
      type: "agenda",
      title: "발표 자료 색 정하기",
      options: [
        { id: "v5-a", label: "파랑 계열" },
        { id: "v5-b", label: "초록 계열" },
        { id: "v5-c", label: "무채색" },
      ],
      by: "haeun",
      createdAt: kst("2026-11-20T18:00"),
      closesAt: kst("2026-11-21T18:00"),
      ballots: { minji: ["v5-a"], haeun: ["v5-a"], me: ["v5-a"] },
      outcome: "decided",
      winner: ["v5-a"],
    },
    {
      id: "v6",
      type: "place",
      title: "이번 주 회의 어디서 할까?",
      options: [
        { id: "v6-a", label: "중앙도서관 스터디룸 3", note: "무료 · 예약 필요" },
        { id: "v6-b", label: "정문 앞 스터디카페", note: "1인 3,000원" },
        { id: "v6-c", label: "온라인 (디스코드)" },
      ],
      by: "minji",
      createdAt: kst("2026-11-25T18:00"),
      closesAt: placeVoteClosesAt(ctx),
      ballots: { minji: ["v6-a"], haeun: ["v6-a"], me: ["v6-a"], seojun: ["v6-b"] },
    },
  ];

  const batch: WriteBatch = db.batch();
  const log = (type: LogType, actorUid: string, targetId: string, targetLabel: string, at: number, data: Record<string, string | number | boolean | null>) =>
    batch.set(teamRef.collection("logs").doc(), {
      type,
      actorUid,
      targetType: "vote",
      targetId,
      targetLabel,
      data,
      createdAt: Timestamp.fromMillis(at),
    });

  for (const sv of votes) {
    const options: VoteOption[] = sv.options.map((o) => ({ id: o.id, label: o.label, note: o.note ?? "", url: null, addedBy: uid[sv.by] }));
    const voters = Object.entries(sv.ballots) as [SeedUserKey, string[]][];
    const round = sv.round ?? 1;
    const vote: Vote = {
      id: sv.id,
      type: sv.type,
      title: sv.title,
      description: "",
      options,
      multiple: false,
      anonymous: false,
      allowAddOption: round === 2 ? false : (sv.allowAddOption ?? true),
      resultVisibility: "always",
      quorum: 3,
      eligibleUids: everyone,
      votedUids: voters.map(([k]) => uid[k]),
      tally: tallyBallots(options, voters.map(([, optionIds]) => ({ optionIds }))),
      closesAt: sv.closesAt,
      status: sv.outcome ? "closed" : "open",
      result: sv.outcome ? { outcome: sv.outcome, winnerOptionIds: sv.winner ?? [], finalizedAt: sv.closesAt } : null,
      round,
      parentVoteId: sv.parentVoteId ?? null,
      runoffVoteId: sv.runoffVoteId ?? null,
      caseId: null,
      createdBy: uid[sv.by],
      createdAt: sv.createdAt,
    };
    const ref = teamRef.collection("votes").doc(vote.id);
    batch.set(ref, voteToFirestore(vote));
    voters.forEach(([k, optionIds], i) => {
      batch.set(ref.collection("ballots").doc(uid[k]), {
        uid: uid[k],
        optionIds,
        updatedAt: Timestamp.fromMillis(sv.createdAt + (i + 1) * 47 * 60 * 1000),
      });
    });

    if (round === 1) log("vote.create", uid[sv.by], vote.id, vote.title, vote.createdAt, { voteType: vote.type, round: 1, options: options.length, anonymous: false });
    else log("vote.create", "system", vote.id, vote.title, vote.createdAt, { voteType: vote.type, round: 2, parentVoteId: vote.parentVoteId, options: options.length });
    if (vote.result) {
      const winner = vote.result.outcome === "tie_runoff" ? null : options.filter((o) => vote.result?.winnerOptionIds.includes(o.id)).map((o) => o.label).join(", ");
      log("vote.close", "system", vote.id, vote.title, vote.closesAt, {
        outcome: vote.result.outcome,
        participants: vote.votedUids.length,
        eligible: everyone.length,
        quorum: 3,
        winner,
        drawn: false,
        runoffVoteId: vote.runoffVoteId,
      });
    }
  }
  await batch.commit();
  return { votes: votes.length };
}
