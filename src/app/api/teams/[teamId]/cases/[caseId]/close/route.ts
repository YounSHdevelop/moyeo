// #24 POST …/cases/{caseId}/close — 발의자 · 재청자. 검토 기간에 종결 → 해소됨
import { requireUser } from "@/server/auth";
import { closeCase } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await closeCase(user.uid, params.teamId, params.caseId, serverNow()));
});
