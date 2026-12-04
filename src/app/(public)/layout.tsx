import { Logo } from "@/components/layout/Logo";
import styles from "./layout.module.css";

/** 공개 영역 (로그인 · 초대 · 개인정보): 사이드바 없이 왼쪽 위 로고 */
export default function PublicLayout({ children }: LayoutProps<"/">) {
  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Logo />
      </header>
      <main id="main" className={styles.main}>
        {children}
      </main>
    </div>
  );
}
