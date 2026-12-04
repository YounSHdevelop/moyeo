// POST /api/teams/{teamId}/tasks/{taskId}/leader-action — 팀장 (2차 검수 U1 · N3: 사유를 적고 대신 처리)
//   action: reassign(넘겨받기 · 넘기기) · reopen(완료 취소) · complete(대신 완료). 기록 + 원래 담당자 알림
import { leaderActionBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { leaderAction } from "@/server/tasks";

export const POST = withApi<{ teamId: string; taskId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, leaderActionBody);
  return ok(await leaderAction(user.uid, pathId(params.teamId), pathId(params.taskId), body, serverNow()));
});
