// #25 POST …/cases/{caseId}/vote — 발의자 · 재청자. 추방 투표 열기 (48시간, 익명, 대상자 뺀 전원)
import { requireUser } from "@/server/auth";
import { assertNotDemoAccount } from "@/server/demoGuard";
import { openKickVote } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const POST = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  assertNotDemoAccount(user.uid);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await openKickVote(user.uid, params.teamId, params.caseId, serverNow()), 201);
});
