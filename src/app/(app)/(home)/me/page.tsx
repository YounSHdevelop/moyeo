// 내 계정 (S15, CSR)
import type { Metadata } from "next";
import { AccountView } from "@/components/team/AccountView";

export const metadata: Metadata = { title: "내 계정" };

export default function MePage() {
  return <AccountView />;
}
