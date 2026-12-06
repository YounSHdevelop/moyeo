"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { TextField } from "@/components/ui/TextField";
import { formatInviteCode, normalizeInviteCode } from "@/domain/invite";
import styles from "./TeamList.module.css";

/** 초대 코드로 들어가기 — 코드를 확인하고 초대 화면(/join/코드)으로 보낸다. 붙여넣기를 막지 않는다 */
export function InviteCodeForm({ id = "invite-code" }: { id?: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit(e: FormEvent) {
    e.preventDefault();
    // 링크를 통째로 붙여넣어도 마지막 부분을 코드로 본다
    const raw = value.trim().split("/").filter(Boolean).pop() ?? "";
    const code = normalizeInviteCode(raw);
    if (!code) {
      setError("초대 코드는 8자리예요. 예: WEB3-7KQ2");
      return;
    }
    setError(null);
    router.push(`/join/${formatInviteCode(code)}`);
  }

  return (
    <form className={styles.codeForm} onSubmit={submit} noValidate>
      <TextField
        id={id}
        label="초대 코드"
        placeholder="WEB3-7KQ2"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        error={error}
        autoComplete="off"
        spellCheck={false}
        help="팀장에게 받은 링크나 코드를 붙여 넣어 주세요."
      />
      <Button type="submit" variant="secondary">
        들어가기
      </Button>
    </form>
  );
}
