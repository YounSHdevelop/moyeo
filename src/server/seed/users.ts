import "server-only";
// 테스트 계정 5명 (Auth 에뮬레이터). 있으면 비밀번호 · 이름만 맞춘다 (멱등). 실제 DB 시연은 이름만(passwordless)
import { adminAuth } from "../admin";
import { SEED_PASSWORD, SEED_USERS } from "./context";

export async function seedUsers({ passwordless = false }: { passwordless?: boolean } = {}): Promise<number> {
  const auth = adminAuth();
  for (const u of SEED_USERS) {
    // 실제 환경(구글 로그인만)에서는 비밀번호 · 이메일 없이 표시 이름만 — 이 계정으로는 로그인할 수 없다
    const props = passwordless
      ? { displayName: u.name }
      : { email: u.email, password: SEED_PASSWORD, displayName: u.name, emailVerified: true };
    try {
      await auth.updateUser(u.uid, props);
    } catch (e) {
      if ((e as { code?: string }).code !== "auth/user-not-found") throw e;
      await auth.createUser({ uid: u.uid, ...props });
    }
  }
  return SEED_USERS.length;
}
