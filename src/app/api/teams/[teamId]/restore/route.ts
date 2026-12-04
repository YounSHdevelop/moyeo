// #11 POST /api/teams/{teamId}/restore — 팀원 누구나 (삭제 유예 취소)
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { restoreTeam } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await restoreTeam(user.uid, params.teamId));
});
