// PUT /api/teams/{teamId}/tasks/{taskId}/assignee — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { assignTaskBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { assignTask } from "@/server/tasks";

export const PUT = withApi<{ teamId: string; taskId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, assignTaskBody);
  return ok(await assignTask(user.uid, pathId(params.teamId), pathId(params.taskId), body.assigneeUid, serverNow()));
});
