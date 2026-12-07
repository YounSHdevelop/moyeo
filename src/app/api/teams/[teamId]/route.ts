// #5 PATCH /api/teams/{teamId} — 팀장 / #10 DELETE /api/teams/{teamId} — 팀장
import { deleteTeamBody, updateTeamBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { assertNotDemoAccount } from "@/server/demoGuard";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { requestDeleteTeam, updateTeam } from "@/server/teams";

type Params = { teamId: string };

export const PATCH = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, updateTeamBody);
  return ok(await updateTeam(user.uid, params.teamId, body));
});

export const DELETE = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  assertNotDemoAccount(user.uid);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, deleteTeamBody);
  return ok(await requestDeleteTeam(user.uid, params.teamId, body.confirmName));
});
