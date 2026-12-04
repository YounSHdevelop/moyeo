// #27 GET /api/me/cases/{caseId}?teamId= — 그 사건의 대상자. 추방 · 탈퇴 뒤에도 자기 사건 기록을 본다 (규칙 16)
import { meCaseQuery } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { getMyCase } from "@/server/cases";
import { ok, validate, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const GET = withApi<{ caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`read:${user.uid}`, RATE.default);
  const query = validate(meCaseQuery, Object.fromEntries(new URL(req.url).searchParams));
  return ok(await getMyCase(user.uid, query.teamId, params.caseId));
});
