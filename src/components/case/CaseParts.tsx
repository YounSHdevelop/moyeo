// 사건 화면 조각 (4.4 화면 8): 단계 표시 · 사유 · 근거 표 · 소명. 팀 화면과 /me/cases(추방 뒤 기록)가 함께 쓴다.
// 표시만 한다 — 상태 판정은 domain/case · domain/caseView.
import { Check, Lock } from "lucide-react";
import Link from "next/link";
import { groupEvidence } from "@/domain/case";
import { absenceSummary, caseSteps, taskEvidenceNow } from "@/domain/caseView";
import { formatShortDateTime } from "@/domain/date";
import type { Case, Ms, Task, Uid } from "@/domain/types";
import styles from "./Case.module.css";

export type NameOf = (uid: Uid | null) => string;

/** 규칙 20: 사건 화면에 항상 표시 */
export const CASE_LIMIT_NOTICE = "이 절차는 모여의 팀 공간에서의 제외만 결정합니다. 수업의 조 편성은 담당 교수님께 문의하세요.";

/** 가로 6단계: ① 발의 → ② 재청 → ③ 소명 기간 → ④ 검토 → ⑤ 추방 투표 → ⑥ 결과 */
export function CaseStepper({ c, nameOf }: { c: Case; nameOf: NameOf }) {
  const steps = caseSteps(c, nameOf);
  const current = steps.find((s) => s.state === "current") ?? steps[5];
  return (
    // 좁은 화면에서는 가로로 넘겨 보므로 키보드로도 스크롤할 수 있게 포커스를 받는다
    <div className={styles.stepperWrap} tabIndex={0} role="region" aria-label="사건 진행 단계">
      <p className="sr-only">
        6단계 중 {current.n}단계 · {current.label}
      </p>
      <ol className={styles.stepper}>
        {steps.map((s) => (
          <li key={s.n} className={[styles.step, styles[`step_${s.state}`]].join(" ")} aria-current={s.state === "current" ? "step" : undefined}>
            <span className={styles.stepDot} aria-hidden="true">
              {s.state === "done" ? <Check size={14} strokeWidth={2.25} /> : s.n}
            </span>
            <span className={styles.stepText}>
              <span className={styles.stepLabel}>
                {s.label}
                {s.state === "current" ? <span className={styles.stepNow}> (진행 중)</span> : null}
                {s.state === "skipped" ? <span className="sr-only"> (거치지 않음)</span> : null}
                {s.state === "done" ? <span className="sr-only"> (완료)</span> : null}
              </span>
              {s.detail && s.state !== "skipped" ? <span className={styles.stepDetail}>{s.detail}</span> : null}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** 사유 (발의자 작성) */
export function ReasonBlock({ c, nameOf }: { c: Case; nameOf: NameOf }) {
  return (
    <section className={styles.section} aria-labelledby="case-reason">
      <h2 id="case-reason" className={styles.sectionTitle}>
        사유 <span className={styles.sectionMeta}>{nameOf(c.proposerUid)} 작성</span>
      </h2>
      <p className={styles.quote}>{c.reason}</p>
    </section>
  );
}

/**
 * 자동으로 붙은 근거 (규칙 2 · 5). "당시 기록"은 재청 시점에 고정된 값, "현재"는 지금 카드 상태.
 * tasks를 주지 않으면(추방 뒤 기록 화면) "현재" 칸 없이 당시 기록만.
 */
export function EvidenceTable({
  c,
  tasks,
  now,
  teamId,
}: {
  c: Case;
  tasks?: readonly Task[];
  /** tasks와 함께 줄 때만 쓰인다 ("현재" 칸 계산) */
  now?: Ms;
  teamId?: string;
}) {
  const groups = groupEvidence(c.evidence);
  const fixed = c.defenseStartedAt !== null;
  const showNow = tasks !== undefined;
  return (
    <section className={styles.section} aria-labelledby="case-evidence">
      <h2 id="case-evidence" className={styles.sectionTitle}>
        자동으로 붙은 근거
        <span className={styles.sectionMeta}>
          <Lock size={14} strokeWidth={1.75} aria-hidden="true" />
          {fixed && c.defenseStartedAt !== null
            ? `경고 시점 ${formatShortDateTime(c.defenseStartedAt)} 기준 · 수정 불가`
            : `발의 시점 ${formatShortDateTime(c.proposedAt)} 미리보기 · 재청 때 다시 계산해 고정돼요`}
        </span>
      </h2>
      {groups.length === 0 ? (
        <p className={styles.muted}>근거가 없어요.</p>
      ) : (
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">근거</th>
                <th scope="col">당시 기록</th>
                {showNow ? <th scope="col">현재</th> : null}
              </tr>
            </thead>
            <tbody>
              {groups.map((g) =>
                g.kind === "meeting_absence" ? (
                  <tr key={g.kind}>
                    <th scope="row">{g.title}</th>
                    <td>{absenceSummary(g.items)}</td>
                    {showNow ? <td className={styles.nowCell}>변동 없음</td> : null}
                  </tr>
                ) : (
                  g.items.map((e, i) => {
                    const state = showNow ? taskEvidenceNow(e, tasks.find((t) => t.id === e.refId), now ?? c.proposedAt) : null;
                    return (
                      <tr key={e.key}>
                        {i === 0 ? (
                          <th scope="row" rowSpan={g.items.length}>
                            {g.title}
                          </th>
                        ) : null}
                        <td>
                          {teamId ? (
                            <Link href={`/teams/${teamId}/tasks/${e.refId}`} className={styles.taskLink}>
                              &ldquo;{e.label}&rdquo;
                            </Link>
                          ) : (
                            <span>&ldquo;{e.label}&rdquo;</span>
                          )}{" "}
                          · {e.detail}
                        </td>
                        {state ? <td className={[styles.nowCell, state.resolved ? styles.nowResolved : styles.nowOpen].join(" ")}>{state.text}</td> : null}
                      </tr>
                    );
                  })
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** 참고 기록 (근거 아님, 회색 상자) */
export function ReferenceNotes({ notes }: { notes: readonly string[] }) {
  if (notes.length === 0) return null;
  return (
    <aside className={styles.notes} aria-labelledby="case-notes">
      <h2 id="case-notes" className={styles.notesTitle}>
        참고 기록 <span className={styles.notesSub}>근거 아님</span>
      </h2>
      <ul>
        {notes.map((n) => (
          <li key={n}>{n}</li>
        ))}
      </ul>
    </aside>
  );
}

/** 소명 (읽기 전용 표시) */
export function DefenseText({ c, nameOf }: { c: Case; nameOf: NameOf }) {
  if (c.defense) {
    return (
      <>
        <p className={styles.quote}>{c.defense.body}</p>
        <p className={styles.meta}>{formatShortDateTime(c.defense.updatedAt)} 저장</p>
      </>
    );
  }
  return (
    <p className={styles.muted}>
      {c.status === "proposed"
        ? "재청이 되면 소명 기간이 시작돼요."
        : c.status === "defense"
          ? `${nameOf(c.targetUid)}님이 아직 소명을 쓰지 않았어요.`
          : `${nameOf(c.targetUid)}님은 소명을 쓰지 않았어요.`}
    </p>
  );
}
