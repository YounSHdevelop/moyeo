import type { NextConfig } from "next";

// 보안 헤더 (보안 리뷰 M4). CSP는 nonce 없이 next.config의 headers()로 둔다 —
// node_modules/next/dist/docs/app/guides/content-security-policy.md "Without Nonces".
// 정적 생성(SSG) 페이지(/api-docs 등)를 유지하려고 nonce(매 요청 동적 렌더) 대신 'unsafe-inline'을 쓰고,
// 대신 외부 출처를 쓰는 곳만 열어 둔다:
//  - Pretendard 글꼴 CSS · 파일: cdn.jsdelivr.net
//  - Firebase Auth(Google 로그인 팝업 · 리디렉트): apis.google.com, *.firebaseapp.com, accounts.google.com
//  - Firestore · Auth API: *.googleapis.com
//  - 프로필 사진(Google): img-src https:
//  - /api-docs Swagger UI는 자체 호스팅(swagger-ui-dist)이라 'self'로 충분, 그림은 data:
const isDev = process.env.NODE_ENV === "development";
const useEmulators = process.env.NEXT_PUBLIC_USE_EMULATORS === "true";

function emulatorOrigins(): string[] {
  if (!useEmulators) return [];
  const hosts = [process.env.NEXT_PUBLIC_AUTH_EMULATOR_HOST, process.env.NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST]
    .filter((h): h is string => Boolean(h))
    .map((h) => h.replace(/^https?:\/\//, ""));
  const origins = hosts.flatMap((h) => [`http://${h}`, `ws://${h}`]);
  return origins.length ? origins : ["http://127.0.0.1:*", "http://localhost:*", "ws://127.0.0.1:*", "ws://localhost:*"];
}

const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://apis.google.com https://www.gstatic.com${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net",
  "font-src 'self' data: https://cdn.jsdelivr.net",
  "img-src 'self' data: blob: https:",
  ["connect-src 'self'", "https://*.googleapis.com", "https://apis.google.com", "https://*.firebaseapp.com", ...emulatorOrigins(), ...(isDev ? ["ws:"] : [])].join(" "),
  "frame-src 'self' https://*.firebaseapp.com https://accounts.google.com https://apis.google.com",
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(isDev || useEmulators ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const securityHeaders = [
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
  // Google 로그인 팝업이 창을 닫고 결과를 돌려줄 수 있게
  { key: "Cross-Origin-Opener-Policy", value: "same-origin-allow-popups" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
];

const nextConfig: NextConfig = {
  cacheComponents: true,
  // 개발 중 왼쪽 아래 "N" 표시가 사이드바의 내 계정 칸을 가려서 끈다 (오류 오버레이는 그대로 뜬다)
  devIndicators: false,
  partialPrefetching: true,
  poweredByHeader: false,
  async headers() {
    return [{ source: "/(.*)", headers: securityHeaders }];
  },
};

export default nextConfig;
