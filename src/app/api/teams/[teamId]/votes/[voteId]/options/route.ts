// #16 POST /api/teams/{teamId}/votes/{voteId}/options — 팀원 (allowAddOption이 켜진 투표만)
import { addOptionBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { addOption } from "@/server/votes";

export const POST = withApi<{ teamId: string; voteId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, addOptionBody);
  return ok(await addOption(user.uid, params.teamId, params.voteId, body), 201);
});
