import Link from "next/link";
import type { ComponentPropsWithoutRef, ReactNode } from "react";
import styles from "./Button.module.css";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md";

interface CommonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** 아이콘(lucide, 20px 권장). 글자 앞에 붙는다 */
  icon?: ReactNode;
  fullWidth?: boolean;
  /** 아이콘만 있는 버튼 — 반드시 aria-label을 함께 준다 */
  iconOnly?: boolean;
}

function classes({ variant = "primary", size = "md", fullWidth, iconOnly }: CommonProps, extra?: string) {
  return [
    styles.button,
    styles[variant],
    size === "sm" ? styles.sm : "",
    fullWidth ? styles.full : "",
    iconOnly ? styles.iconOnly : "",
    extra ?? "",
  ]
    .filter(Boolean)
    .join(" ");
}

export interface ButtonProps extends CommonProps, ComponentPropsWithoutRef<"button"> {
  /** 처리 중: 스피너 + 글자 유지, 다시 누를 수 없음 */
  loading?: boolean;
}

export function Button({
  variant,
  size,
  icon,
  fullWidth,
  iconOnly,
  loading = false,
  disabled,
  className,
  children,
  type = "button",
  ...rest
}: ButtonProps) {
  return (
    <button
      {...rest}
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes({ variant, size, fullWidth, iconOnly }, [loading ? styles.loading : "", className ?? ""].join(" "))}
    >
      {loading ? <span className={styles.spinner} aria-hidden="true" /> : icon}
      {children}
    </button>
  );
}

export interface ButtonLinkProps extends CommonProps, Omit<ComponentPropsWithoutRef<typeof Link>, "className"> {
  className?: string;
}

/** 버튼 모양의 링크 (이동은 링크로 — 의미 구조 유지) */
export function ButtonLink({ variant, size, icon, fullWidth, iconOnly, className, children, ...rest }: ButtonLinkProps) {
  return (
    <Link {...rest} className={classes({ variant, size, fullWidth, iconOnly }, className)}>
      {icon}
      {children}
    </Link>
  );
}
