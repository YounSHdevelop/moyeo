"use client";

// 팀 공간 사이드바 (4.1 사이트맵 · 5.5 아이콘): 팀 전환 + 메뉴 6개 / 아래쪽: 팀 설정, 초대 링크 복사
import {
  CalendarClock,
  FileChartColumn,
  Kanban,
  LayoutDashboard,
  Link as LinkIcon,
  Menu,
  NotebookPen,
  Settings,
  Vote,
  X,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Avatar } from "@/components/ui/Avatar";
import { useCopyInvite } from "@/hooks/useCopyInvite";
import { useMyTeams } from "@/hooks/useMyTeams";
import { useTeam } from "@/hooks/useTeam";
import { InboxBell } from "./InboxBell";
import { Logo } from "./Logo";
import styles from "./Sidebar.module.css";

interface NavItem {
  segment: string; // "" = 대시보드
  label: string;
  Icon: LucideIcon;
}

/** 메뉴 이름 · 순서 · 아이콘 (4.1) */
export const TEAM_NAV: readonly NavItem[] = [
  { segment: "", label: "대시보드", Icon: LayoutDashboard },
  { segment: "tasks", label: "역할분담", Icon: Kanban },
  { segment: "schedule", label: "일정과 장소", Icon: CalendarClock },
  { segment: "votes", label: "투표", Icon: Vote },
  { segment: "meetings", label: "회의록", Icon: NotebookPen },
  { segment: "report", label: "기여도 리포트", Icon: FileChartColumn },
];

export function Sidebar() {
  const { teamId, team, me } = useTeam();
  const { teams } = useMyTeams();
  const pathname = usePathname();
  const router = useRouter();
  const copyInvite = useCopyInvite();
  const [open, setOpen] = useState(false);
  const base = `/teams/${teamId}`;

  const isActive = (segment: string) => {
    if (segment === "") return pathname === base;
    // 경고 화면(/cases/…)은 기여도 리포트에서 들어오므로 리포트 메뉴를 켠다
    if (segment === "report" && pathname.startsWith(`${base}/cases/`)) return true;
    return pathname === `${base}/${segment}` || pathname.startsWith(`${base}/${segment}/`);
  };
  const settingsActive = isActive("settings");
  const switchable = teams.length > 1;

  const item = (href: string, label: string, Icon: LucideIcon, active: boolean) => (
    <Link
      href={href}
      className={[styles.item, active ? styles.active : ""].join(" ")}
      aria-current={active ? "page" : undefined}
      title={label}
      onClick={() => setOpen(false)}
    >
      <Icon size={20} strokeWidth={1.75} aria-hidden="true" />
      <span className={styles.label}>{label}</span>
    </Link>
  );

  return (
    <>
      <div className={styles.mobileBar}>
        <span className={styles.mobileTitle}>{team.name}</span>
        <button
          type="button"
          className={styles.menuButton}
          aria-expanded={open}
          aria-controls="team-sidebar"
          aria-label={open ? "메뉴 닫기" : "메뉴 열기"}
          onClick={() => setOpen((v) => !v)}
        >
          {open ? <X size={20} strokeWidth={1.75} aria-hidden="true" /> : <Menu size={20} strokeWidth={1.75} aria-hidden="true" />}
        </button>
      </div>

      <aside id="team-sidebar" className={[styles.sidebar, open ? styles.sidebarOpen : ""].join(" ")} aria-label="팀 메뉴">
        <div className={styles.brand}>
          <Logo href="/teams" />
        </div>

        <div className={styles.switcher}>
          {switchable ? (
            <>
              <label htmlFor="team-switch" className={styles.switcherLabel}>
                팀 전환
              </label>
              <select
                id="team-switch"
                className={styles.select}
                value={teamId}
                onChange={(e) => {
                  setOpen(false);
                  router.push(`/teams/${e.target.value}`);
                }}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </>
          ) : (
            // 팀이 하나뿐이어도 선택 상자와 같은 높이를 잡아, 계정마다 메뉴 위치가 달라지지 않게 한다
            <>
              <span className={styles.switcherLabel}>내 팀</span>
              <span className={styles.teamName}>{team.name}</span>
            </>
          )}
          {team.course ? <span className={styles.course}>{team.course}</span> : null}
        </div>

        <nav className={styles.nav} aria-label="팀 화면">
          <ul className={styles.list}>
            {TEAM_NAV.map(({ segment, label, Icon }) => (
              <li key={label}>{item(segment ? `${base}/${segment}` : base, label, Icon, isActive(segment))}</li>
            ))}
          </ul>

          <ul className={[styles.list, styles.bottom].join(" ")}>
            <li>
              <InboxBell itemClassName={styles.item} labelClassName={styles.label} onNavigate={() => setOpen(false)} />
            </li>
            <li>{item(`${base}/settings`, "팀 설정", Settings, settingsActive)}</li>
            <li>
              <button type="button" className={styles.item} title="초대 링크 복사" onClick={() => copyInvite(team)}>
                <LinkIcon size={20} strokeWidth={1.75} aria-hidden="true" />
                <span className={styles.label}>초대 링크 복사</span>
              </button>
            </li>
            <li>
              <Link href="/me" className={styles.me} title="내 계정">
                {me ? <Avatar name={me.nickname} colorIndex={me.colorIndex} size={32} /> : null}
                <span className={styles.meText}>
                  {me?.nickname ?? "나"}
                  <span className={styles.meSub}>내 계정</span>
                </span>
              </Link>
            </li>
          </ul>
        </nav>
      </aside>
    </>
  );
}
