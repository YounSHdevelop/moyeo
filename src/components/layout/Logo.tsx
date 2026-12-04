import Link from "next/link";
import styles from "./Logo.module.css";

/** 로고 (홈으로 가는 링크) */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className={styles.logo} aria-label="모여 홈">
      <span className={styles.mark} aria-hidden="true">
        모
      </span>
      <span aria-hidden="true">모여</span>
    </Link>
  );
}
