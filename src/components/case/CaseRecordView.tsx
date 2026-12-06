"use client";

// 내 경고 기록 (/me/cases/[caseId]?teamId=, API #27): 경고 대상자가 팀에서 빠지거나 나간 뒤에도
// 자기 경고 기록을 보고 인쇄할 수 있다 (3.4 규칙 16). 팀 데이터는 읽을 수 없으므로 서버가 준 경고 문서만 보여 준다.
// 인쇄 문서이기도 해서 마지막 안내 문장만 합니다체로 쓴다.
import { ArrowLeft, Info, Printer } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { NotFoundView } from "@/components/layout/NotFoundView";
import { PageHeader } from "@/components/layout/PageHeader";
import { caseStatusLabel, isCaseActive } from "@/domain/case";
import { caseOutcomeText } from "@/domain/caseView";
import { formatDateTime } from "@/domain/date";
import { ApiError } from "@/services/apiClient";
import { getMyCase } from "@/services/caseApi";
import { CASE_LIMIT_NOTICE, CaseStepper, DefenseText, EvidenceTable, ReasonBlock, type NameOf } from "./CaseParts";
import styles from "./Case.module.css";

type Record = Awaited<ReturnType<typeof getMyCase>>;

export function CaseRecordView({ caseId }: { caseId: string }) {
  const teamId = useSearchParams().get("teamId") ?? "";
  const [data, setData] = useState<Record | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "notFound" | "error">("loading");

  const load = useCallback(async () => {
    if (!teamId) {
      setState("notFound");
      return;
    }
    setState("loading");
    try {
      setData(await getMyCase(caseId, teamId));
      setState("ready");
    } catch (e) {
      setState(e instanceof ApiError && (e.code === "NOT_FOUND" || e.code === "VALIDATION_FAILED") ? "notFound" : "error");
    }
  }, [caseId, teamId]);

  useEffect(() => {
    let alive = true;
    if (!teamId) return;
    getMyCase(caseId, teamId)
      .then((r) => {
        if (!alive) return;
        setData(r);
        setState("ready");
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setState(e instanceof ApiError && (e.code === "NOT_FOUND" || e.code === "VALIDATION_FAILED") ? "notFound" : "error");
      });
    return () => {
      alive = false;
    };
  }, [caseId, teamId]);

  useEffect(() => {
    if (data) document.title = `내 경고 기록 · ${data.teamName} · 모여`;
  }, [data]);

  if (!teamId || state === "notFound") return <NotFoundView />;
  if (state === "error") {
    return (
      <div className={styles.recordPage}>
        <Card>
          <EmptyState
            title="경고 기록을 불러오지 못했어요"
            action={
              <Button variant="secondary" size="sm" onClick={() => void load()}>
                다시 시도
              </Button>
            }
          />
        </Card>
      </div>
    );
  }
  if (state === "loading" || !data) {
    return (
      <div className={styles.recordPage}>
        <Skeleton count={2} width="50%" />
        <Skeleton variant="card" height={84} />
        <Skeleton variant="card" height={200} />
      </div>
    );
  }

  const c = data.case;
  const nameOf: NameOf = (u) => (u ? (data.names[u] ?? "알 수 없는 사용자") : "");
  const outcome = caseOutcomeText(c, nameOf, [], true);
  const active = isCaseActive(c.status);
  return (
    <div className={styles.recordPage} data-print-root="">
      <div className={styles.recordActions}>
        <ButtonLink href="/me" variant="ghost" size="sm" icon={<ArrowLeft size={18} strokeWidth={1.75} aria-hidden="true" />}>
          내 계정으로 돌아가기
        </ButtonLink>
        <Button variant="secondary" size="sm" icon={<Printer size={18} strokeWidth={1.75} aria-hidden="true" />} onClick={() => window.print()}>
          PDF로 저장
        </Button>
      </div>
      <PageHeader
        eyebrow={data.teamName}
        title="내 경고 기록"
        description={`${formatDateTime(c.proposedAt)} · ${nameOf(c.proposerUid)}님이 올림`}
        actions={<StatusBadge kind={active ? "case" : "closed"}>{caseStatusLabel(c.status)}</StatusBadge>}
      />
      <p className={styles.limitNotice}>
        <Info size={16} strokeWidth={1.75} aria-hidden="true" />
        {CASE_LIMIT_NOTICE}
      </p>
      <CaseStepper c={c} nameOf={nameOf} />
      {outcome ? <p className={[styles.outcome, c.status === "passed" ? styles.outcomePassed : ""].join(" ")}>{outcome}</p> : null}
      <section className={styles.section} aria-labelledby="record-people">
        <h2 id="record-people" className={styles.sectionTitle}>
          진행한 사람
        </h2>
        <p>
          올린 사람 {nameOf(c.proposerUid)} · 동의한 사람 {c.seconderUid ? nameOf(c.seconderUid) : "없음"}
          {c.voteId
            ? ` · 내보내기 투표 ${data.voteOutcome === "passed" ? "통과" : data.voteOutcome === "rejected" ? "통과 안 됨" : data.voteOutcome ? "무효" : "진행 중"}`
            : ""}
        </p>
      </section>
      <ReasonBlock c={c} nameOf={nameOf} />
      <EvidenceTable c={c} />
      <section className={styles.section} aria-labelledby="case-defense">
        <h2 id="case-defense" className={styles.sectionTitle}>
          내 해명
        </h2>
        <DefenseText c={c} nameOf={nameOf} isTarget />
      </section>
      <p className={styles.help}>이 문서는 모여의 기록을 그대로 출력한 것이며 평가 점수가 아닙니다.</p>
    </div>
  );
}
