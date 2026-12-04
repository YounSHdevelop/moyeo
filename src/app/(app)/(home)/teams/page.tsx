// 내 팀 목록 · 온보딩 (S4, CSR)
import type { Metadata } from "next";
import { TeamList } from "@/components/team/TeamList";

export const metadata: Metadata = { title: "내 팀" };

export default function TeamsPage() {
  return <TeamList />;
}
