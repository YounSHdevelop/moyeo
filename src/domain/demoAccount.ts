// 시연용 계정 보호 — 배포 사이트의 로그인 화면에 시연용 계정 버튼(u-minji 등)이 있어 누구나 들어올 수 있다.
// 실제 환경에서 이 계정들로는 되돌리기 어려운 동작(계정 삭제 · 팀 삭제 · 탈퇴 · 팀장 넘기기 · 내보내기 투표 열기 ·
// 초대 코드 재발급)을 막는다. 에뮬레이터에서는 막지 않는다(E2E · 시연 그대로).
// React · Firebase를 import하지 않는다.

/** 시연용 계정 uid 접두사 (seed-prod.mjs가 만드는 Auth uid: u-minji, u-seojun, u-haeun, u-doyun, u-me) */
export const DEMO_UID_PREFIX = "u-";

export const DEMO_ACCOUNT_MESSAGE = "시연용 계정으로는 할 수 없어요.";

export function isDemoUid(uid: string): boolean {
  return uid.startsWith(DEMO_UID_PREFIX);
}

/** 이 사용자의 되돌리기 어려운 동작을 막아야 하는가 — 실제 환경(에뮬레이터 아님)의 시연용 계정일 때만 참 */
export function isDemoActionBlocked(uid: string, emulator: boolean): boolean {
  return !emulator && isDemoUid(uid);
}
