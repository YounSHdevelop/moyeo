import Link from "next/link";
import styles from "./Logo.module.css";

/** 로고 (홈으로 가는 링크) */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    // 접근 가능한 이름은 보이는 글자 "모여" 그대로 (2.5.3 Label in Name)
    <Link href={href} className={styles.logo}>
      <span className={styles.mark} aria-hidden="true">
        모
      </span>
      <span>모여</span>
    </Link>
  );
}
