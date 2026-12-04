// #12 POST /api/teams/{teamId}/sync — 팀원. 시간이 지나서 생기는 일을 처리 (멱등)
import { requireUser } from "@/server/auth";
import { ok, withApi } from "@/server/http";
import { syncTeam } from "@/server/teams";

export const POST = withApi<{ teamId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  return ok(await syncTeam(user.uid, params.teamId));
});
