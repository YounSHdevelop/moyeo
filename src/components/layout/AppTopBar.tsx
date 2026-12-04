"use client";

import { UserRound, Users } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Logo } from "./Logo";
import styles from "./AppTopBar.module.css";

/** 팀 밖 앱 화면(내 팀 목록 · 팀 만들기 · 내 계정)의 위쪽 막대 */
export function AppTopBar() {
  const pathname = usePathname();
  const items = [
    { href: "/teams", label: "내 팀", Icon: Users, active: pathname === "/teams" || pathname === "/teams/new" },
    { href: "/me", label: "내 계정", Icon: UserRound, active: pathname.startsWith("/me") },
  ];
  return (
    <header className={styles.bar}>
      <Logo href="/teams" />
      <nav aria-label="계정 메뉴">
        <ul className={styles.nav}>
          {items.map(({ href, label, Icon, active }) => (
            <li key={href}>
              <Link href={href} className={[styles.link, active ? styles.active : ""].join(" ")} aria-current={active ? "page" : undefined}>
                <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
                {label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
    </header>
  );
}
