// #23 POST …/cases/{caseId}/withdraw — 발의자. 투표가 열리기 전 철회
import { requireUser } from "@/server/auth";
import { withdrawCase } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await withdrawCase(user.uid, params.teamId, params.caseId, serverNow()));
});
