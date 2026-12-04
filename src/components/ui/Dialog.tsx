"use client";

import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import styles from "./Dialog.module.css";

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** 아래쪽 버튼들 */
  footer?: ReactNode;
  /** confirm: 바깥 클릭 · Esc로 닫힘 / danger: 삭제 확인 — Esc로만 닫힘, 제목 빨강 */
  variant?: "confirm" | "danger";
}

/**
 * 네이티브 <dialog>의 showModal()을 쓴다: 바깥이 inert가 되어 포커스가 창 안에 갇히고 Esc로 닫힌다.
 * 열릴 때 첫 입력칸(없으면 창)으로 포커스를 넣고, 닫히면 열기 전 자리로 포커스를 돌려준다.
 */
export function Dialog({ open, onClose, title, description, children, footer, variant = "confirm" }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      el.showModal();
      const first = el.querySelector<HTMLElement>("input, textarea, select");
      (first ?? el).focus();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const handleCancel = (e: Event) => {
      e.preventDefault(); // 닫기는 부모 상태로만
      onCloseRef.current();
    };
    const handleClose = () => {
      returnFocus.current?.focus();
    };
    el.addEventListener("cancel", handleCancel);
    el.addEventListener("close", handleClose);
    return () => {
      el.removeEventListener("cancel", handleCancel);
      el.removeEventListener("close", handleClose);
    };
  }, []);

  return (
    <dialog
      ref={ref}
      className={[styles.dialog, variant === "danger" ? styles.danger : ""].join(" ")}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      tabIndex={-1}
      onClick={(e) => {
        // 바깥(backdrop) 클릭: 삭제 확인 창은 Esc로만 닫는다
        if (variant !== "danger" && e.target === e.currentTarget) onClose();
      }}
    >
      {open ? (
        <div className={styles.inner}>
          <div className={styles.head}>
            <h2 className={styles.title} id={titleId}>
              {title}
            </h2>
            <button type="button" className={styles.close} onClick={onClose} aria-label="창 닫기">
              <X size={20} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </div>
          {description ? (
            <p className={styles.description} id={descId}>
              {description}
            </p>
          ) : null}
          {children}
          {footer ? <div className={styles.footer}>{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}
