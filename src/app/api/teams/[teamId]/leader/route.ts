// #8 POST /api/teams/{teamId}/leader — 팀장
import { transferLeaderBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { assertNotDemoAccount } from "@/server/demoGuard";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { transferLeader } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  assertNotDemoAccount(user.uid);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, transferLeaderBody);
  return ok(await transferLeader(user.uid, params.teamId, body.toUid));
});
