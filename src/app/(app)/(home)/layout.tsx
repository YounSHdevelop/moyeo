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
