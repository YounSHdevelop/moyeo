// 초대 수락 (S3, SSR): 서버가 초대 코드로 팀 이름 · 과목 · 인원을 조회해 그려 보낸다 (6.4)
import { Clock } from "lucide-react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CenterCard } from "@/components/auth/CenterCard";
import { JoinForm } from "@/components/team/JoinForm";
import { JoinStateView } from "@/components/team/JoinStateView";
import { ButtonLink } from "@/components/ui/Button";
import { formatInviteCode } from "@/domain/invite";
import { lookupInvite } from "@/server/teams";

const BELOW = "들어가면 팀의 할 일 · 투표 · 회의록을 볼 수 있어요. 내 활동은 팀 기록에 남아요.";

export async function generateMetadata({ params }: PageProps<"/join/[code]">): Promise<Metadata> {
  const { code } = await params;
  await connection(); // 만료 판단에 지금 시각을 쓰므로 요청마다 새로
  const found = await lookupInvite(code);
  const title = found.state === "ok" || found.state === "full" ? `${found.teamName}에 초대받았어요` : "초대";
  return { title, robots: { index: false } };
}

export default async function JoinPage({ params }: PageProps<"/join/[code]">) {
  const { code } = await params;
  await connection();
  const found = await lookupInvite(code);
  if (found.state === "notFound") notFound();

  if (found.state === "expired") {
    return (
      <CenterCard below={`초대 코드 ${formatInviteCode(code.toUpperCase())}`}>
        <JoinStateView
          tone="warning"
          icon={<Clock size={22} strokeWidth={1.75} />}
          title="만료된 초대예요"
          description="팀장에게 새 초대 링크를 받아 주세요."
          actions={
            <ButtonLink href="/" variant="secondary">
              홈으로
            </ButtonLink>
          }
        />
      </CenterCard>
    );
  }

  return (
    <CenterCard below={BELOW}>
      <JoinForm
        code={code}
        teamId={found.teamId}
        teamName={found.teamName}
        course={found.course}
        memberCount={found.memberCount}
        capacity={found.capacity}
        full={found.state === "full"}
      />
    </CenterCard>
  );
}
