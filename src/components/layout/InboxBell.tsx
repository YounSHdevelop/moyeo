"use client";

// 알림함 (2차 검수): 남이 내 기록을 바꾸거나 나에게 일을 넘기면 여기로 온다. 사이드바 종 + 안 읽은 수 + 펼침 목록.
// 키보드: 버튼(Enter · Space)으로 열고, 위아래 방향키로 항목 이동, Esc로 닫으면 버튼으로 포커스 복귀.
import { Bell, CheckCheck } from "lucide-react";
import Link from "next/link";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { createPortal } from "react-dom";
import { formatShortDateTime } from "@/domain/date";
import { describeInbox, inboxHref } from "@/domain/inbox";
import { useAuth } from "@/hooks/useAuth";
import { useInbox } from "@/hooks/useInbox";
import { displayName, useTeam } from "@/hooks/useTeam";
import styles from "./InboxBell.module.css";

const PANEL_WIDTH = 360;

export function InboxBell({
  itemClassName,
  labelClassName,
  onNavigate,
}: {
  itemClassName: string;
  labelClassName: string;
  onNavigate: () => void;
}) {
  const { teamId, memberById } = useTeam();
  const { user } = useAuth();
  const { items, unread, status, markRead, markAllRead } = useInbox(
    teamId,
    user?.uid ?? null,
  );
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties>({});
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();
  const nameOf = (uid: string | null | undefined) =>
    displayName(memberById(uid));

  // 사이드바(sticky = 별도 쌓임 맥락) 밖, body에 띄운다: 버튼 오른쪽, 화면 안에 들어오게
  useLayoutEffect(() => {
    if (!open || !buttonRef.current) return;
    const r = buttonRef.current.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const width = Math.min(PANEL_WIDTH, vw - 16);
    const left =
      r.right + 8 + width <= vw - 8 ? r.right + 8 : Math.max(8, vw - width - 8);
    const below = left === r.right + 8 ? r.top : r.bottom + 8;
    const maxHeight = Math.min(480, vh - 16);
    const top = Math.max(8, Math.min(below, vh - maxHeight - 8));
    setPos({ left, top, width, maxHeight });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    panelRef.current
      ?.querySelector<HTMLElement>("[data-inbox-item], [data-inbox-focus]")
      ?.focus();
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panelRef.current?.contains(t) && !buttonRef.current?.contains(t))
        setOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [open]);

  const close = (refocus: boolean) => {
    setOpen(false);
    if (refocus) buttonRef.current?.focus();
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.preventDefault();
      close(true);
      return;
    }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const list = Array.from(
      panelRef.current?.querySelectorAll<HTMLElement>("[data-inbox-item]") ??
        [],
    );
    if (list.length === 0) return;
    e.preventDefault();
    const i = list.indexOf(document.activeElement as HTMLElement);
    const next =
      e.key === "ArrowDown"
        ? (i + 1) % list.length
        : (i - 1 + list.length) % list.length;
    list[next]?.focus();
  };

  const label = unread > 0 ? `알림 · 안 읽은 알림 ${unread}개` : "알림";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={[itemClassName, open ? styles.buttonOpen : ""].join(" ")}
        title="알림"
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
      >
        <span className={styles.iconWrap}>
          <Bell size={20} strokeWidth={1.75} aria-hidden="true" />
          {unread > 0 ? (
            <span className={styles.count} aria-hidden="true">
              {unread > 9 ? "9+" : unread}
            </span>
          ) : null}
        </span>
        <span className={labelClassName} aria-hidden="true">
          알림
        </span>
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              id={panelId}
              role="dialog"
              aria-label="알림"
              className={styles.panel}
              style={pos}
              onKeyDown={onKey}
            >
              <div className={styles.head}>
                <h2 className={styles.title}>
                  알림
                  {unread > 0 ? (
                    <span className={styles.headCount}> 안 읽음 {unread}</span>
                  ) : null}
                </h2>
                {unread > 0 ? (
                  <button
                    type="button"
                    className={styles.allRead}
                    data-inbox-focus
                    onClick={() => void markAllRead()}
                  >
                    <CheckCheck
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                    모두 읽음
                  </button>
                ) : null}
              </div>
              {status === "loading" ? (
                <p className={styles.empty}>불러오는 중이에요.</p>
              ) : status === "error" ? (
                <p className={styles.empty}>
                  알림을 불러오지 못했어요. 잠시 뒤 다시 열어 주세요.
                </p>
              ) : items.length === 0 ? (
                <p className={styles.empty} tabIndex={-1} data-inbox-focus>
                  아직 알림이 없어요. 다른 팀원이 내 할 일 · 참석 기록을 바꾸면
                  여기에 알려 드려요.
                </p>
              ) : (
                <ul className={styles.list}>
                  {items.map((i) => (
                    <li key={i.id}>
                      <Link
                        href={inboxHref(teamId, i)}
                        data-inbox-item
                        className={[
                          styles.item,
                          i.read ? "" : styles.unread,
                        ].join(" ")}
                        onClick={() => {
                          if (!i.read) void markRead(i.id);
                          close(false);
                          onNavigate();
                        }}
                      >
                        {!i.read ? (
                          <span className={styles.dot} aria-hidden="true" />
                        ) : null}
                        <span className={styles.text}>
                          {!i.read ? (
                            <span className="sr-only">안 읽음. </span>
                          ) : null}
                          {describeInbox(i, nameOf)}
                        </span>
                        <span className={styles.time}>
                          {formatShortDateTime(i.createdAt)}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
