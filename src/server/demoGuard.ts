import "server-only";
// 시연용 계정 보호 (domain/demoAccount.ts). 되돌리기 어려운 동작의 API에서 requireUser 바로 뒤에 부른다.
import { DEMO_ACCOUNT_MESSAGE, isDemoActionBlocked } from "@/domain/demoAccount";
import { isEmulator } from "./admin";
import { apiError } from "./http";

/** 실제 환경의 시연용 계정(u-*)이면 403 FORBIDDEN "시연용 계정으로는 할 수 없어요." */
export function assertNotDemoAccount(uid: string): void {
  if (isDemoActionBlocked(uid, isEmulator())) throw apiError("FORBIDDEN", DEMO_ACCOUNT_MESSAGE);
}
