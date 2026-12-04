// (추가) GET /api/me/cases — 로그인. 나에 대한 사건 목록 (/me의 "내 사건 기록"에서 #27로 들어가는 입구)
import { requireUser } from "@/server/auth";
import { listMyCases } from "@/server/cases";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const GET = withApi(async (req) => {
  const user = await requireUser(req);
  await rateLimit(`read:${user.uid}`, RATE.default);
  return ok({ cases: await listMyCases(user.uid) });
});
