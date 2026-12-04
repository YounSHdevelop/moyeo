"use client";

// 내 계정(/me)의 "나에 대한 경고 기록" (3.4 규칙 16): 팀에서 제외 · 탈퇴한 뒤에도 자기 사건 기록을 찾아 볼 수 있게.
// 사건이 없으면 아무것도 그리지 않는다.
import Link from "next/link";
import { useEffect, useState } from "react";
import { Card, CardHeader } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { caseStatusLabel, isCaseActive } from "@/domain/case";
import { formatShortDate } from "@/domain/date";
import { listMyCases } from "@/services/caseApi";
import styles from "./Case.module.css";

type Item = Awaited<ReturnType<typeof listMyCases>>["cases"][number];

export function MyCasesCard() {
  const [items, setItems] = useState<Item[] | null>(null);
  useEffect(() => {
    let alive = true;
    listMyCases()
      .then((r) => alive && setItems(r.cases))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, []);
  if (!items || items.length === 0) return null;
  return (
    <Card aria-labelledby="my-cases">
      <CardHeader id="my-cases" title="나에 대한 경고 기록" />
      <ul className={styles.myCaseList}>
        {items.map((it) => (
          <li key={`${it.teamId}/${it.caseId}`}>
            <Link href={it.member ? `/teams/${it.teamId}/cases/${it.caseId}` : `/me/cases/${it.caseId}?teamId=${encodeURIComponent(it.teamId)}`}>
              {it.teamName} · {formatShortDate(it.proposedAt)} 발의
            </Link>
            <StatusBadge kind={isCaseActive(it.status) ? "case" : "closed"}>{caseStatusLabel(it.status)}</StatusBadge>
          </li>
        ))}
      </ul>
      <p className={styles.help}>팀에서 제외되거나 나간 뒤에도 내 사건 기록은 계속 보고 인쇄할 수 있어요.</p>
    </Card>
  );
}
