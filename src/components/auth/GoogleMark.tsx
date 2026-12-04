import styles from "./LoginPanel.module.css";

/** 구글 로그인 버튼 앞 표시 (브랜드 로고 대신 글자) */
export function GoogleMark() {
  return (
    <span className={styles.gmark} aria-hidden="true">
      G
    </span>
  );
}
