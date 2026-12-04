// #3 POST /api/invites/{code}/join — 로그인
import { joinInviteBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { serverNow } from "@/server/clock";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { joinTeam } from "@/server/teams";

export const POST = withApi<{ code: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`join:${user.uid}`, RATE.join);
  const body = await parseBody(req, joinInviteBody);
  // 이메일은 추방된 사람의 재가입 확인(해시 비교)에만 쓰고 저장하지 않는다 (보안 리뷰 H8)
  const result = await joinTeam(user.uid, params.code, body.nickname, serverNow(), user.email);
  return ok(result, result.joined ? 201 : 200);
});
