// PUT /api/teams/{teamId}/schedules/{scheduleId}/place-vote — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { placeVoteBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { linkPlaceVote } from "@/server/schedules";

export const PUT = withApi<{ teamId: string; scheduleId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, placeVoteBody);
  return ok(await linkPlaceVote(user.uid, pathId(params.teamId), pathId(params.scheduleId), body.voteId));
});
