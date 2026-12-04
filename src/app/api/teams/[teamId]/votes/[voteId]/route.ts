// #18 DELETE /api/teams/{teamId}/votes/{voteId} — 만든 사람. 아무도 투표하기 전에만 취소
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { cancelVote } from "@/server/votes";

export const DELETE = withApi<{ teamId: string; voteId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await cancelVote(user.uid, params.teamId, params.voteId));
});
