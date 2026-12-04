// 개인정보 처리 안내 (SSG) — 9.3절을 쉬운 말로
import type { Metadata } from "next";
import styles from "./page.module.css";

export const metadata: Metadata = { title: "개인정보 처리 안내" };

export default function PrivacyPage() {
  return (
    <article className={styles.doc}>
      <header>
        <h1>개인정보 처리 안내</h1>
        <p className={styles.lead}>모여는 팀플에 꼭 필요한 정보만 저장해요. 무엇을 저장하고, 누가 볼 수 있고, 언제 지우는지 정리했어요.</p>
      </header>

      <section className={styles.section} aria-labelledby="collect">
        <h2 id="collect">저장하는 것</h2>
        <ul className={styles.list}>
          <li>
            <strong>구글 계정 식별값</strong> — 로그인한 사람을 구분하는 번호예요. 이메일은 로그인 서비스(Firebase Auth)에만 있고 팀 데이터에는 복사하지
            않아요.
          </li>
          <li>
            <strong>팀마다 쓰는 닉네임 · 역할 이름</strong> — 실명이 아니어도 돼요.
          </li>
          <li>
            <strong>서비스 안의 활동 기록</strong> — 할 일 · 투표 · 회의 참석처럼 팀 안에서 한 일이에요. 기록은 고칠 수 없어요.
          </li>
          <li>
            <strong>추방된 팀의 이메일 확인값</strong> — 추방 투표로 팀에서 내보내진 경우에만, 계정을 지우고 다시 가입해도 같은 팀에 못 들어오게
            이메일을 되돌릴 수 없는 값(해시)으로 바꿔 그 팀에 남겨요. 이메일 자체는 저장하지 않고, 팀이 지워지면 함께 지워져요.
          </li>
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="not-collect">
        <h2 id="not-collect">저장하지 않는 것</h2>
        <ul className={styles.list}>
          <li>학번, 실명, 프로필 사진(이름 첫 글자로 표시해요), 전화번호, 위치</li>
          <li>교수님 제출용 인쇄 화면에 적는 학번 · 이름은 그 화면에만 있고 저장하거나 보내지 않아요.</li>
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="who">
        <h2 id="who">누가 볼 수 있나요</h2>
        <ul className={styles.list}>
          <li>팀 데이터는 그 팀의 지금 팀원만 볼 수 있어요.</li>
          <li>초대 링크를 연 사람에게는 팀 이름 · 과목 · 인원수만 보여요. 팀원 이름은 보이지 않아요.</li>
          <li>검색 엔진에 나오는 화면은 첫 화면(소개)뿐이에요.</li>
        </ul>
      </section>

      <section className={styles.section} aria-labelledby="leave">
        <h2 id="leave">나가거나 지울 때</h2>
        <ul className={styles.list}>
          <li>
            <strong>팀 나가기</strong> — 그 팀을 볼 수 있는 권한이 바로 사라져요. 닉네임과 활동 기록은 팀 기록으로 남고 &ldquo;나감&rdquo;으로 표시돼요.
          </li>
          <li>
            <strong>계정 삭제</strong> — 모든 팀에서 나가고, 각 팀에 남은 이름은 &ldquo;탈퇴한 사용자&rdquo;로 바뀌어요. 쓴 의견 본문은 팀 자료로 남지만
            작성자 이름은 가려져요.
          </li>
          <li>
            <strong>팀 삭제</strong> — 팀장이 요청하면 72시간 뒤에 팀과 모든 기록이 지워져요. 그 전에는 팀원 누구나 취소할 수 있고, 지워진 뒤에는
            되살릴 수 없어요.
          </li>
          <li>
            <strong>경고 · 추방 기록</strong> — 정해진 절차의 일부라 팀 기록에 남아요. 대상자 본인은 자기 사건 기록을 계속 볼 수 있어요. 경고 사유는
            팀원에게만 보여요.
          </li>
        </ul>
      </section>

      <p className={styles.updated}>기여도 리포트는 평가 점수가 아니에요. 있었던 일을 그대로 보여 줄 뿐이에요.</p>
    </article>
  );
}
