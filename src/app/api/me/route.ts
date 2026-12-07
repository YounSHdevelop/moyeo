// #13 DELETE /api/me — 로그인. 최근 로그인이 아니면 401 RECENT_LOGIN_REQUIRED
import { requireUser } from "@/server/auth";
import { assertNotDemoAccount } from "@/server/demoGuard";
import { ok, withApi } from "@/server/http";
import { rateLimit, RATE } from "@/server/rateLimit";
import { deleteAccount } from "@/server/teams";

export const DELETE = withApi(async (req) => {
  const user = await requireUser(req);
  assertNotDemoAccount(user.uid);
  await rateLimit(`write:${user.uid}`, RATE.default);
  return ok(await deleteAccount(user.uid, user.authTimeMs));
});
