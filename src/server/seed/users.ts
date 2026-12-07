import "server-only";
// 테스트 계정 5명. 있으면 이메일 · 비밀번호 · 이름을 맞춘다 (멱등).
// passwordless면 이름만 바꾸고 이메일 · 비밀번호는 건드리지 않는다 (이미 있던 값은 그대로 남는다)
import { adminAuth } from "../admin";
import { SEED_PASSWORD, SEED_USERS } from "./context";

export async function seedUsers({ passwordless = false }: { passwordless?: boolean } = {}): Promise<number> {
  const auth = adminAuth();
  for (const u of SEED_USERS) {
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
