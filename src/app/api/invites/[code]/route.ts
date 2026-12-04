// #2 GET /api/invites/{code} — 공개. 팀 이름 · 과목 · 인원만 (팀원 이름 없음)
import { apiError, ok, withApi } from "@/server/http";
import { clientIp, rateLimit, RATE } from "@/server/rateLimit";
import { lookupInvite } from "@/server/teams";

export const GET = withApi<{ code: string }>(async (req, { params }) => {
  await rateLimit(`invitePreview:${clientIp(req)}`, RATE.invitePreview); // 코드 추측 차단
  const found = await lookupInvite(params.code);
  if (found.state === "notFound") throw apiError("NOT_FOUND");
  if (found.state === "expired") throw apiError("INVITE_EXPIRED");
  return ok({ teamName: found.teamName, course: found.course, memberCount: found.memberCount, capacity: found.capacity });
});
