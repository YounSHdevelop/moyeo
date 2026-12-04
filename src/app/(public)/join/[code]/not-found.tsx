import { SearchX } from "lucide-react";
import { CenterCard } from "@/components/auth/CenterCard";
import { JoinStateView } from "@/components/team/JoinStateView";
import { ButtonLink } from "@/components/ui/Button";

export default function InviteNotFound() {
  return (
    <CenterCard>
      <JoinStateView
        icon={<SearchX size={22} strokeWidth={1.75} />}
        title="초대 코드를 찾을 수 없어요"
        description="주소를 다시 확인해 주세요."
        actions={
          <ButtonLink href="/" variant="secondary">
            홈으로
          </ButtonLink>
        }
      />
    </CenterCard>
  );
}
