import { CenterCard } from "@/components/auth/CenterCard";
import { Skeleton } from "@/components/ui/Skeleton";

/** 팀 이름 자리에 회색 막대 2줄 (4.4 화면 1 로딩) */
export default function JoinLoading() {
  return (
    <CenterCard>
      <Skeleton count={2} />
      <Skeleton variant="card" height={120} />
    </CenterCard>
  );
}
