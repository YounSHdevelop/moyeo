// #4 POST /api/teams — 로그인
import { createTeamBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { createTeam } from "@/server/teams";

export const POST = withApi(async (req) => {
  const user = await requireUser(req);
  await rateLimit(`createTeam:${user.uid}`, RATE.createTeam);
  const body = await parseBody(req, createTeamBody);
  return ok(await createTeam(user.uid, body), 201);
});
