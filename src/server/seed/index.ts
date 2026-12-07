import "server-only";
// 예시 데이터 넣기 (#28 /api/dev/seed). 다시 실행해도 같은 결과(멱등): 예시 팀을 통째로 지우고 다시 만든다.
//
// 담당별 시드 모듈을 차례로 부른다: team → tasks → schedules → votes → meetings → cases
// 각 모듈은 src/server/seed/<이름>.ts 에 `export async function seed(ctx: SeedContext)`를 둔다.
import type { DocumentReference, Firestore, WriteBatch } from "firebase-admin/firestore";
import { adminDb } from "../admin";
import { restartDemoClock, serverNow } from "../clock";
import { EXAMPLE_NOW, SEED_USERS, TEAM_ID, makeSeedContext, type SeedModule } from "./context";
import { seed as seedTeams } from "./team";
import { seedUsers } from "./users";
import * as tasks from "./tasks";
import * as schedules from "./schedules";
import * as votes from "./votes";
import * as meetings from "./meetings";
import * as cases from "./cases";

/** 팀 뒤에 차례로 부를 시드 모듈 (정적 import — Next 묶음과 실제 DB 스크립트(Vite 로더) 양쪽에서 같은 순서로 돈다) */
const SEED_MODULES: Record<(typeof OPTIONAL_SEED_MODULES)[number], SeedModule> = { tasks, schedules, votes, meetings, cases };
export const OPTIONAL_SEED_MODULES = ["tasks", "schedules", "votes", "meetings", "cases"] as const;

export interface SeedOptions {
  /** 지금(ms). 주면(테스트 · 실제 DB) 시연 시계를 건드리지 않고 이 값을 쓴다 */
  now?: number;
  /** 원고의 날짜를 며칠 뒤로 옮겨 넣을까 (실제 DB 시연용, 기본 0) */
  shiftDays?: number;
  /** 시드 계정을 비밀번호 · 이메일 없이 이름만으로 (구글 로그인만 켠 실제 환경) */
  passwordless?: boolean;
  /** 쓰지 않고 쓸 문서 수 · 지울 문서 수만 센다 */
  dryRun?: boolean;
}

export interface SeedResult {
  users: number;
  modules: Record<string, Record<string, number> | "done">;
  /** 컬렉션 이름별로 쓴(dryRun이면 쓸) 문서 수 */
  writes: Record<string, number>;
  /** 지운(dryRun이면 지울) 예전 예시 문서 수 */
  deleted: number;
}

/** batch 쓰기를 컬렉션 이름별로 세는 Firestore (dryRun이면 실제로는 쓰지 않는다) */
function countingDb(db: Firestore, writes: Record<string, number>, dryRun: boolean): Firestore {
  const count = (ref: DocumentReference) => {
    writes[ref.parent.id] = (writes[ref.parent.id] ?? 0) + 1;
  };
  const makeBatch = (): WriteBatch => {
    const real = dryRun ? null : db.batch();
    const proxy = {
      set: (ref: DocumentReference, data: never, options?: never) => {
        count(ref);
        real?.set(ref, data, options as never);
        return proxy;
      },
      update: (ref: DocumentReference, data: never) => {
        count(ref);
        real?.update(ref, data);
        return proxy;
      },
      delete: (ref: DocumentReference) => {
        real?.delete(ref);
        return proxy;
      },
      commit: async () => (real ? real.commit() : []),
    };
    return proxy as unknown as WriteBatch;
  };
  return new Proxy(db, {
    get(target, prop) {
      if (prop === "batch") return makeBatch;
      const value: unknown = Reflect.get(target, prop, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** 문서와 그 아래 하위 컬렉션 문서 수 */
async function countTree(ref: DocumentReference): Promise<number> {
  let n = (await ref.get()).exists ? 1 : 0;
  for (const col of await ref.listCollections()) {
    const docs = await col.listDocuments();
    for (const d of docs) n += await countTree(d);
  }
  return n;
}

/**
 * 시각 원칙: 예시 데이터는 원고 4.4의 시각 그대로 쓰고, 넣을 때 서버 시연 시계를 원고의 "오늘"
 * (2026-11-26 14:30, 또는 MOYEO_DEMO_NOW)로 다시 맞춘다 → 넣은 직후 모든 화면 · 판정이 원고와 같다.
 * `now`를 넘기면(테스트 · 실제 DB) 시계는 건드리지 않고 그 값을 쓴다.
 * 실제 DB 시연(scripts/seed-prod.mjs)은 시연 시계가 없으므로 `shiftDays`로 원고의 날짜를 오늘로 옮긴다.
 *
 * 지우는 범위는 예시 팀(TEAM_ID의 t1 · t2) 하위 문서와 그 팀의 초대 코드뿐이다. 다른 팀 · 사용자 문서는 건드리지 않는다.
 */
export async function runSeed(opts: SeedOptions = {}): Promise<SeedResult> {
  if (opts.now === undefined) restartDemoClock(EXAMPLE_NOW);
  const now = opts.now ?? serverNow();
  const dryRun = opts.dryRun ?? false;
  const realDb = adminDb();
  const writes: Record<string, number> = {};
  const db = countingDb(realDb, writes, dryRun);
  const ctx = makeSeedContext(db, now, opts.shiftDays ?? 0);

  // 1) 예전 예시 데이터 지우기 (팀 하위 문서 전부 + 초대 코드) — 예시 팀 ID 범위만
  let deleted = 0;
  for (const teamId of Object.values(TEAM_ID)) {
    const teamRef = realDb.collection("teams").doc(teamId);
    const invites = await realDb.collection("invites").where("teamId", "==", teamId).get();
    deleted += invites.size + (await countTree(teamRef));
    if (dryRun) continue;
    const batch = realDb.batch();
    invites.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    await realDb.recursiveDelete(teamRef);
  }

  // 2) 계정 → 팀 → 선택 모듈
  const users = dryRun ? SEED_USERS.length : await seedUsers({ passwordless: opts.passwordless ?? false });
  const modules: SeedResult["modules"] = { team: (await seedTeams(ctx)) ?? "done" };
  for (const name of OPTIONAL_SEED_MODULES) modules[name] = (await SEED_MODULES[name].seed(ctx)) ?? "done";
  return { users, modules, writes, deleted };
}
