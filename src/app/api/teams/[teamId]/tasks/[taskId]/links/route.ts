// POST /api/teams/{teamId}/tasks/{taskId}/links — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { addLinkBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { addTaskLink } from "@/server/tasks";

export const POST = withApi<{ teamId: string; taskId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, addLinkBody);
  return ok(await addTaskLink(user.uid, pathId(params.teamId), pathId(params.taskId), body, serverNow()));
});
