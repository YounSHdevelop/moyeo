import "server-only";
// 예시 데이터 넣기 (#28 /api/dev/seed). 다시 실행해도 같은 결과(멱등): 예시 팀을 통째로 지우고 다시 만든다.
//
// 담당별 시드 모듈을 차례로 부른다: team → tasks → schedules → votes → meetings → cases
// 각 모듈은 src/server/seed/<이름>.ts 에 `export async function seed(ctx: SeedContext)`를 두면 된다.
// 아직 없는 모듈은 건너뛴다.
import { adminDb } from "../admin";
import { restartDemoClock, serverNow } from "../clock";
import { EXAMPLE_NOW, TEAM_ID, UID, kst, type SeedContext, type SeedModule } from "./context";
import { seed as seedTeams } from "./team";
import { seedUsers } from "./users";

/** 팀 뒤에 부를 선택 모듈 이름 (파일이 생기면 자동으로 불린다) */
export const OPTIONAL_SEED_MODULES = ["tasks", "schedules", "votes", "meetings", "cases"] as const;

async function loadModule(name: string): Promise<SeedModule | null> {
  try {
    const mod = (await import(`./${name}`)) as Partial<SeedModule>;
    return typeof mod.seed === "function" ? (mod as SeedModule) : null;
  } catch (e) {
    const code = (e as { code?: string }).code;
    const message = e instanceof Error ? e.message : String(e);
    if (code === "MODULE_NOT_FOUND" || code === "ERR_MODULE_NOT_FOUND" || /Cannot find module|not found/i.test(message)) return null;
    throw e;
  }
}

export interface SeedResult {
  users: number;
  modules: Record<string, Record<string, number> | "skipped" | "done">;
}

/**
 * 시각 원칙: 예시 데이터는 원고 4.4의 시각 그대로 쓰고, 넣을 때 서버 시연 시계를 원고의 "오늘"
 * (2026-11-26 14:30, 또는 MOYEO_DEMO_NOW)로 다시 맞춘다 → 넣은 직후 모든 화면 · 판정이 원고와 같다.
 * `now`를 넘기면(테스트) 시계는 건드리지 않고 그 값을 쓴다.
 */
export async function runSeed(nowArg?: number): Promise<SeedResult> {
  if (nowArg === undefined) restartDemoClock(EXAMPLE_NOW);
  const now = nowArg ?? serverNow();
  const db = adminDb();
  const ctx: SeedContext = { db, now, uid: UID, teamId: TEAM_ID, kst };

  // 1) 예전 예시 데이터 지우기 (팀 하위 문서 전부 + 초대 코드)
  for (const teamId of Object.values(TEAM_ID)) {
    const invites = await db.collection("invites").where("teamId", "==", teamId).get();
    const batch = db.batch();
    invites.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    await db.recursiveDelete(db.collection("teams").doc(teamId));
  }

  // 2) 계정 → 팀 → 선택 모듈
  const users = await seedUsers();
  const modules: SeedResult["modules"] = { team: (await seedTeams(ctx)) ?? "done" };
  for (const name of OPTIONAL_SEED_MODULES) {
    const mod = await loadModule(name);
    if (!mod) {
      modules[name] = "skipped";
      continue;
    }
    modules[name] = (await mod.seed(ctx)) ?? "done";
  }
  return { users, modules };
}
