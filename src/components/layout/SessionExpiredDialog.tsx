"use client";

// 로그인 만료 (4.5): 서버가 새 토큰으로도 401을 주면 "창 + 로그인 버튼"으로 알린다.
// 버튼을 누르면 로그인을 풀고(만료로 표시) AuthGate가 로그인 화면으로 보낸다 — 돌아올 주소(next)는 유지.
import { LogIn } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Dialog } from "@/components/ui/Dialog";
import { useAuth } from "@/hooks/useAuth";
import { SESSION_EXPIRED_EVENT } from "@/services/apiClient";

export function SessionExpiredDialog() {
  const { status, expireSession } = useAuth();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onExpired = () => setOpen(true);
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  return (
    <Dialog
      open={open && status === "in"}
      onClose={() => setOpen(false)}
      title="로그인이 만료됐어요"
      description="다시 로그인해 주세요. 로그인하면 보던 화면으로 돌아와요."
      footer={
        <Button
          icon={<LogIn size={16} strokeWidth={1.75} aria-hidden="true" />}
          onClick={() => {
            setOpen(false);
            void expireSession();
          }}
        >
          다시 로그인
        </Button>
      }
    />
  );
}
