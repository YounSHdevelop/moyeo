// #1 GET /api/health — 공개
import { connection } from "next/server";
import { isEmulator } from "@/server/admin";
import { serverNow } from "@/server/clock";
import { ok, withApi } from "@/server/http";

export const GET = withApi(async () => {
  await connection(); // 요청마다 실행 (빌드 때 미리 만들지 않음)
  // now: 서버 시각 — 브라우저가 화면 시계를 맞춘다 (src/lib/serverClock.ts)
  return ok({ ok: true, emulator: isEmulator(), now: serverNow() });
});
