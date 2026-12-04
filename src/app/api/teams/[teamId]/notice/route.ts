// PUT, DELETE /api/teams/{teamId}/notice — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { noticeBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { setPinnedNotice } from "@/server/schedules";

export const PUT = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, noticeBody);
  return ok(await setPinnedNotice(user.uid, pathId(params.teamId), body.text, serverNow()));
});

export const DELETE = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await setPinnedNotice(user.uid, pathId(params.teamId), null, serverNow()));
});
