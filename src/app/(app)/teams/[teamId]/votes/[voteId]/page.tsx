// 투표 상세 패널 (CSR · 실시간). 목록(layout)은 그대로 두고 패널만 바뀐다
import type { Metadata } from "next";
import { VoteDetailRoute } from "@/components/votes/VotesPanels";

export const metadata: Metadata = { title: "투표" };

export default function Page() {
  return <VoteDetailRoute />;
}

export const instant = false;
