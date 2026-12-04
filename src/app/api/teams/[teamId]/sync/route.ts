// #12 POST /api/teams/{teamId}/sync — 팀원. 시간이 지나서 생기는 일을 처리 (멱등)
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { syncTeam } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`sync:${user.uid}`, RATE.sync); // 보안 리뷰 L1: 반복 호출로 트랜잭션 부하 방지
  return ok(await syncTeam(user.uid, params.teamId));
});
