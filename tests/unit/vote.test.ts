import { describe, expect, it } from "vitest";
import { HOUR } from "../../src/domain/date";
import type { Vote } from "../../src/domain/types";
import {
  KICK_NO,
  KICK_YES,
  allVoted,
  applyBallotChange,
  canFinalize,
  decide,
  isValidClosesAt,
  isVoteEnded,
  leadingOption,
  majorityOf,
  makeRunoff,
  participantCount,
  percentOf,
  quorumFor,
  resultAccess,
  shouldAutoClose,
  statusAfter,
  tallyBallots,
  usesPrivateTally,
  validateBallot,
  voteCardState,
} from "../../src/domain/vote";
import { NOW, U, votes } from "./fixtures/webp3";

const v = (id: string): Vote => {
  const found = votes.find((x) => x.id === id);
  if (!found) throw new Error(id);
  return found;
};

function agenda(over: Partial<Vote> = {}): Vote {
  return {
    ...v("v1"),
    options: [
      { id: "a", label: "A", note: "", url: null, addedBy: U.minji },
      { id: "b", label: "B", note: "", url: null, addedBy: U.minji },
      { id: "c", label: "C", note: "", url: null, addedBy: U.minji },
    ],
    votedUids: [],
    tally: {},
    status: "open",
    result: null,
    ...over,
  };
}

function kick(over: Partial<Vote> = {}): Vote {
  const eligibleUids = [U.minji, U.seojun, U.haeun, U.me];
  return {
    ...agenda(),
    type: "kick",
    options: [
      { id: KICK_YES, label: "찬성", note: "", url: null, addedBy: U.minji },
      { id: KICK_NO, label: "반대", note: "", url: null, addedBy: U.minji },
    ],
    anonymous: true,
    resultVisibility: "afterClose",
    eligibleUids,
    quorum: eligibleUids.length,
    caseId: "c1",
    ...over,
  };
}

describe("정족수", () => {
  it("과반 = floor(n/2)+1", () => {
    expect([0, 1, 2, 3, 4, 5, 8].map(majorityOf)).toEqual([0, 1, 2, 2, 3, 3, 5]);
    expect(quorumFor("place", 5)).toBe(3);
    expect(quorumFor("kick", 4)).toBe(4);
  });

  it("정족수 딱 과반(5명 중 3명)이면 결과 인정, 2명이면 무효", () => {
    const three = decide(agenda({ votedUids: [U.minji, U.seojun, U.haeun] }), { a: 2, b: 1, c: 0 });
    expect(three.outcome).toBe("decided");
    expect(three.winnerOptionIds).toEqual(["a"]);
    const two = decide(agenda({ votedUids: [U.minji, U.seojun] }), { a: 2 });
    expect(two).toMatchObject({ outcome: "void_quorum", participants: 2, eligible: 5, quorum: 3 });
    expect(statusAfter(two.outcome)).toBe("void");
  });

  it("0표는 void_empty", () => {
    expect(decide(agenda(), {}).outcome).toBe("void_empty");
  });

  it("중간에 나간 사람은 분모 · 참여자에서 빠진다", () => {
    const vote = agenda({ eligibleUids: [U.minji, U.seojun, U.haeun, U.me], votedUids: [U.minji, U.doyun] });
    expect(participantCount(vote)).toBe(1);
    expect(allVoted(agenda({ eligibleUids: [U.minji], votedUids: [U.minji, U.doyun] }))).toBe(true);
  });
});

describe("결과 판정 decide", () => {
  it("최다 득표 1개 → decided (4.4 v1: 팀플 관리 서비스 4표)", () => {
    const r = decide(v("v1"), v("v1").tally);
    expect(r.outcome).toBe("decided");
    expect(r.winnerOptionIds).toEqual(["a"]);
  });

  it("4.4 v4: 1차 하은 2 · 윤서 2 동점 → 결선, 결선 하은 3 · 윤서 1 → 하은", () => {
    const first = decide(v("v4"), { haeun: 2, me: 2, minji: 0 });
    expect(first.outcome).toBe("tie_runoff");
    expect(first.winnerOptionIds).toEqual(["haeun", "me"]);
    expect(first.tiedOptionIds).toEqual(["haeun", "me"]);

    const runoff = makeRunoff(v("v4"), first.tiedOptionIds, NOW);
    expect(runoff).not.toBeNull();
    expect(runoff?.round).toBe(2);
    expect(runoff?.options.map((o) => o.id)).toEqual(["haeun", "me"]);
    expect(runoff?.closesAt).toBe(NOW + 24 * HOUR);
    expect(runoff?.parentVoteId).toBe("v4");
    expect(runoff?.eligibleUids).toEqual(v("v4").eligibleUids);

    const second = decide(v("v4r"), v("v4r").tally);
    expect(second.outcome).toBe("decided");
    expect(second.winnerOptionIds).toEqual(["haeun"]);
  });

  it("결선도 동점이면 추첨(draw)으로 1개, 결선은 다시 만들지 않는다", () => {
    const r = decide({ ...v("v4r"), round: 2 }, { haeun: 2, me: 2 }, () => 1);
    expect(r.outcome).toBe("draw");
    expect(r.winnerOptionIds).toEqual(["me"]);
    expect(r.tiedOptionIds).toEqual(["haeun", "me"]);
    expect(makeRunoff(v("v4r"), ["haeun", "me"], NOW)).toBeNull();
  });

  it("추첨 함수가 범위를 벗어나도 동점 후보 안에서 고른다", () => {
    const r = decide({ ...v("v4r"), round: 2 }, { haeun: 2, me: 2 }, () => 99);
    expect(r.winnerOptionIds).toEqual(["me"]);
  });

  it("세 후보 동점도 결선", () => {
    const r = decide(agenda({ votedUids: [U.minji, U.seojun, U.haeun] }), { a: 1, b: 1, c: 1 });
    expect(r.outcome).toBe("tie_runoff");
    expect(r.winnerOptionIds).toEqual(["a", "b", "c"]);
  });
});

describe("추방 투표 판정 (대상자 제외 전원 참여 · 전원 찬성)", () => {
  const all4 = [U.minji, U.seojun, U.haeun, U.me];

  it("4명 전원 찬성 → passed", () => {
    expect(decide(kick({ votedUids: all4 }), { yes: 4, no: 0 }).outcome).toBe("passed");
  });

  it("한 명 반대 → rejected", () => {
    expect(decide(kick({ votedUids: all4 }), { yes: 3, no: 1 }).outcome).toBe("rejected");
  });

  it("한 명 미투표 → rejected (3/4 모두 찬성이어도)", () => {
    expect(decide(kick({ votedUids: all4.slice(0, 3) }), { yes: 3 }).outcome).toBe("rejected");
  });

  it("0표 → rejected (무효가 아니라 부결)", () => {
    expect(decide(kick(), {}).outcome).toBe("rejected");
  });

  it("투표권자가 3명 미만으로 줄면 무효(void_quorum)", () => {
    const r = decide(kick({ eligibleUids: [U.minji, U.seojun], votedUids: [U.minji, U.seojun] }), { yes: 2 });
    expect(r.outcome).toBe("void_quorum");
    expect(r.winnerOptionIds).toEqual([]);
  });

  it("투표권자 딱 3명 전원 찬성 → passed", () => {
    const three = [U.minji, U.seojun, U.haeun];
    expect(decide(kick({ eligibleUids: three, votedUids: three }), { yes: 3 }).outcome).toBe("passed");
  });

  it("조기 마감 없음 · 비공개 집계 · 득표수 비공개", () => {
    const k = kick({ votedUids: all4 });
    expect(shouldAutoClose(k)).toBe(false);
    expect(canFinalize(k, k.closesAt - 1)).toBe(false);
    expect(canFinalize(k, k.closesAt)).toBe(true);
    expect(usesPrivateTally(k)).toBe(true);
    expect(resultAccess(k, U.minji, k.closesAt + 1)).toEqual({ counts: false, outcome: false });
    expect(resultAccess({ ...k, status: "closed" }, U.minji, k.closesAt + 1)).toEqual({ counts: false, outcome: true });
  });
});

describe("마감 · 조기 마감", () => {
  it("closesAt 시각부터 마감, 1ms 전은 열림", () => {
    const vote = v("v6");
    expect(isVoteEnded(vote, vote.closesAt - 1)).toBe(false);
    expect(isVoteEnded(vote, vote.closesAt)).toBe(true);
  });

  it("전원 투표하면 일반 투표는 자동 마감", () => {
    const vote = { ...v("v6"), votedUids: [U.minji, U.seojun, U.haeun, U.me, U.doyun] };
    expect(shouldAutoClose(vote)).toBe(true);
    expect(canFinalize(vote, NOW)).toBe(true);
    expect(canFinalize(v("v6"), NOW)).toBe(false);
  });

  it("마감 길이는 1시간~14일", () => {
    expect(isValidClosesAt(0, HOUR)).toBe(true);
    expect(isValidClosesAt(0, HOUR - 1)).toBe(false);
    expect(isValidClosesAt(0, 14 * 24 * HOUR)).toBe(true);
    expect(isValidClosesAt(0, 14 * 24 * HOUR + 1)).toBe(false);
  });
});

describe("용지 검증 · 집계", () => {
  it("없는 선택지 · 중복 · 0개 · 단일인데 2개 → INVALID_OPTION", () => {
    const vote = agenda();
    expect(validateBallot(vote, ["a"])).toBeNull();
    expect(validateBallot(vote, ["z"])).toBe("INVALID_OPTION");
    expect(validateBallot(vote, [])).toBe("INVALID_OPTION");
    expect(validateBallot(vote, ["a", "b"])).toBe("INVALID_OPTION");
    expect(validateBallot({ ...vote, multiple: true }, ["a", "b"])).toBeNull();
    expect(validateBallot({ ...vote, multiple: true }, ["a", "a"])).toBe("INVALID_OPTION");
    expect(validateBallot(kick({ multiple: true }), [KICK_YES, KICK_NO])).toBe("INVALID_OPTION");
  });

  it("표 바꾸기: 이전 -1 · 새 +1, 총합 그대로", () => {
    const t = applyBallotChange({ a: 2, b: 1, c: 0 }, ["a"], ["b"]);
    expect(t).toEqual({ a: 1, b: 2, c: 0 });
    expect(applyBallotChange({ a: 0 }, null, ["a"])).toEqual({ a: 1 });
  });

  it("용지로 처음부터 집계", () => {
    const t = tallyBallots(agenda().options, [{ optionIds: ["a"] }, { optionIds: ["a", "b"] }, { optionIds: ["zz"] }]);
    expect(t).toEqual({ a: 2, b: 1, c: 0 });
  });

  it("1위 · 비율 (화면 4: 중앙도서관 3표 75%)", () => {
    const vote = v("v6");
    expect(leadingOption(vote, vote.tally)?.option.id).toBe("lib");
    expect(percentOf(3, 4)).toBe(75);
    expect(percentOf(1, 0)).toBe(0);
  });
});

describe("결과 공개 시점", () => {
  it("always: 항상 / afterVote: 투표했거나 마감 뒤 / afterClose: 확정 뒤", () => {
    const open = v("v6");
    expect(resultAccess(open, U.doyun, NOW).counts).toBe(true);
    const afterVote = { ...open, resultVisibility: "afterVote" as const };
    expect(resultAccess(afterVote, U.doyun, NOW).counts).toBe(false);
    expect(resultAccess(afterVote, U.me, NOW).counts).toBe(true);
    expect(resultAccess(afterVote, U.doyun, open.closesAt).counts).toBe(true);
    const afterClose = { ...open, resultVisibility: "afterClose" as const };
    expect(resultAccess(afterClose, U.me, open.closesAt + 1).counts).toBe(false);
    expect(resultAccess({ ...afterClose, status: "closed" }, U.me, open.closesAt + 1).counts).toBe(true);
    expect(usesPrivateTally(afterClose)).toBe(true);
    expect(usesPrivateTally(open)).toBe(false);
  });
});

describe("투표 카드 7상태", () => {
  it("투표 전 · 투표함 · 투표권 없음 · 집계 중", () => {
    const open = v("v6");
    expect(voteCardState(open, U.doyun, NOW)).toBe("before");
    expect(voteCardState(open, U.me, NOW)).toBe("voted");
    expect(voteCardState(open, "u-newbie", NOW)).toBe("not_eligible");
    expect(voteCardState(open, U.me, open.closesAt)).toBe("tallying");
  });

  it("마감 · 무효 · 결선 진행 중", () => {
    expect(voteCardState(v("v1"), U.me, NOW)).toBe("closed");
    expect(voteCardState({ ...v("v1"), status: "void" }, U.me, NOW)).toBe("void");
    expect(voteCardState({ ...v("v1"), status: "cancelled" }, U.me, NOW)).toBe("void");
    expect(voteCardState(v("v4"), U.me, NOW, { ...v("v4r"), status: "open" })).toBe("runoff");
    expect(voteCardState(v("v4"), U.me, NOW, v("v4r"))).toBe("closed");
  });
});

describe("보안 리뷰 M1 · M2: 득표수 공개", () => {
  it("항상 공개 · 기명만 공개 집계, 나머지(추방 · 마감 뒤 · 투표한 뒤 · 익명)는 비공개 집계", async () => {
    const { usesPrivateTally, sharesTallyAfterVote, effectiveResultVisibility } = await import("../../src/domain/vote");
    expect(usesPrivateTally({ type: "agenda", resultVisibility: "always", anonymous: false })).toBe(false);
    expect(usesPrivateTally({ type: "agenda", resultVisibility: "afterVote", anonymous: false })).toBe(true);
    expect(usesPrivateTally({ type: "agenda", resultVisibility: "always", anonymous: true })).toBe(true);
    expect(usesPrivateTally({ type: "kick", resultVisibility: "always", anonymous: true })).toBe(true);
    expect(sharesTallyAfterVote({ type: "agenda", resultVisibility: "afterVote", anonymous: false })).toBe(true);
    expect(sharesTallyAfterVote({ type: "agenda", resultVisibility: "afterVote", anonymous: true })).toBe(false);
    expect(effectiveResultVisibility(true, "always")).toBe("afterClose");
    expect(effectiveResultVisibility(false, "afterVote")).toBe("afterVote");
  });
});
