import "server-only";
// 팀 2개: "웹프 3조"(원고 4.4 공통 예시 데이터) + "DB 2조"
import { Timestamp } from "firebase-admin/firestore";
import { INVITE_TTL_MS } from "@/domain/invite";
import { endOfKstDay } from "@/domain/date";
import type { LogType, Member, Team } from "@/domain/types";
import { memberToFirestore, teamToFirestore, ts } from "../docs";
import type { SeedContext } from "./context";

interface SeedMember {
  uid: string;
  nickname: string;
  roleLabel: string;
  colorIndex: number;
  joinedAt: number;
  /** 활동을 마지막으로 본 시각 (대시보드 안 읽음 점 기준). 없으면 지금 */
  lastSeenAt?: number;
}

async function writeTeam(ctx: SeedContext, team: Team, members: SeedMember[]) {
  const { db } = ctx;
  const teamRef = db.collection("teams").doc(team.id);
  const batch = db.batch();
  batch.set(teamRef, teamToFirestore(team));
  batch.set(db.collection("invites").doc(team.inviteCode), {
    code: team.inviteCode,
    teamId: team.id,
    teamName: team.name,
    course: team.course,
    expiresAt: ts(team.inviteExpiresAt),
    active: true,
  });
  const log = (type: LogType, actorUid: string, targetType: "team" | "member", targetId: string, targetLabel: string, at: number) =>
    batch.set(teamRef.collection("logs").doc(), {
      type,
      actorUid,
      targetType,
      targetId,
      targetLabel,
      data: {},
      createdAt: Timestamp.fromMillis(at),
    });
  log("team.create", team.createdBy, "team", team.id, team.name, team.createdAt);
  for (const m of members) {
    const member: Member = {
      uid: m.uid,
      nickname: m.nickname,
      roleLabel: m.roleLabel,
      role: m.uid === team.leaderUid ? "leader" : "member",
      status: "active",
      colorIndex: m.colorIndex,
      joinedAt: m.joinedAt,
      leftAt: null,
      lastSeenAt: m.lastSeenAt ?? ctx.now,
    };
    batch.set(teamRef.collection("members").doc(m.uid), memberToFirestore(member));
    batch.set(db.collection("users").doc(m.uid), { uid: m.uid, updatedAt: ts(ctx.now) }, { merge: true });
    if (m.uid !== team.createdBy) log("member.join", m.uid, "member", m.uid, m.nickname, m.joinedAt);
  }
  await batch.commit();
}

export async function seed(ctx: SeedContext): Promise<Record<string, number>> {
  const { uid, kst, now } = ctx;

  // 초대 코드 만료: 원고 예시는 12월 1일이지만, 시연 때 바로 쓸 수 있게 실제 지금 기준 7일 뒤로 살려 둔다
  const inviteExpiresAt = Math.max(kst("2026-12-01T23:59"), now + INVITE_TTL_MS);

  // 원고 4.4 화면 2: 오늘 오전에 마지막으로 봐서 "오늘 14:02 · 11:40" 활동에 안 읽음 점이 찍힌다
  const web3SeenAt = Math.min(now, kst("2026-11-26T09:30"));
  const web3Members: SeedMember[] = [
    { uid: uid.minji, nickname: "민지", roleLabel: "기획", colorIndex: 0, joinedAt: kst("2026-11-03T10:00"), lastSeenAt: web3SeenAt },
    { uid: uid.seojun, nickname: "서준", roleLabel: "백엔드", colorIndex: 1, joinedAt: kst("2026-11-03T10:20"), lastSeenAt: web3SeenAt },
    { uid: uid.haeun, nickname: "하은", roleLabel: "디자인", colorIndex: 2, joinedAt: kst("2026-11-03T11:05"), lastSeenAt: web3SeenAt },
    { uid: uid.doyun, nickname: "도윤", roleLabel: "조사", colorIndex: 3, joinedAt: kst("2026-11-03T13:40"), lastSeenAt: web3SeenAt },
    { uid: uid.me, nickname: "나", roleLabel: "프론트", colorIndex: 4, joinedAt: kst("2026-11-03T15:10"), lastSeenAt: web3SeenAt },
  ];
  const web3: Team = {
    id: ctx.teamId.web3,
    name: "웹프 3조",
    course: "고급웹프로그래밍 · 텀프로젝트",
    dueAt: endOfKstDay(kst("2026-12-10")),
    weeklyGoal: "화면 구현 마무리 · 중간 점검 자료 제출",
    leaderUid: uid.minji,
    memberUids: web3Members.map((m) => m.uid),
    removedUids: [],
    inviteCode: "WEB37KQ2",
    inviteExpiresAt,
    pinnedNotice: {
      text: "중간 점검 자료는 금요일까지 각자 파트 링크 올려 주세요!",
      byUid: uid.minji,
      at: kst("2026-11-24T09:12"),
      readBy: [uid.minji, uid.seojun, uid.haeun, uid.me],
    },
    status: "active",
    deleteAfter: null,
    deleteRequestedBy: null,
    createdBy: uid.minji,
    createdAt: kst("2026-11-03T10:00"),
  };

  const db2Members: SeedMember[] = [
    { uid: uid.me, nickname: "나", roleLabel: "ERD", colorIndex: 0, joinedAt: kst("2026-11-05T19:00") },
    { uid: uid.seojun, nickname: "서준", roleLabel: "SQL", colorIndex: 1, joinedAt: kst("2026-11-05T19:30") },
  ];
  const db2: Team = {
    id: ctx.teamId.db2,
    name: "DB 2조",
    course: "데이터베이스",
    dueAt: endOfKstDay(kst("2026-12-16")),
    weeklyGoal: "",
    leaderUid: uid.me,
    memberUids: db2Members.map((m) => m.uid),
    removedUids: [],
    inviteCode: "DB2X7KQ4",
    inviteExpiresAt: now + INVITE_TTL_MS,
    pinnedNotice: null,
    status: "active",
    deleteAfter: null,
    deleteRequestedBy: null,
    createdBy: uid.me,
    createdAt: kst("2026-11-05T19:00"),
  };

  await writeTeam(ctx, web3, web3Members);
  await writeTeam(ctx, db2, db2Members);
  return { teams: 2, members: web3Members.length + db2Members.length };
}
