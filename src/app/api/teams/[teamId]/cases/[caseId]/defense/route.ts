// #22 PUT …/cases/{caseId}/defense — 대상자 본인. 소명 기간에만 쓰고 고칠 수 있다 (1~1000자)
import { defenseBody } from "@/domain/schemas";
import { requireUser } from "@/server/auth";
import { saveDefense } from "@/server/cases";
import { serverNow } from "@/server/clock";
import { ok, parseBody, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";

export const PUT = withApi<{ teamId: string; caseId: string }>(async (req, { params }) => {
  const user = await requireUser(req);
  await rateLimit(`write:${user.uid}`, RATE.default);
  const body = await parseBody(req, defenseBody);
  return ok(await saveDefense(user.uid, params.teamId, params.caseId, body.body, serverNow()));
});
