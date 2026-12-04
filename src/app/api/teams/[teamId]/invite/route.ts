// #6 POST /api/teams/{teamId}/invite — 팀장. 이전 코드는 즉시 무효
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { rotateInvite } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await rotateInvite(user.uid, params.teamId), 201);
});
