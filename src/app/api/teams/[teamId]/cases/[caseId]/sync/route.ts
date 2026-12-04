// #26 POST …/cases/{caseId}/sync — 팀원. 시간 경과 · 근거 해소 · 투표 결과 반영 (멱등)
import { requireUser } from "@/server/auth";
import { syncCase } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await syncCase(user.uid, params.teamId, params.caseId, serverNow()));
});
