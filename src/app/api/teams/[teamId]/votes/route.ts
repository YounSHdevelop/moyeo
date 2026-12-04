// #14 POST /api/teams/{teamId}/votes — 팀원. type "kick"은 422 (추방 투표는 사건 절차로만)
import { createVoteBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { createVote } from "@/server/votes";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, createVoteBody);
  return ok(await createVote(user.uid, params.teamId, body), 201);
});
