// #28 POST /api/dev/seed — 에뮬레이터에서만. 실제 환경에서는 404
import { isEmulator } from "@/server/admin";
import { apiError, ok, withApi } from "@/server/http";
import { runSeed } from "@/server/seed";

export const POST = withApi(async () => {
  if (!isEmulator()) throw apiError("NOT_FOUND");
  return ok(await runSeed());
});
