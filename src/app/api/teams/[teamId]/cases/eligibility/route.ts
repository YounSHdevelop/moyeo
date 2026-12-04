// #19 GET /api/teams/{teamId}/cases/eligibility?targetUid= — 팀원. 경고 올리기 가능 여부 · 자동 근거 · 참고 기록
import { eligibilityQuery } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { checkEligibility } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, validate, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const GET = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`read:${user.uid}`, RATE.default);
  const query = validate(eligibilityQuery, Object.fromEntries(new URL(req.url).searchParams));
  return ok(await checkEligibility(user.uid, params.teamId, query.targetUid, serverNow()));
});
