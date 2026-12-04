// 임시 자리 — 담당 에이전트가 이 파일을 실제 화면으로 바꾼다
import type { Metadata } from "next";
import { ComingSoon } from "@/components/layout/ComingSoon";

export const metadata: Metadata = { title: "기여도 리포트" };

export default function Page() {
  return <ComingSoon title="기여도 리포트" />;
}
