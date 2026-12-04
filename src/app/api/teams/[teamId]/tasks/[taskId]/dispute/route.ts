// POST /api/teams/{teamId}/tasks/{taskId}/dispute — 팀원: 남의 완료에 이의 제기 (2차 검수 N3)
// DELETE …/dispute — 이의를 올린 사람이 거두기
import { disputeBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { raiseDispute, withdrawDispute } from "@/server/tasks";

type Params = { teamId: string; taskId: string };

export const POST = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, disputeBody);
  return ok(await raiseDispute(user.uid, pathId(params.teamId), pathId(params.taskId), body.reason, serverNow()));
});

export const DELETE = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await withdrawDispute(user.uid, pathId(params.teamId), pathId(params.taskId), serverNow()));
});
