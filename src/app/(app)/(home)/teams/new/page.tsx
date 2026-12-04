// 팀 만들기 (S5, CSR)
import type { Metadata } from "next";
import { CreateTeamForm } from "@/components/team/CreateTeamForm";

export const metadata: Metadata = { title: "팀 만들기" };

export default function NewTeamPage() {
  return <CreateTeamForm />;
}
