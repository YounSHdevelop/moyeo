// API 테스트용 팀 만들기 (만들기 API + 초대 가입 API) · 서버 시계 이동
import { expect } from "vitest";
import { POST as joinRoute } from "@/app/api/invites/[code]/join/route";
import { POST as createTeamRoute } from "@/app/api/teams/route";
import { kstParts } from "@/domain/date";
import { call, newUser, type TestUser } from "./helpers";

export type Who = "minji" | "seojun" | "haeun" | "doyun";
export const NICK: Record<Who, string> = { minji: "민지", seojun: "서준", haeun: "하은", doyun: "도윤" };

export interface TeamFixture {
  teamId: string;
  inviteCode: string;
  u: Record<Who, TestUser>;
}

let seq = 0;

/** 민지가 팀장, 나머지는 초대로 가입 */
export async function makeTeam(): Promise<TeamFixture> {
  seq += 1;
  const keys: Who[] = ["minji", "seojun", "haeun", "doyun"];
  const users = await Promise.all(keys.map((k) => newUser(k)));
  const u = Object.fromEntries(keys.map((k, i) => [k, users[i]])) as Record<Who, TestUser>;
  const created = await call<{ teamId: string; inviteCode: string }>(createTeamRoute, {
    user: u.minji,
    body: { name: `작업 ${seq}`, course: "", dueAt: null, nickname: NICK.minji },
  });
  expect(created.status).toBe(201);
  for (const k of keys.slice(1)) {
    const j = await call(joinRoute, { user: u[k], params: { code: created.data.inviteCode }, body: { nickname: NICK[k] } });
    expect(j.status).toBe(201);
  }
  return { teamId: created.data.teamId, inviteCode: created.data.inviteCode, u };
}

const pad = (n: number) => String(n).padStart(2, "0");
export function setServerNow(ms: number) {
  const p = kstParts(ms);
  process.env.MOYEO_DEMO_NOW = `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}`;
}
export function resetServerNow() {
  delete process.env.MOYEO_DEMO_NOW;
}
