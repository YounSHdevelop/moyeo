// #3 POST /api/invites/{code}/join — 로그인
import { joinInviteBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { joinTeam } from "@/server/teams";

export const POST = withApi<{ code: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`join:${user.uid}`, RATE.join);
  const body = await parseBody(req, joinInviteBody);
  const result = await joinTeam(user.uid, params.code, body.nickname);
  return ok(result, result.joined ? 201 : 200);
});
