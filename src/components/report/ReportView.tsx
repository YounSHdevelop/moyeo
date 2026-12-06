"use client";

// 기여도 리포트 (4.4 화면 7 · 3.2 F2). 점수 · 순위를 만들지 않고 기록을 그대로 센다. 정렬은 들어온 순.
import { ChevronDown, ChevronRight, CircleAlert, Printer, RotateCw } from "lucide-react";
import { Fragment, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card, CardHeader } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { PageBody, PageHeader } from "@/components/layout/PageHeader";
import { ProposeCaseButton } from "@/components/case/ProposeCase";
import { formatDate, formatMonthDay } from "@/domain/date";
import { formatRatio, type ContributionRow } from "@/domain/report";
import { useAuth } from "@/hooks/useAuth";
import { useTeam } from "@/hooks/useTeam";
import { CaseHistoryTable, memberStatusText } from "./ReportParts";
import { useReportData } from "./useReportData";
import styles from "./Report.module.css";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
export const REPORT_FOOTNOTE = "맡은 일은 본인이 수락한 일만 집계해요. 수락 대기는 따로 표시해요.";

export function ReportView() {
  const { teamId, team } = useTeam();
  const data = useReportData();

  const header = (
    <PageHeader
      eyebrow={team.name}
      title="기여도 리포트"
      description={`점수 없이 앱에 남은 기록을 그대로 모아요 · ${formatDate(data.since)}부터 오늘까지`}
      actions={
        <ButtonLink href={`/teams/${teamId}/report/print`} icon={<Printer {...ICON} aria-hidden="true" />}>
          교수님 제출용 PDF
        </ButtonLink>
      }
    />
  );

  if (data.status === "error") {
    return (
      <PageBody>
        {header}
        <Card>
          <EmptyState
            icon={<CircleAlert size={20} strokeWidth={1.75} />}
            title="리포트를 만들지 못했어요"
            action={
              <Button variant="secondary" size="sm" icon={<RotateCw {...ICON} aria-hidden="true" />} onClick={data.retry}>
                다시 시도
              </Button>
            }
          />
        </Card>
      </PageBody>
    );
  }

  return (
    <PageBody>
      {header}
      <div className={styles.layout}>
        <div className={styles.main}>
          <Card aria-labelledby="report-members">
            <CardHeader id="report-members" title="팀원별 기록" />
            {data.status === "loading" ? (
              <Skeleton variant="table" count={5} />
            ) : data.empty ? (
              <EmptyState compact title="아직 기록이 없어요" />
            ) : (
              <>
                <MemberTable rows={data.rows} />
                <p className={styles.footnote}>
                  {REPORT_FOOTNOTE} 투표 참여는 마감된 투표 {data.finishedVotes}회 중 참여한 횟수예요.
                </p>
              </>
            )}
          </Card>

          <Card aria-labelledby="report-cases">
            <CardHeader id="report-cases" title="경고 처리 내역" />
            <p className={styles.cardLead}>경고는 위 표에서 팀원 이름을 눌러 올릴 수 있어요.</p>
            {data.status === "loading" ? (
              <Skeleton variant="table" count={2} />
            ) : data.cases.length === 0 ? (
              <p className={styles.muted}>처리 내역이 없어요.</p>
            ) : (
              <CaseHistoryTable cases={data.cases} nameOf={data.nameOf} voteById={data.voteById} teamId={teamId} />
            )}
          </Card>
        </div>

        <aside className={styles.aside} aria-label="리포트 안내">
          <Card aria-labelledby="report-pdf">
            <CardHeader id="report-pdf" level="h2" title="PDF에 들어가는 것" />
            <ul className={styles.bullets}>
              <li>팀원별 맡은 일과 완료 날짜</li>
              <li>회의 일시 · 장소 · 참석자</li>
              <li>투표 안건과 결과</li>
              <li>경고 처리 내역 (해명 · 내보내기 투표 포함)</li>
            </ul>
            <p className={styles.note}>학번과 이름은 저장하지 않아요. 인쇄 화면에서 직접 적어 주세요.</p>
          </Card>
          <Card aria-labelledby="report-rules">
            <CardHeader id="report-rules" level="h2" title="이 리포트의 원칙" />
            <ul className={styles.bullets}>
              <li>점수 · 순위를 만들지 않아요</li>
              <li>기록은 누구도 고칠 수 없어요</li>
              <li>평가는 교수님 몫이에요</li>
            </ul>
          </Card>
        </aside>
      </div>
    </PageBody>
  );
}

/** 숫자 + 얇은 막대. 막대는 "완료 / 맡은 일" 한 열에만 둔다 (색만으로 표시하지 않음: 숫자가 먼저) */
/** 단위는 열 머리에 둔다 ("완료 / 맡은 일 (개)") — 칸에는 숫자만 */
function RatioCell({ count, total, bar = false }: { count: number; total: number; bar?: boolean }) {
  const pct = total === 0 ? 0 : Math.round((count / total) * 100);
  return (
    <td className={styles.num}>
      <span className={styles.ratio}>{formatRatio(count, total)}</span>
      {bar && total > 0 ? (
        <span className={styles.bar} aria-hidden="true">
          <span className={styles.barFill} style={{ width: `${pct}%` }} />
        </span>
      ) : null}
    </td>
  );
}

function MemberTable({ rows }: { rows: ContributionRow[] }) {
  const { user } = useAuth();
  const { team } = useTeam();
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (uid: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(uid)) n.delete(uid);
      else n.add(uid);
      return n;
    });
  return (
    <div className={styles.tableScroll}>
      <table className={styles.table}>
        <caption className="sr-only">팀원별 기록 (들어온 순). 이름을 누르면 완료한 일이 펼쳐져요.</caption>
        <thead>
          <tr>
            <th scope="col">팀원</th>
            <th scope="col">역할</th>
            <th scope="col" className={styles.numHead}>
              완료 / 맡은 일 (개)
            </th>
            <th scope="col" className={styles.numHead}>
              마감 지남 (개)
            </th>
            <th scope="col" className={styles.numHead}>
              수락 대기 (개)
            </th>
            <th scope="col" className={styles.numHead}>
              회의 참석 (회)
            </th>
            <th scope="col" className={styles.numHead}>
              투표 참여 (회)
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const expanded = open.has(r.uid);
            const panelId = `report-row-${r.uid}`;
            const gone = r.status !== "active";
            const isMe = r.uid === user?.uid;
            return (
              <Fragment key={r.uid}>
                <tr className={gone ? styles.goneRow : undefined}>
                  <th scope="row">
                    <button type="button" className={styles.rowToggle} aria-expanded={expanded} aria-controls={panelId} onClick={() => toggle(r.uid)}>
                      {expanded ? <ChevronDown size={16} strokeWidth={1.75} aria-hidden="true" /> : <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />}
                      <span>
                        {r.nickname}
                        {(() => {
                          // "지우 (나) (팀장)"처럼 괄호가 겹치지 않게 한 괄호에 모은다: 지우 (나 · 팀장)
                          const tags = [isMe ? "나" : null, r.uid === team.leaderUid && !gone ? "팀장" : null].filter(Boolean);
                          return tags.length ? <span className={styles.sub}> ({tags.join(" · ")})</span> : null;
                        })()}
                      </span>
                    </button>
                    {gone ? <span className={styles.goneTag}>{memberStatusText(r)}</span> : null}
                  </th>
                  <td>{r.roleLabel || <span className={styles.muted}>없음</span>}</td>
                  <RatioCell count={r.completed} total={r.committed} bar />
                  <td className={styles.num}>
                    {r.overdue > 0 ? <StatusBadge kind="overdue">{r.overdue}</StatusBadge> : <span className={styles.ratio}>0</span>}
                  </td>
                  <td className={styles.num}>
                    <span className={styles.ratio}>{r.pending}</span>
                  </td>
                  <RatioCell count={r.meetings.count} total={r.meetings.total} />
                  <RatioCell count={r.votes.count} total={r.votes.total} />
                </tr>
                {expanded ? (
                  <tr id={panelId} className={styles.detailRow}>
                    <td colSpan={7}>
                      <div className={styles.detail}>
                        <div>
                          <p className={styles.detailTitle}>{r.nickname}님이 완료한 일</p>
                          {r.completedTasks.length === 0 ? (
                            <p className={styles.muted}>완료한 일이 없어요.</p>
                          ) : (
                            <ul className={styles.doneList}>
                              {r.completedTasks.map((t) => (
                                <li key={t.id}>
                                  <span>{t.title}</span>
                                  <span className={styles.date}>{t.completedAt !== null ? formatMonthDay(t.completedAt) : ""}</span>
                                </li>
                              ))}
                            </ul>
                          )}
                        </div>
                        {!gone && !isMe ? <ProposeCaseButton targetUid={r.uid} targetName={r.nickname} /> : null}
                      </div>
                    </td>
                  </tr>
                ) : null}
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
