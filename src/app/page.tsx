// 랜딩 (S1, SSG) — 정적 소개
import { CalendarClock, FileChartColumn, Kanban, LayoutDashboard, NotebookPen, Vote, Settings } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { ButtonLink } from "@/components/ui/Button";
import { Logo } from "@/components/layout/Logo";
import styles from "./page.module.css";

export const metadata: Metadata = {
  title: { absolute: "모여 — 대학 팀플을 기록으로 남기는 곳" },
};

const PREVIEW_MENU = [
  { label: "대시보드", Icon: LayoutDashboard, active: true },
  { label: "역할분담", Icon: Kanban },
  { label: "일정 · 장소", Icon: CalendarClock },
  { label: "투표", Icon: Vote },
  { label: "회의록", Icon: NotebookPen },
  { label: "기여도 리포트", Icon: FileChartColumn },
  { label: "팀 설정", Icon: Settings },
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
            <p className={styles.eyebrow}>대학 팀플 모임 서비스</p>
            <h1 id="hero-title" className={styles.title}>
              팀플, 말로 하지 말고
              <br />
              기록으로 남겨요
            </h1>
            <p className={styles.lead}>
              모일 시간과 장소를 정하고, 할 일을 나눠 맡고, 회의에서 정한 것을 바로 할 일로. 누가 무엇을 했는지는 고칠 수 없는 기록으로 남아
              기여도 리포트가 돼요.
            </p>
            <div className={styles.ctaRow}>
              <ButtonLink href="/login">구글로 시작하기</ButtonLink>
              <ButtonLink href="/privacy" variant="secondary">
                어떤 정보가 저장되나요?
              </ButtonLink>
            </div>
            <p className={styles.ctaNote}>무료 · 설치 없음 · 팀원은 초대 링크 하나로 들어와요</p>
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
                <span className={styles.previewHeadSmall}>고급웹프로그래밍 · 텀프로젝트</span>
                <span className={styles.previewHeadTitle}>웹프 3조 대시보드</span>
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
                <span>민지 · 완료 2</span>
                <span>서준 · 진행 1 · 완료 2</span>
              </div>
              <div className={[styles.previewCard, styles.previewFull].join(" ")}>
                <span className={styles.previewLabel}>최근 활동</span>
                <span>오늘 14:02 · 서준님이 &ldquo;Firestore 구조 설계&rdquo;에 링크 2개를 올렸어요</span>
              </div>
            </div>
          </figure>
        </section>

        <section className={styles.features} aria-labelledby="features-title">
          <div className={styles.featuresInner}>
            <h2 id="features-title" className={styles.featuresTitle}>
              팀플에 필요한 세 가지
            </h2>
            <ul className={styles.featureGrid}>
              <li className={styles.feature}>
                <span className={styles.featureIcon} aria-hidden="true">
                  <CalendarClock size={20} strokeWidth={1.75} />
                </span>
                <h3 className={styles.featureTitle}>정하기</h3>
                <p className={styles.featureText}>가능한 시간을 칠하면 겹치는 시간이 보여요. 장소 · 안건은 투표로 정해요.</p>
                <ul className={styles.featureList}>
                  <li>시간 겹쳐 보기 · 추천 시간</li>
                  <li>익명 · 기명 투표, 마감 · 결선</li>
                </ul>
              </li>
              <li className={styles.feature}>
                <span className={styles.featureIcon} aria-hidden="true">
                  <Kanban size={20} strokeWidth={1.75} />
                </span>
                <h3 className={styles.featureTitle}>맡기</h3>
                <p className={styles.featureText}>할 일을 보드에 올리고 담당 · 마감을 정해요. 배정은 수락해야 확정돼요.</p>
                <ul className={styles.featureList}>
                  <li>칸반 보드 · 수락 / 거절</li>
                  <li>결과물 링크와 의견</li>
                </ul>
              </li>
              <li className={styles.feature}>
                <span className={styles.featureIcon} aria-hidden="true">
                  <NotebookPen size={20} strokeWidth={1.75} />
                </span>
                <h3 className={styles.featureTitle}>남기기</h3>
                <p className={styles.featureText}>회의 참석과 결정, 할 일의 변화가 고칠 수 없는 기록으로 쌓여요.</p>
                <ul className={styles.featureList}>
                  <li>회의록 → 할 일 바로 만들기</li>
                  <li>교수님 제출용 기여도 리포트</li>
                </ul>
              </li>
            </ul>
          </div>
        </section>

        <section className={styles.principles} aria-labelledby="principles-title">
          <div>
            <h2 id="principles-title" className={styles.principlesTitle}>
              점수를 매기지 않아요
            </h2>
            <p className={styles.principlesText}>
              모여는 순위나 등급 대신 있었던 일을 그대로 보여 줘요. 팀원을 내보내는 기능도 정해진 절차(기록 근거 · 소명 · 전원 동의) 하나뿐이에요.
            </p>
          </div>
          <ButtonLink href="/login">팀 만들기</ButtonLink>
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
