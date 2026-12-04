"use client";

// 인쇄용 리포트 (3.2 F3): A4 세로, 사이드바 · 버튼 없이 흑백에서도 구분되게.
// 학번 · 이름은 이 화면의 입력칸에만 있고 저장하지 않는다(새로고침하면 사라짐).
import { ArrowLeft, CircleAlert, Printer, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Button, ButtonLink } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Skeleton } from "@/components/ui/Skeleton";
import { voteResultText } from "@/domain/caseView";
import { formatDate, formatDateTime, formatMonthDay, formatShortDate, formatShortDateTime, formatTime } from "@/domain/date";
import { formatRatio } from "@/domain/report";
import { useTeam } from "@/hooks/useTeam";
import { CaseHistoryTable, memberStatusText } from "./ReportParts";
import { REPORT_FOOTNOTE } from "./ReportView";
import { useReportData } from "./useReportData";
import styles from "./Report.module.css";
import { nowMs } from "@/services/serverClock";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
export const PRINT_DISCLAIMER = "이 문서는 모여의 기록을 그대로 출력한 것이며 평가 점수가 아닙니다";

export function PrintView() {
  const { teamId, team } = useTeam();
  const data = useReportData();
  // 학번 · 이름: 컴포넌트 상태에만 (저장 · 전송 없음)
  const [studentId, setStudentId] = useState("");
  const [name, setName] = useState("");
  const [printedAt, setPrintedAt] = useState(data.now);

  useEffect(() => {
    document.title = `팀 활동 기록 · ${team.name}`;
    const before = () => setPrintedAt(nowMs());
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [team.name]);

  const toolbar = (
    <div className={styles.printToolbar}>
      <ButtonLink href={`/teams/${teamId}/report`} variant="ghost" size="sm" icon={<ArrowLeft {...ICON} aria-hidden="true" />}>
        리포트로 돌아가기
      </ButtonLink>
      <p>인쇄 창에서 &ldquo;PDF로 저장&rdquo;을 고르면 A4 PDF로 저장돼요.</p>
      <div className={styles.toolbarActions}>
        <Button icon={<Printer {...ICON} aria-hidden="true" />} disabled={data.status !== "ready"} onClick={() => window.print()}>
          인쇄 · PDF로 저장
        </Button>
      </div>
    </div>
  );

  if (data.status === "error") {
    return (
      <div className={styles.printPage}>
        {toolbar}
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
      </div>
    );
  }

  const runoffOf = (id: string | null) => data.voteById(id);

  return (
    <div className={styles.printPage} data-print-root="">
      {toolbar}
      <article className={styles.printSheet} aria-labelledby="print-title">
        <h1 id="print-title" className={styles.docTitle}>
          팀 활동 기록 · {team.name}
        </h1>
        <p className={styles.docMeta}>
          과목 {team.course || "미정"} · 기간 {formatDate(data.since)} ~ {formatDate(data.now)} · 출력 {formatDateTime(printedAt)}
          {team.dueAt !== null ? ` · 발표일 ${formatDate(team.dueAt)}` : ""}
        </p>
        <div className={styles.idFields}>
          <label className={styles.idField}>
            학번
            <input value={studentId} onChange={(e) => setStudentId(e.target.value)} autoComplete="off" placeholder="직접 입력" maxLength={20} />
          </label>
          <label className={styles.idField}>
            이름
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" placeholder="직접 입력" maxLength={20} />
          </label>
        </div>

        {data.status === "loading" ? (
          <Skeleton variant="table" count={5} />
        ) : (
          <>
            <section className={styles.printSection} aria-labelledby="p-members">
              <h2 id="p-members">1. 팀원별 기록 (합류 순)</h2>
              <table className={[styles.table, styles.printTable, styles.nowrapCols].join(" ")}>
                <thead>
                  <tr>
                    <th scope="col">팀원</th>
                    <th scope="col">역할</th>
                    <th scope="col">완료 / 맡은 일</th>
                    <th scope="col">기한 지남</th>
                    <th scope="col">수락 대기</th>
                    <th scope="col">회의 참석</th>
                    <th scope="col">투표 참여</th>
                    <th scope="col">완료한 일 (완료 날짜)</th>
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => (
                    <tr key={r.uid}>
                      <th scope="row">
                        {r.nickname}
                        {r.uid === team.leaderUid && r.status === "active" ? " (팀장)" : ""}
                        {r.status !== "active" ? ` · ${memberStatusText(r)}` : ""}
                      </th>
                      <td>{r.roleLabel || "—"}</td>
                      <td className={styles.num}>{formatRatio(r.completed, r.committed)}</td>
                      <td className={styles.num}>{r.overdue}</td>
                      <td className={styles.num}>{r.pending}</td>
                      <td className={styles.num}>{formatRatio(r.meetings.count, r.meetings.total)}</td>
                      <td className={styles.num}>{formatRatio(r.votes.count, r.votes.total)}</td>
                      <td>
                        {r.completedTasks.length === 0
                          ? "—"
                          : r.completedTasks.map((t) => `${t.title} ${t.completedAt !== null ? formatMonthDay(t.completedAt) : ""}`).join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className={styles.printNote}>
                {REPORT_FOOTNOTE} 투표 참여는 마감된 투표 {data.finishedVotes}건 기준입니다.
              </p>
            </section>

            <section className={styles.printSection} aria-labelledby="p-meetings">
              <h2 id="p-meetings">2. 회의 (일시 · 장소 · 참석자)</h2>
              {data.meetings.length === 0 ? (
                <p className={styles.printNote}>기록된 회의가 없어요.</p>
              ) : (
                <table className={[styles.table, styles.printTable].join(" ")}>
                  <thead>
                    <tr>
                      <th scope="col">회의</th>
                      <th scope="col">일시</th>
                      <th scope="col">장소</th>
                      <th scope="col">참석</th>
                      <th scope="col">불참</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.meetings.map((m) => {
                      const present = Object.entries(m.attendance).filter(([, v]) => v === "present").map(([u]) => data.nameOf(u));
                      const absent = Object.entries(m.attendance).filter(([, v]) => v === "absent").map(([u]) => data.nameOf(u));
                      return (
                        <tr key={m.id}>
                          <th scope="row">{m.title}</th>
                          <td className={styles.num}>
                            {formatShortDate(m.heldAt)} {formatTime(m.heldAt)}
                          </td>
                          <td>{m.place || "—"}</td>
                          <td>{present.join(", ") || "—"}</td>
                          <td>{absent.join(", ") || "—"}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </section>

            <section className={styles.printSection} aria-labelledby="p-votes">
              <h2 id="p-votes">3. 투표 (안건 · 결과)</h2>
              {data.votes.length === 0 ? (
                <p className={styles.printNote}>마감된 투표가 없어요.</p>
              ) : (
                <table className={[styles.table, styles.printTable].join(" ")}>
                  <thead>
                    <tr>
                      <th scope="col">안건</th>
                      <th scope="col">마감</th>
                      <th scope="col">참여</th>
                      <th scope="col">결과</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.votes.map((v) => (
                      <tr key={v.id}>
                        <th scope="row">{v.type === "kick" ? "추방 투표 (익명)" : v.title}</th>
                        <td className={styles.num}>{formatShortDateTime(v.closesAt)}</td>
                        <td className={styles.num}>
                          {v.votedUids.length} / {v.eligibleUids.length}
                        </td>
                        <td>{voteResultText(v, runoffOf(v.runoffVoteId))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className={styles.printSection} aria-labelledby="p-cases">
              <h2 id="p-cases">4. 경고 · 소명 · 투표 처리 내역</h2>
              {data.cases.length === 0 ? (
                <p className={styles.printNote}>처리 내역이 없어요.</p>
              ) : (
                <>
                  <CaseHistoryTable cases={data.cases} nameOf={data.nameOf} voteById={data.voteById} print />
                  {data.cases.map((c, i) => (
                    <p key={c.id} className={styles.printNote}>
                      {i + 1}번 사유: {c.reason}
                    </p>
                  ))}
                </>
              )}
            </section>
          </>
        )}

        <p className={styles.disclaimer}>{PRINT_DISCLAIMER}</p>
      </article>
    </div>
  );
}
