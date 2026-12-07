// #9 POST /api/teams/{teamId}/leave — 팀원
import { leaveTeamBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { assertNotDemoAccount } from "@/server/demoGuard";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { leaveTeam } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  assertNotDemoAccount(user.uid);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, leaveTeamBody);
  return ok(await leaveTeam(user.uid, params.teamId, body.successorUid));
});
