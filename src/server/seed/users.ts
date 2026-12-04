import "server-only";
// 테스트 계정 5명 (Auth 에뮬레이터). 있으면 비밀번호 · 이름만 맞춘다 (멱등)
import { adminAuth } from "../admin";
import { SEED_PASSWORD, SEED_USERS } from "./context";

export async function seedUsers(): Promise<number> {
  const auth = adminAuth();
  for (const u of SEED_USERS) {
    try {
      await auth.updateUser(u.uid, { email: u.email, password: SEED_PASSWORD, displayName: u.name, emailVerified: true });
    } catch (e) {
      if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
      await auth.createUser({ uid: u.uid, email: u.email, password: SEED_PASSWORD, displayName: u.name, emailVerified: true });
    }
  }
  return SEED_USERS.length;
}
