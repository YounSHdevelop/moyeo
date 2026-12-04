import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  // 개발 중 왼쪽 아래 "N" 표시가 사이드바의 내 계정 칸을 가려서 끈다 (오류 오버레이는 그대로 뜬다)
  devIndicators: false,
  partialPrefetching: true,
};

export default nextConfig;
