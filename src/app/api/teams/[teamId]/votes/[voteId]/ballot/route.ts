// #15 PUT /api/teams/{teamId}/votes/{voteId}/ballot — 투표권자. 다시 보내면 표 바꾸기 (1인 1표)
import { castBallotBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { castBallot } from "@/server/votes";

export const PUT = withApi<{ teamId: string; voteId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`vote:${user.uid}`, RATE.vote);
  const body = await parseBody(req, castBallotBody);
  return ok(await castBallot(user.uid, params.teamId, params.voteId, body.optionIds));
});
