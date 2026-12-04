// PATCH /api/teams/{teamId}/meetings/{meetingId} — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { editMeetingBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { editMeeting } from "@/server/meetings";

export const PATCH = withApi<{ teamId: string; meetingId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, editMeetingBody);
  return ok(await editMeeting(user.uid, pathId(params.teamId), pathId(params.meetingId), body, serverNow()));
});
