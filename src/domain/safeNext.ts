// 로그인 뒤 돌아갈 주소 (3.2 A1, 9.2 열린 리다이렉트 차단)
// "/"로 시작하고 "//" · "/\"로 시작하지 않는 내부 경로만 허용한다.

export function safeNextPath(next: string | null | undefined, fallback = "/teams"): string {
  if (!next) return fallback;
  if (!next.startsWith("/")) return fallback;
  if (next.startsWith("//") || next.startsWith("/\\")) return fallback;
  for (let i = 0; i < next.length; i += 1) {
    if (next.charCodeAt(i) < 0x20) return fallback; // 줄바꿈 등 제어 문자
  }
  return next;
}
