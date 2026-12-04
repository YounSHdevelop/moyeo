// PUT /api/teams/{teamId}/meetings/{meetingId}/attendance/{uid} — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
import { attendanceBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { setAttendance } from "@/server/meetings";

export const PUT = withApi<{ teamId: string; meetingId: string; uid: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, attendanceBody);
  return ok(await setAttendance(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.uid), body.value, serverNow()));
});
