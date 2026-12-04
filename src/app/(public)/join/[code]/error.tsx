"use client";

import { CircleAlert, RotateCw } from "lucide-react";
import { useEffect } from "react";
import { CenterCard } from "@/components/auth/CenterCard";
import { JoinStateView } from "@/components/team/JoinStateView";
import { Button } from "@/components/ui/Button";

export default function JoinError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <CenterCard>
      <JoinStateView
        tone="warning"
        icon={<CircleAlert size={22} strokeWidth={1.75} />}
        title="초대 정보를 불러오지 못했어요"
        actions={
          <Button onClick={() => retry()} icon={<RotateCw size={18} strokeWidth={1.75} aria-hidden="true" />}>
            다시 시도
          </Button>
        }
      />
    </CenterCard>
  );
}
