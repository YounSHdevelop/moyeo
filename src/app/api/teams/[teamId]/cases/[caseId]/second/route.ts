// #21 POST …/cases/{caseId}/second — 팀원(발의자 · 대상자 제외). 재청 → 소명 기간
import { requireUser } from "@/server/auth";
import { secondCase } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await secondCase(user.uid, params.teamId, params.caseId, serverNow()));
});
