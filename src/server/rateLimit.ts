import "server-only";
// 요청 수 제한 (9.2): rateLimits/{키} 문서에 고정 시간 창 카운터(트랜잭션).
import { createHash } from "node:crypto";
import { Timestamp } from "firebase-admin/firestore";
import { ApiError } from "@/domain/errors";
import { adminDb, isEmulator } from "./admin";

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
  sync: { limit: 30, windowMs: MIN }, // 시간 경과 처리(팀 · 사건 sync), 사용자당 — 쓰기 한도와 따로 (보안 리뷰 L1)
  default: { limit: 60, windowMs: MIN }, // 그 밖의 쓰기, 사용자당
} as const satisfies Record<string, RateRule>;

/**
 * key(예: "join:uid123")의 요청 수를 하나 늘리고, 넘치면 429 RATE_LIMITED(Retry-After)를 던진다.
 * MOYEO_DISABLE_RATE_LIMIT=1이면 건너뛴다 — 에뮬레이터에서만 (실제 환경에서는 무시, 보안 리뷰 L3).
 */
export async function rateLimit(key: string, rule: RateRule): Promise<void> {
  if (process.env.MOYEO_DISABLE_RATE_LIMIT === "1" && isEmulator()) return;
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

/**
 * 요청한 쪽 IP (보안 리뷰 L5). 사용자가 마음대로 넣을 수 있는 x-forwarded-for의 첫 값은 믿지 않는다.
 * ① 호스팅이 덮어쓰는 헤더(x-vercel-forwarded-for · x-real-ip) ② 없으면 x-forwarded-for의 마지막 값
 *    (가장 가까운 프록시가 붙인 값 — 앞쪽 값은 요청자가 꾸밀 수 있다)
 */
export function clientIp(req: Request): string {
  const trusted = req.headers.get("x-vercel-forwarded-for") ?? req.headers.get("x-real-ip");
  if (trusted) return trusted.split(",")[0].trim();
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) {
    const parts = fwd.split(",").map((p) => p.trim()).filter(Boolean);
    if (parts.length) return parts[parts.length - 1];
  }
  return "unknown";
}
