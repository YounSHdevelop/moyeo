// POST /api/teams/{teamId}/tasks/{taskId}/accept — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { acceptTask } from "@/server/tasks";

export const POST = withApi<{ teamId: string; taskId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await acceptTask(user.uid, pathId(params.teamId), pathId(params.taskId), serverNow()));
});
