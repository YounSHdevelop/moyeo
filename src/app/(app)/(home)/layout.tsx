import { AppTopBar } from "@/components/layout/AppTopBar";
import styles from "@/components/layout/AppTopBar.module.css";

/** 팀 밖 앱 화면 (내 팀 목록 · 팀 만들기 · 내 계정) */
export default function HomeLayout({ children }: LayoutProps<"/">) {
  return (
    <>
      <AppTopBar />
      <main id="main" className={styles.main}>
        {children}
      </main>
    </>
  );
}

// 로그인 확인 · 실시간 구독(브라우저)으로 그리는 화면 → 즉시 이동 검사 제외 (앱 영역 layout 참고)
export const instant = false;
