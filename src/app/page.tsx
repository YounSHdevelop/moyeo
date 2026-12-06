// 랜딩 (S1, SSG): 정적 소개. 기능 카드 대신 실제 화면 조각(시간 겹침 격자 · 역할분담 · 리포트 한 줄)을 순서대로 보여 준다
import { CalendarClock, FileChartColumn, Kanban, LayoutDashboard, NotebookPen, Vote, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/layout/Logo";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: { absolute: "모여: 대학 팀플을 기록으로 남기는 곳" },
};

const PREVIEW_MENU = [
  { label: "대시보드", Icon: LayoutDashboard, active: true },
  { label: "역할분담", Icon: Kanban },
  { label: "일정과 장소", Icon: CalendarClock },
  { label: "투표", Icon: Vote },
  { label: "회의록", Icon: NotebookPen },
  { label: "기여도 리포트", Icon: FileChartColumn },
  { label: "팀 설정", Icon: Settings },
];

// 시간 겹침 격자 예시 (5명 중 가능한 사람 수). 목 15~17시가 모두 되는 시간
const DAYS = ["월", "화", "수", "목", "금"];
const HOURS = ["13:00", "14:00", "15:00", "16:00", "17:00"];
const HEAT = [
  [1, 2, 0, 3, 1],
  [2, 3, 1, 4, 2],
  [1, 4, 2, 5, 3],
  [0, 3, 2, 5, 2],
  [0, 1, 1, 3, 4],
];
/** 사람 수 → 격자 색 단계 (실제 일정 화면과 같은 5단계) */
const LEVEL = [0, 1, 1, 2, 3, 4];
const BEST = (row: number, col: number) => col === 3 && (row === 2 || row === 3);

// 리포트 한 줄 예시 (팀원 · 맡은 일 완료 · 회의 참석 · 투표 참여)
const REPORT = [
  ["민지", "3/3", "4/4", "5/5"],
  ["하은", "2/2", "4/4", "5/5"],
  ["도윤", "0/1", "1/4", "1/5"],
];

export default function LandingPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Logo />
        <ButtonLink href="/login" variant="ghost">
          로그인
        </ButtonLink>
      </header>

      <main id="main" className={styles.main}>
        <section className={styles.hero} aria-labelledby="hero-title">
          <div>
            <h1 id="hero-title" className={styles.title}>
              팀플, 말로 하지 말고
              <br />
              기록으로 남겨요
            </h1>
            <p className={styles.lead}>
              회의에서 정한 일은 바로 할 일이 돼요. 누가 무엇을 했는지는 기록으로 남아 리포트가 돼요.
            </p>
            <div className={styles.ctaRow}>
              <ButtonLink href="/login">구글로 시작하기</ButtonLink>
              <ButtonLink href="/privacy" variant="secondary">
                어떤 정보가 저장되나요?
              </ButtonLink>
            </div>
            <p className={styles.ctaNote}>팀원은 초대 링크 하나로 들어와요</p>
          </div>

          <figure className={styles.preview} aria-label="대시보드 화면 예시: 웹프 3조, 발표까지 D-14, 진행률 46%">
            <div className={styles.previewSide} aria-hidden="true">
              <span className={styles.previewTeam}>웹프 3조</span>
              {PREVIEW_MENU.map(({ label, Icon, active }) => (
                <span key={label} className={[styles.previewMenu, active ? styles.previewMenuActive : ""].join(" ")}>
                  <Icon size={14} strokeWidth={1.75} />
                  {label}
                </span>
              ))}
            </div>
            <div className={styles.previewBody} aria-hidden="true">
              <div className={styles.previewHead}>
                <span className={styles.previewHeadSmall}>웹프 3조</span>
                <span className={styles.previewHeadTitle}>대시보드</span>
              </div>
              <div className={[styles.previewCard, styles.previewWide].join(" ")}>
                <span>최종 발표 · 12월 10일 (목)</span>
                <span className={styles.previewDday}>D-14</span>
                <span>전체 진행률 46% · 13개 중 6개 완료</span>
                <span className={styles.previewBar}>
                  <span />
                </span>
              </div>
              <div className={styles.previewCard}>
                <span className={styles.previewLabel}>고정 공지</span>
                <span>중간 점검 자료는 금요일까지 각자 파트 링크 올려 주세요!</span>
              </div>
              <div className={styles.previewCard}>
                <span className={styles.previewLabel}>내 할 일</span>
                <span className={styles.previewRow}>
                  <span className={styles.previewRowText}>로그인 화면 구현</span>
                  <span className={styles.previewWarn}>D-1</span>
                </span>
                <span className={styles.previewRow}>
                  <span className={styles.previewRowText}>요구사항 정리</span>
                  <span className={styles.previewDone}>완료</span>
                </span>
              </div>
              <div className={styles.previewCard}>
                <span className={styles.previewLabel}>진행 중인 투표</span>
                <span>이번 주 회의 어디서 할까?</span>
                <span>4/5명 참여 · 오늘 18:00 마감</span>
              </div>
              <div className={styles.previewCard}>
                <span className={styles.previewLabel}>팀원 현황</span>
                <span>민지 · 완료 2개</span>
                <span>서준 · 진행 1개 · 완료 2개</span>
              </div>
              <div className={[styles.previewCard, styles.previewFull].join(" ")}>
                <span className={styles.previewLabel}>최근 활동</span>
                <span>오늘 14:02 · 서준님이 &ldquo;Firestore 구조 설계&rdquo;에 링크 2개를 올렸어요</span>
              </div>
            </div>
          </figure>
        </section>

        <section className={styles.flow} aria-labelledby="flow-title">
          <div className={styles.flowInner}>
            <h2 id="flow-title" className={styles.flowTitle}>
              팀플에서 실제로 하는 일 순서대로
            </h2>
            <ol className={styles.steps}>
              <li className={styles.step}>
                <div className={styles.stepText}>
                  <span className={styles.stepNo}>1</span>
                  <h3 className={styles.stepTitle}>모일 시간 맞추기</h3>
                  <p className={styles.stepBody}>각자 되는 시간을 칠하면 겹치는 시간이 진하게 보여요. 장소는 투표로 정해요.</p>
                </div>
                <figure className={styles.shot} aria-label="일정과 장소 화면 예시: 목요일 15:00~17:00에 5명 모두 돼요">
                  <div className={styles.heat} aria-hidden="true">
                    <span />
                    {DAYS.map((d) => (
                      <span key={d} className={styles.heatDay}>
                        {d}
                      </span>
                    ))}
                    {HOURS.map((h, r) => (
                      <Fragment key={h}>
                        <span className={styles.heatHour}>{h}</span>
                        {HEAT[r].map((n, c) => (
                          <span
                            key={c}
                            className={[styles.heatCell, styles[`heat${LEVEL[n]}`], BEST(r, c) ? styles.heatBest : ""].filter(Boolean).join(" ")}
                          />
                        ))}
                      </Fragment>
                    ))}
                  </div>
                  <figcaption className={styles.shotCaption}>
                    <strong>12/3 (목) 15:00~17:00</strong>
                    <span>5/5명 가능</span>
                  </figcaption>
                </figure>
              </li>

              <li className={styles.step}>
                <div className={styles.stepText}>
                  <span className={styles.stepNo}>2</span>
                  <h3 className={styles.stepTitle}>할 일 나눠 맡기</h3>
                  <p className={styles.stepBody}>할 일마다 담당과 마감을 정해요. 담당자가 수락해야 맡은 일로 집계해요.</p>
                </div>
                <figure className={styles.shot} aria-label="역할분담 화면 예시: 진행 중 2개, 완료 1개">
                  <div className={styles.board} aria-hidden="true">
                    <div className={styles.column}>
                      <span className={styles.columnHead}>
                        진행 중 <span className={styles.columnCount}>2</span>
                      </span>
                      <span className={styles.task}>
                        <span className={styles.taskTitle}>로그인 화면 구현</span>
                        <span className={styles.taskMeta}>
                          <span className={[styles.avatar, styles.avatar4].join(" ")}>윤</span>
                          윤서 · 마감 D-1
                        </span>
                      </span>
                      <span className={styles.task}>
                        <span className={styles.taskTitle}>발표 대본 초안</span>
                        <span className={styles.taskMeta}>
                          <span className={[styles.avatar, styles.avatar0].join(" ")}>민</span>
                          민지 · <span className={styles.taskPending}>수락 대기</span>
                        </span>
                      </span>
                    </div>
                    <div className={styles.column}>
                      <span className={styles.columnHead}>
                        완료 <span className={styles.columnCount}>1</span>
                      </span>
                      <span className={styles.task}>
                        <span className={styles.taskTitle}>와이어프레임</span>
                        <span className={styles.taskMeta}>
                          <span className={[styles.avatar, styles.avatar2].join(" ")}>하</span>
                          하은 · 결과물 링크 2개
                        </span>
                      </span>
                    </div>
                  </div>
                </figure>
              </li>

              <li className={styles.step}>
                <div className={styles.stepText}>
                  <span className={styles.stepNo}>3</span>
                  <h3 className={styles.stepTitle}>기록을 리포트로 내기</h3>
                  <p className={styles.stepBody}>맡은 일, 회의 참석, 투표 참여를 점수 없이 그대로 집계해요. 교수님께 낼 PDF로도 저장할 수 있어요.</p>
                </div>
                <figure className={styles.shot} aria-label="기여도 리포트 예시: 팀원별 맡은 일 완료, 회의 참석, 투표 참여">
                  <table className={styles.report} aria-hidden="true">
                    <thead>
                      <tr>
                        <th>팀원</th>
                        <th>맡은 일 완료</th>
                        <th>회의 참석</th>
                        <th>투표 참여</th>
                      </tr>
                    </thead>
                    <tbody>
                      {REPORT.map((r) => (
                        <tr key={r[0]}>
                          {r.map((v, i) => (
                            <td key={i}>{v}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </figure>
              </li>
            </ol>
          </div>
        </section>

        <section className={styles.principles} aria-labelledby="principles-title">
          <div>
            <h2 id="principles-title" className={styles.principlesTitle}>
              점수를 매기지 않아요
            </h2>
            <p className={styles.principlesText}>
              모여는 순위나 등급 대신 있었던 일을 그대로 보여 줘요. 팀원을 내보내는 방법도 정해진 절차(기록 근거, 해명, 전원 동의) 하나뿐이에요.
            </p>
          </div>
          <ButtonLink href="/login">구글로 시작하기</ButtonLink>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={styles.footerInner}>
          <span>모여 · 고급웹프로그래밍 텀프로젝트</span>
          <ul className={styles.footerLinks}>
            <li>
              <Link href="/privacy">개인정보 처리 안내</Link>
            </li>
            <li>
              <Link href="/api-docs">API 문서</Link>
            </li>
            <li>
              <a href="https://github.com/" target="_blank" rel="noopener noreferrer">
                GitHub
              </a>
            </li>
          </ul>
        </div>
      </footer>
    </div>
  );
}
