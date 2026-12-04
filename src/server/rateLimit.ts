import "server-only";
// 요청 수 제한 (9.2): rateLimits/{키} 문서에 고정 시간 창 카운터(트랜잭션).
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { ApiError } from "@/domain/errors";
import { adminDb } from "./admin";

export interface RateRule {
  limit: number;
  windowMs: number;
}

const MIN = 60 * 1000;
const HOUR = 60 * MIN;

/** 9.2절의 기준 */
export const RATE = {
  invitePreview: { limit: 30, windowMs: MIN }, // IP당
  join: { limit: 10, windowMs: MIN }, // 사용자당
  createTeam: { limit: 5, windowMs: HOUR }, // 사용자당
  vote: { limit: 30, windowMs: MIN }, // 사용자당
  proposeCase: { limit: 3, windowMs: 24 * HOUR }, // 사용자당
  default: { limit: 60, windowMs: MIN }, // 그 밖의 쓰기, 사용자당
} as const satisfies Record<string, RateRule>;

/**
 * key(예: "join:uid123")의 요청 수를 하나 늘리고, 넘치면 429 RATE_LIMITED(Retry-After)를 던진다.
 * MOYEO_DISABLE_RATE_LIMIT=1이면 건너뛴다 (부하 테스트용).
 */
export async function rateLimit(key: string, rule: RateRule): Promise<void> {
  if (process.env.MOYEO_DISABLE_RATE_LIMIT === "1") return;
  const id = createHash("sha256").update(key).digest("hex").slice(0, 40);
  const ref = adminDb().collection("rateLimits").doc(id);
  const now = Date.now();
  const retryAfterSec = await adminDb().runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = snap.data() as { windowStart?: Timestamp; count?: number } | undefined;
    const windowStart = data?.windowStart?.toMillis() ?? 0;
    if (!data || now - windowStart >= rule.windowMs) {
      tx.set(ref, { windowStart: Timestamp.fromMillis(now), count: 1, expiresAt: Timestamp.fromMillis(now + rule.windowMs) });
      return 0;
    }
    const count = data.count ?? 0;
    if (count >= rule.limit) return Math.max(1, Math.ceil((windowStart + rule.windowMs - now) / 1000));
    tx.update(ref, { count: count + 1 });
    return 0;
  });
  if (retryAfterSec > 0) throw new ApiError("RATE_LIMITED", { retryAfterSec });
}

/** 요청한 쪽 IP (프록시 뒤면 x-forwarded-for의 첫 값) */
export function clientIp(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") ?? "unknown";
}
