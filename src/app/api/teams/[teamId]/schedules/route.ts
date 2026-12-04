// POST /api/teams/{teamId}/schedules — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { createScheduleBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { createSchedule } from "@/server/schedules";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, createScheduleBody);
  return ok(await createSchedule(user.uid, pathId(params.teamId), body, serverNow()), 201);
});
