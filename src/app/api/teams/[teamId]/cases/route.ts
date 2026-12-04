// #20 POST /api/teams/{teamId}/cases — 팀원(대상자 본인 제외). 경고 발의
import { proposeCaseBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { proposeCase } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`proposeCase:${user.uid}`, RATE.proposeCase);
  const body = await parseBody(req, proposeCaseBody);
  return ok(await proposeCase(user.uid, params.teamId, body, serverNow()), 201);
});
