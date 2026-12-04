import styles from "./Avatar.module.css";

export interface AvatarProps {
  /** 닉네임 — 첫 글자를 보여 준다 */
  name: string;
  /** 0~7, 합류 순서 (Member.colorIndex) */
  colorIndex: number;
  size?: 24 | 32;
  /** 나간 사람 · 탈퇴한 사용자 (회색) */
  inactive?: boolean;
  className?: string;
}

/** 이름 첫 글자 아바타. 색은 보조 수단이므로 이름을 항상 옆에 함께 적는다 (장식이라 aria-hidden) */
export function Avatar({ name, colorIndex, size = 32, inactive, className }: AvatarProps) {
  const idx = ((Math.trunc(colorIndex) % 8) + 8) % 8;
  const letter = Array.from(name.trim())[0] ?? "?";
  return (
    <span
      aria-hidden="true"
      className={[styles.avatar, size === 24 ? styles.s24 : styles.s32, inactive ? styles.left : styles[`c${idx}`], className ?? ""].join(" ")}
    >
      {letter}
    </span>
  );
}
