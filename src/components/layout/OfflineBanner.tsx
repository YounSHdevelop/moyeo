"use client";

import { Wifi, WifiOff } from "lucide-react";
import { useEffect, useState } from "react";
import { Banner } from "@/components/ui/Banner";
import { useOnline } from "@/hooks/useOnline";

/** 오프라인 띠 (4.5): 끊기면 회색 띠, 다시 연결되면 "다시 연결됐어요" 2초 */
export function OfflineBanner() {
  const online = useOnline();
  const [wasOffline, setWasOffline] = useState(false);
  const [showBack, setShowBack] = useState(false);

  if (!online && !wasOffline) setWasOffline(true);
  if (online && wasOffline) {
    setWasOffline(false);
    setShowBack(true);
  }

  useEffect(() => {
    if (!showBack) return;
    const t = window.setTimeout(() => setShowBack(false), 2000);
    return () => window.clearTimeout(t);
  }, [showBack]);

  return (
    <div aria-live="polite">
      {!online ? (
        <Banner tone="offline" icon={<WifiOff size={16} strokeWidth={1.75} />}>
          인터넷 연결이 끊겼어요. 다시 연결되면 자동으로 이어져요.
        </Banner>
      ) : showBack ? (
        <Banner tone="online" icon={<Wifi size={16} strokeWidth={1.75} />}>
          다시 연결됐어요.
        </Banner>
      ) : null}
    </div>
  );
}
