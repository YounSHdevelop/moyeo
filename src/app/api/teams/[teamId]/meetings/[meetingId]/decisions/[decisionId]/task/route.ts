// POST /api/teams/{teamId}/meetings/{meetingId}/decisions/{decisionId}/task — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { decisionToTaskBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { decisionToTask } from "@/server/meetings";

export const POST = withApi<{ teamId: string; meetingId: string; decisionId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, decisionToTaskBody);
  return ok(await decisionToTask(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.decisionId), body.order, serverNow()), 201);
});
