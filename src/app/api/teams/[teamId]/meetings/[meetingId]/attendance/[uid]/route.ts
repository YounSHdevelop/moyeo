// PUT /api/teams/{teamId}/meetings/{meetingId}/attendance/{uid} — 팀원 (보안 리뷰: 브라우저 직접 쓰기 → 서버)
//   내 것은 참석 · 불참 표시, 남의 것은 "불참 확인"(value: absent)만 (2차 검수 N2)
// DELETE …/attendance/{uid} — 내가 한 불참 확인 거두기 (2차 검수)
import { attendanceBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, pathId, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { setAttendance, withdrawAbsenceConfirm } from "@/server/meetings";

type Params = { teamId: string; meetingId: string; uid: string };

export const PUT = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, attendanceBody);
  return ok(await setAttendance(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.uid), body.value, serverNow()));
});

export const DELETE = withApi<Params>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await withdrawAbsenceConfirm(user.uid, pathId(params.teamId), pathId(params.meetingId), pathId(params.uid), serverNow()));
});
