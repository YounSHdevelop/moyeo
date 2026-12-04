"use client";

// 메뉴 버튼 (5.6 · 5.8): 버튼 → 항목 목록. 위아래 방향키로 이동, Enter · Space로 고름, Esc로 닫고 버튼으로 포커스 복귀.
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import styles from "./Menu.module.css";

export interface MenuItem {
  key: string;
  label: ReactNode;
  icon?: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  /** 꺼진 이유 (항목 아래 작은 글씨) */
  hint?: string;
  danger?: boolean;
}

export interface MenuProps {
  /** 버튼의 접근 가능한 이름 (아이콘만 있는 버튼) */
  label: string;
  /** 버튼 안 아이콘 */
  icon: ReactNode;
  items: MenuItem[];
  /** 버튼 클래스 (카드에 올렸을 때만 보이기 등) */
  buttonClassName?: string;
  align?: "start" | "end";
}

export function Menu({ label, icon, items, buttonClassName, align = "end" }: MenuProps) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const enabled = () => Array.from(listRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]:not([disabled])") ?? []);

  useEffect(() => {
    if (!open) return;
    enabled()[0]?.focus();
    const onDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const onListKey = (e: React.KeyboardEvent) => {
    const list = enabled();
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === "ArrowDown") {
      e.preventDefault();
      list[(i + 1) % list.length]?.focus();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      list[(i - 1 + list.length) % list.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      list[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      list[list.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      close(true);
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  return (
    <div className={styles.root} ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className={[styles.trigger, buttonClassName ?? ""].join(" ")}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {icon}
      </button>
      {open ? (
        <div
          ref={listRef}
          id={menuId}
          role="menu"
          aria-label={label}
          className={[styles.menu, align === "start" ? styles.start : styles.end].join(" ")}
          onKeyDown={onListKey}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {items.map((item) => (
            <button
              key={item.key}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              className={[styles.item, item.danger ? styles.danger : ""].join(" ")}
              onClick={(e) => {
                e.stopPropagation();
                close(true);
                item.onSelect();
              }}
            >
              {item.icon ? <span className={styles.icon} aria-hidden="true">{item.icon}</span> : null}
              <span className={styles.text}>
                {item.label}
                {item.hint ? <span className={styles.hint}>{item.hint}</span> : null}
              </span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
