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
import { formatRatio, meetingAttendanceLine } from "@/domain/report";
import { useTeam } from "@/hooks/useTeam";
import { CaseHistoryTable, memberStatusText } from "./ReportParts";
import { useReportData } from "./useReportData";
import styles from "./Report.module.css";
import { nowMs } from "@/services/serverClock";

const ICON = { size: 18, strokeWidth: 1.75 } as const;
export const PRINT_DISCLAIMER = "이 문서는 모여의 기록을 그대로 출력한 것이며 평가 점수가 아닙니다.";
/** 인쇄 문서 표 아래 주석 (인쇄본은 합니다체) */
const PRINT_FOOTNOTE = "맡은 일은 본인이 수락한 일만 셉니다. 수락 대기 중인 배정은 따로 표시합니다.";

export function PrintView() {
  const { teamId, team, members } = useTeam();
  const memberUids = members.map((m) => m.uid);
  const data = useReportData();
  // 학번 · 이름: 컴포넌트 상태에만 (저장 · 전송 없음)
  const [studentId, setStudentId] = useState("");
  const [name, setName] = useState("");
  const [printedAt, setPrintedAt] = useState(data.now);

  useEffect(() => {
    document.title = `기여도 리포트 · ${team.name}`;
    const before = () => setPrintedAt(nowMs());
    window.addEventListener("beforeprint", before);
    return () => window.removeEventListener("beforeprint", before);
  }, [team.name]);

  const toolbar = (
    <div className={styles.printToolbar}>
      <ButtonLink href={`/teams/${teamId}/report`} variant="ghost" size="sm" icon={<ArrowLeft {...ICON} aria-hidden="true" />}>
        기여도 리포트로 돌아가기
      </ButtonLink>
      <p>인쇄 창에서 &ldquo;PDF로 저장&rdquo;을 고르면 A4 PDF로 저장돼요.</p>
      <div className={styles.toolbarActions}>
        <Button icon={<Printer {...ICON} aria-hidden="true" />} disabled={data.status !== "ready"} onClick={() => window.print()}>
          PDF로 저장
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
          기여도 리포트 · {team.name}
        </h1>
        <p className={styles.docMeta}>
          과목 {team.course || "미정"} · 기간 {formatDate(data.since)}부터 {formatDate(data.now)}까지 · 출력 {formatDateTime(printedAt)}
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
              <h2 id="p-members">1. 팀원별 기록 (들어온 순)</h2>
              <table className={[styles.table, styles.printTable, styles.nowrapCols].join(" ")}>
                <thead>
                  <tr>
                    <th scope="col">팀원</th>
                    <th scope="col">역할</th>
                    <th scope="col">완료 / 맡은 일 (개)</th>
                    <th scope="col">마감 지남 (개)</th>
                    <th scope="col">수락 대기 (개)</th>
                    <th scope="col">회의 참석 (회)</th>
                    <th scope="col">투표 참여 (회)</th>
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
                      <td>{r.roleLabel || "없음"}</td>
                      <td className={styles.num}>{formatRatio(r.completed, r.committed)}</td>
                      <td className={styles.num}>{r.overdue}</td>
                      <td className={styles.num}>{r.pending}</td>
                      <td className={styles.num}>{formatRatio(r.meetings.count, r.meetings.total)}</td>
                      <td className={styles.num}>{formatRatio(r.votes.count, r.votes.total)}</td>
                      <td>
                        {r.completedTasks.length === 0
                          ? "없음"
                          : r.completedTasks.map((t) => `${t.title} ${t.completedAt !== null ? formatMonthDay(t.completedAt) : ""}`).join(", ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className={styles.printNote}>
                {PRINT_FOOTNOTE} 투표 참여는 마감된 투표 {data.finishedVotes}회 중 참여한 횟수입니다.
              </p>
            </section>

            <section className={styles.printSection} aria-labelledby="p-meetings">
              <h2 id="p-meetings">2. 회의 (일시 · 장소 · 참석자)</h2>
              {data.meetings.length === 0 ? (
                <p className={styles.printNote}>기록된 회의가 없습니다.</p>
              ) : (
                <table className={[styles.table, styles.printTable].join(" ")}>
                  <thead>
                    <tr>
                      <th scope="col">회의</th>
                      <th scope="col">일시</th>
                      <th scope="col">장소</th>
                      <th scope="col">참석</th>
                      <th scope="col">불참</th>
                      <th scope="col">표시 안 함</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.meetings.map((m) => {
                      // 회의록 참석 요약과 같은 규칙: 표시하지 않았어도 참석한 2명이 불참을 확인한 사람은 불참
                      const line = meetingAttendanceLine(m, memberUids);
                      const names = (uids: string[]) => uids.map((u) => data.nameOf(u)).join(", ") || "없음";
                      return (
                        <tr key={m.id}>
                          <th scope="row">{m.title}</th>
                          <td className={styles.num}>
                            {formatShortDate(m.heldAt)} {formatTime(m.heldAt)}
                          </td>
                          <td>{m.place || "없음"}</td>
                          <td>
                            {line.present}/{line.total}명 · {names(line.presentUids)}
                          </td>
                          <td>{names(line.absentUids)}</td>
                          <td>{names(line.unmarkedUids)}</td>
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
                <p className={styles.printNote}>마감된 투표가 없습니다.</p>
              ) : (
                <table className={[styles.table, styles.printTable].join(" ")}>
                  <thead>
                    <tr>
                      <th scope="col">안건</th>
                      <th scope="col">마감</th>
                      <th scope="col">참여 (명)</th>
                      <th scope="col">결과</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.votes.map((v) => (
                      <tr key={v.id}>
                        <th scope="row">{v.type === "kick" ? "내보내기 투표 (이름 비공개)" : v.title}</th>
                        <td className={styles.num}>{formatShortDateTime(v.closesAt)}</td>
                        <td className={styles.num}>
                          {v.votedUids.length}/{v.eligibleUids.length}
                        </td>
                        <td>{voteResultText(v, runoffOf(v.runoffVoteId))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className={styles.printSection} aria-labelledby="p-cases">
              <h2 id="p-cases">4. 경고 처리 내역 (해명 · 내보내기 투표 포함)</h2>
              {data.cases.length === 0 ? (
                <p className={styles.printNote}>처리 내역이 없습니다.</p>
              ) : (
                <>
                  <CaseHistoryTable cases={data.cases} nameOf={data.nameOf} voteById={data.voteById} print />
                  {data.cases.map((c, i) => (
                    <p key={c.id} className={styles.printNote}>
                      {i + 1}번 경고 이유: {c.reason}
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
