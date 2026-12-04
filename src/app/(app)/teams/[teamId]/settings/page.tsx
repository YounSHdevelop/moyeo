// 팀 설정 (S14, CSR)
import type { Metadata } from "next";
import { TeamSettings } from "@/components/team/TeamSettings";

export const metadata: Metadata = { title: "팀 설정" };

export default function SettingsPage() {
  return <TeamSettings />;
}
