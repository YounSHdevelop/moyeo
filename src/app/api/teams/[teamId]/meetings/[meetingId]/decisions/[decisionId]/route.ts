// PATCH, DELETE /api/teams/{teamId}/meetings/{meetingId}/decisions/{decisionId} — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { decisionBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { updateDecision } from "@/server/meetings";

export const PATCH = withApi<{ teamId: string; meetingId: string; decisionId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, decisionBody);
  return ok(await updateDecision(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.decisionId), body, serverNow()));
});

export const DELETE = withApi<{ teamId: string; meetingId: string; decisionId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await updateDecision(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.decisionId), null, serverNow()));
});
