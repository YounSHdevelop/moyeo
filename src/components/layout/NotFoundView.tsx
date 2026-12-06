import { SearchX } from "lucide-react";
import { ButtonLink } from "@/components/ui/Button";
import { StatusScreen } from "./StatusScreen";

/** 없는 주소 · 권한 없음 (4.5): 팀이 있는지조차 알려 주지 않는다 */
export function NotFoundView({ fullHeight = false, hint }: { fullHeight?: boolean; hint?: string }) {
  return (
    <StatusScreen
      fullHeight={fullHeight}
      icon={<SearchX size={22} strokeWidth={1.75} />}
      title="찾을 수 없는 화면이에요"
      description={hint ? `지워졌거나 볼 권한이 없을 수 있어요. ${hint}` : "지워졌거나 볼 권한이 없을 수 있어요."}
      actions={<ButtonLink href="/teams">내 팀 목록</ButtonLink>}
    />
  );
}
