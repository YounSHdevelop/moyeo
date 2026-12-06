// 리포트 · 인쇄 화면이 함께 쓰는 조각: 경고 처리 내역 표, 나간 사람 표시
import Link from "next/link";
import { caseStatusLabel, currentDeadline, isCaseActive } from "@/domain/case";
import { formatMonthDay, formatShortDateTime } from "@/domain/date";
import type { ContributionRow } from "@/domain/report";
import type { Case, Vote } from "@/domain/types";
import styles from "./Report.module.css";

/** "나감 11/30 (월)" / "내보내짐 12/1 (화)" */
export function memberStatusText(r: Pick<ContributionRow, "status" | "leftAt">): string {
  const day = r.leftAt !== null ? ` ${formatMonthDay(r.leftAt)}` : "";
  return r.status === "removed" ? `내보내짐${day}` : r.status === "left" ? `나감${day}` : "";
}

/** 상태 칸: 라벨 한 줄 + 날짜 한 줄 ("해명 기간" / "11/28 (토) 23:59까지") */
export function caseStateParts(c: Case): { label: string; when: string | null } {
  const label = caseStatusLabel(c.status);
  if (isCaseActive(c.status)) {
    const due = currentDeadline(c);
    return { label, when: due !== null ? `${formatShortDateTime(due)}까지` : null };
  }
  return { label, when: c.closedAt !== null ? formatShortDateTime(c.closedAt) : null };
}

function voteText(c: Case, vote: Vote | null): string {
  if (!c.voteId) return "열리지 않음";
  if (!vote) return "기록 없음";
  const n = `${vote.votedUids.length}/${vote.eligibleUids.length}명 참여`;
  if (vote.status === "open") return `진행 중 · ${n}`;
  if (vote.status === "cancelled") return "취소됨";
  const r = vote.result?.outcome;
  return `${r === "passed" ? "통과" : r === "rejected" ? "통과 안 됨" : "무효"} · ${n}`;
}

export function CaseHistoryTable({
  cases,
  nameOf,
  voteById,
  teamId,
  print = false,
}: {
  cases: readonly Case[];
  nameOf: (uid: string | null) => string;
  voteById: (id: string | null) => Vote | null;
  teamId?: string;
  print?: boolean;
}) {
  return (
    <div className={styles.tableScroll}>
      <table className={[styles.table, styles.caseTable, print ? styles.printTable : ""].join(" ")}>
        <thead>
          <tr>
            <th scope="col">번호</th>
            <th scope="col">대상</th>
            <th scope="col">올린 사람</th>
            <th scope="col">동의한 사람</th>
            <th scope="col">상태</th>
            <th scope="col">해명</th>
            <th scope="col">내보내기 투표</th>
            {!print ? (
              <th scope="col">
                <span className="sr-only">경고 화면</span>
              </th>
            ) : null}
          </tr>
        </thead>
        <tbody>
          {cases.map((c, i) => (
            <tr key={c.id}>
              <td className={styles.num}>{i + 1}</td>
              <th scope="row">{c.targetNickname}</th>
              <td>
                {nameOf(c.proposerUid)} <span className={styles.dateLine}>{formatShortDateTime(c.proposedAt)}</span>
              </td>
              <td>
                {c.seconderUid && c.defenseStartedAt !== null ? (
                  <>
                    {nameOf(c.seconderUid)} <span className={styles.dateLine}>{formatShortDateTime(c.defenseStartedAt)}</span>
                  </>
                ) : (
                  "없음"
                )}
              </td>
              <td>
                {(() => {
                  const st = caseStateParts(c);
                  return (
                    <>
                      <span className={styles.strong}>{st.label}</span>
                      {st.when ? (
                        <>
                          {print ? " · " : " "}
                          <span className={styles.dateLine}>{st.when}</span>
                        </>
                      ) : null}
                    </>
                  );
                })()}
              </td>
              <td>
                {c.defense ? (
                  print ? (
                    c.defense.body
                  ) : (
                    <>
                      있음 <span className={styles.dateLine}>{formatShortDateTime(c.defense.updatedAt)}</span>
                    </>
                  )
                ) : (
                  "없음"
                )}
              </td>
              <td>{voteText(c, voteById(c.voteId))}</td>
              {!print && teamId ? (
                <td>
                  <Link href={`/teams/${teamId}/cases/${c.id}`}>경고 보기</Link>
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
