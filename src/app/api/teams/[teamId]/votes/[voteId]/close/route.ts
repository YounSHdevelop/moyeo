// #17 POST /api/teams/{teamId}/votes/{voteId}/close — 팀원. 마감 뒤 결과 확정 (이미 닫혔으면 같은 결과)
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { closeVote } from "@/server/votes";

export const POST = withApi<{ teamId: string; voteId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`vote:${user.uid}`, RATE.vote);
  return ok(await closeVote(user.uid, params.teamId, params.voteId));
});
