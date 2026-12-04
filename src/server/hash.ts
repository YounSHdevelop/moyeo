import "server-only";
// 이메일 해시 (보안 리뷰 H8): 추방된 사람이 계정을 지우고 같은 구글 계정으로 다시 가입하는 것을 막는다.
// 원문 이메일은 Firestore에 저장하지 않는다(9.3) — 서버 비밀값으로 만든 HMAC-SHA256만 팀 문서에 둔다.
import { createHmac } from "node:crypto";
import { isEmulator } from "./admin";

/** 에뮬레이터에서만 쓰는 기본 비밀값 (실제 환경은 MOYEO_HASH_SECRET 필수) */
const EMULATOR_SECRET = "moyeo-emulator-only-hash-secret";

function secret(): string | null {
  const s = process.env.MOYEO_HASH_SECRET?.trim();
  if (s) return s;
  return isEmulator() ? EMULATOR_SECRET : null;
}

/** 이메일(소문자 · 앞뒤 공백 제거)의 HMAC-SHA256 hex. 비밀값이 없거나 이메일이 없으면 null */
export function emailHash(email: string | null | undefined): string | null {
  if (!email) return null;
  const key = secret();
  if (!key) {
    console.error("[hash] MOYEO_HASH_SECRET가 없어 이메일 해시를 만들지 못했어요 — 추방된 사람의 재가입 차단(이메일 기준)이 동작하지 않아요.");
    return null;
  }
  return createHmac("sha256", key).update(email.trim().toLowerCase()).digest("hex");
}
