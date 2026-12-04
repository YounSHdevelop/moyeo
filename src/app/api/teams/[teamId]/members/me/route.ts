// #7 PATCH /api/teams/{teamId}/members/me — 팀원
import { updateMyProfileBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { updateMyProfile } from "@/server/teams";

export const PATCH = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, updateMyProfileBody);
  return ok(await updateMyProfile(user.uid, params.teamId, body));
});
