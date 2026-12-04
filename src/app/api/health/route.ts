// #1 GET /api/health — 공개
import { connection } from "next/server";
import { isEmulator } from "@/server/admin";
import { ok, withApi } from "@/server/http";

export const GET = withApi(async () => {
  await connection(); // 요청마다 실행 (빌드 때 미리 만들지 않음)
  return ok({ ok: true, emulator: isEmulator() });
});
