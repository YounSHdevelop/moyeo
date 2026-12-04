// POST /api/teams/{teamId}/tasks/{taskId}/dispute/agree — 팀원: 올라온 이의에 동의 → 완료 취소 (팀원 2명 합의, 2차 검수 N3)
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { agreeDispute } from "@/server/tasks";

export const POST = withApi<{ teamId: string; taskId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await agreeDispute(user.uid, pathId(params.teamId), pathId(params.taskId), serverNow()));
});
