"use client";

import { CircleAlert } from "lucide-react";
import { useId, type ComponentPropsWithoutRef, type ReactNode } from "react";
import styles from "./TextField.module.css";

interface FieldBase {
  /** 항상 보이는 라벨 (placeholder를 라벨로 쓰지 않는다) */
  label: ReactNode;
  /** 칸 아래 도움말 */
  help?: ReactNode;
  /** 오류 문구 — 있으면 빨간 테두리 + role="alert" */
  error?: string | null;
  /** "(선택)" 표시 */
  optional?: boolean;
  /** 글자 수 표시 (maxLength와 함께) */
  showCount?: boolean;
}

export interface TextFieldProps extends FieldBase, Omit<ComponentPropsWithoutRef<"input">, "children"> {
  multiline?: false;
}
export interface TextAreaFieldProps extends FieldBase, Omit<ComponentPropsWithoutRef<"textarea">, "children"> {
  multiline: true;
}

export function TextField(props: TextFieldProps | TextAreaFieldProps) {
  const autoId = useId();
  const { label, help, error, optional, showCount, id, className, multiline, ...rest } = props;
  const inputId = id ?? autoId;
  const helpId = help ? `${inputId}-help` : undefined;
  const errorId = error ? `${inputId}-error` : undefined;
  const describedBy = [helpId, errorId].filter(Boolean).join(" ") || undefined;
  const value = typeof rest.value === "string" ? rest.value : "";
  const max = rest.maxLength;
  const inputClass = [styles.input, error ? styles.invalid : "", className ?? ""].filter(Boolean).join(" ");

  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={inputId} className={styles.label}>
          {label}
          {optional ? <span className={styles.optional}>(선택)</span> : null}
        </label>
        {showCount && max ? (
          <span className={[styles.counter, value.length > max ? styles.counterOver : ""].join(" ")} aria-hidden="true">
            {Array.from(value).length}/{max}
          </span>
        ) : null}
      </div>
      {multiline ? (
        <textarea
          {...(rest as Omit<TextAreaFieldProps, keyof FieldBase | "multiline">)}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={[inputClass, styles.textarea].join(" ")}
        />
      ) : (
        <input
          {...(rest as Omit<TextFieldProps, keyof FieldBase | "multiline">)}
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={inputClass}
        />
      )}
      {help ? (
        <p id={helpId} className={styles.help}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className={styles.error} role="alert">
          <CircleAlert size={14} strokeWidth={1.75} aria-hidden="true" />
          {error}
        </p>
      ) : null}
    </div>
  );
}
