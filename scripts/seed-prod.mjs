// 실제 Firebase 프로젝트에 시연용 예시 팀(t1 "웹프 3조" · t2 "DB 2조")을 넣고, t1에 교수님용 초대 링크를 건다.
//
//   node scripts/seed-prod.mjs --dry-run   # 쓸 문서 수 · 지울 예전 예시 문서 수만 보기
//   node scripts/seed-prod.mjs             # 실제로 넣기 (시드 계정은 이름만 — 이미 있는 이메일 · 비밀번호는 그대로)
//   node scripts/seed-prod.mjs --with-passwords   # 위 + 시드 계정 5개에 이메일(@test.dev) · 비밀번호 moyeo1234
//   node scripts/seed-prod.mjs --users-only       # 팀 데이터는 건드리지 않고 시드 계정(Auth u-*)의 이메일 · 비밀번호 · 이름만 맞추기
//
// - 배포 사이트의 "시연용 계정" 버튼(NEXT_PUBLIC_DEMO_LOGIN=true)은 이메일/비밀번호 로그인이라
//   Firebase Auth에서 이메일/비밀번호 제공업체가 켜져 있고 시드 계정에 비밀번호가 있어야 한다.
//
// - 서비스 계정은 .env.vercel.local 의 FIREBASE_SERVICE_ACCOUNT_B64 (값은 출력하지 않는다).
//   에뮬레이터 환경 변수는 지우고 시작한다(.env.local 값이 끼어들지 않게).
// - 시각: 실제 환경엔 시연 시계가 없으므로 원고의 날짜를 하루 단위로 옮겨 원고의 "오늘 14:30"이
//   지금 직전의 같은 시각이 되게 한다 (src/server/seed/context.ts shiftDaysFor).
// - 지우고 다시 쓰는 범위: teams/t1 · teams/t2 와 그 하위 문서, 두 팀의 초대 코드, users/u-* · Auth u-* 뿐.
// - TS 모듈은 Vite(설치돼 있음)의 SSR 로더로 읽는다 (@/ 경로 · server-only 처리는 vitest 설정과 같다).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DRY_RUN = process.argv.includes("--dry-run");
const USERS_ONLY = process.argv.includes("--users-only");
const WITH_PASSWORDS = USERS_ONLY || process.argv.includes("--with-passwords");
const PROJECT_ID = "moyeo-2895c";
const SITE = "https://moyeo-theta.vercel.app";
const KST = 9 * 60 * 60 * 1000;
/** 교수님용 초대 만료: 2027-02-28 23:59:59.999 (한국 시간) */
const INVITE_EXPIRES_AT = Date.UTC(2027, 1, 28, 23, 59, 59, 999) - KST;

// ── 환경 변수: 에뮬레이터 값 제거 → 실제 프로젝트 값만 ───────────────
for (const key of ["FIRESTORE_EMULATOR_HOST", "FIREBASE_AUTH_EMULATOR_HOST", "FIREBASE_STORAGE_EMULATOR_HOST", "MOYEO_DEMO_NOW"]) delete process.env[key];
const envFile = path.join(root, ".env.vercel.local");
if (!fs.existsSync(envFile)) throw new Error(".env.vercel.local이 없어요 (vercel env pull로 받으세요)");
for (const line of fs.readFileSync(envFile, "utf8").split(/\r?\n/)) {
  const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
  if (!m) continue;
  const [, key, raw] = m;
  if (!["FIREBASE_SERVICE_ACCOUNT_B64", "NEXT_PUBLIC_FIREBASE_PROJECT_ID"].includes(key)) continue;
  process.env[key] = raw.replace(/^"(.*)"$/, "$1").replace(/\\n$/, "").trim();
}
process.env.NEXT_PUBLIC_USE_EMULATORS = "false";
if (!process.env.FIREBASE_SERVICE_ACCOUNT_B64) throw new Error("FIREBASE_SERVICE_ACCOUNT_B64가 없어요");
const account = JSON.parse(Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_B64, "base64").toString("utf8"));
if (account.project_id !== PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== PROJECT_ID) {
  throw new Error(`프로젝트가 ${PROJECT_ID}가 아니에요 — 멈춰요`);
}

// ── TS 모듈 읽기 (Vite SSR) ─────────────────────────────────────
const { createServer } = await import("vite");
const vite = await createServer({
  configFile: false,
  root,
  logLevel: "error",
  envDir: path.join(root, "scripts", ".no-env"), // .env* 를 읽지 않게 (없는 폴더)
  server: { middlewareMode: true, hmr: false, watch: null },
  appType: "custom",
  resolve: {
    alias: {
      "@": path.join(root, "src"),
      "server-only": path.join(root, "tests", "stubs", "server-only.ts"),
    },
  },
});

try {
  const prod = await vite.ssrLoadModule("/src/server/seed/prod.ts");
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("에뮬레이터 주소가 남아 있어요");

  if (USERS_ONLY) {
    // 팀 · 초대 · users 문서는 읽지도 쓰지도 않는다. Auth u-* 만 updateUser (없으면 만든다)
    if (DRY_RUN) console.log("[미리 보기] 시드 계정 5개의 이메일 · 비밀번호 · 이름을 맞출 예정이에요.");
    else console.log(`시드 계정(Auth, 이메일 · 비밀번호 · 이름): ${await prod.seedUsers({ passwordless: false })}명`);
    await vite.close();
    process.exit(0);
  }

  const now = Date.now();
  const shiftDays = prod.shiftDaysFor(now);
  const exampleToday = new Date(prod.EXAMPLE_NOW + shiftDays * 86_400_000 + KST).toISOString().slice(0, 16).replace("T", " ");
  console.log(`[${DRY_RUN ? "미리 보기" : "실행"}] 프로젝트 ${PROJECT_ID} · 원고 날짜 +${shiftDays}일 → 원고의 "오늘 14:30" = ${exampleToday} (한국 시간)`);

  await prod.assertSeedSlotsFree();
  const before = await prod.snapshotOtherTeams();
  console.log(`예시가 아닌 팀(건드리지 않음): ${Object.keys(before).length}개`);

  const keepCode = await prod.currentDemoInvite(prod.TEAM_ID.web3, INVITE_EXPIRES_AT);
  const result = await prod.runSeed({ now, shiftDays, passwordless: !WITH_PASSWORDS, dryRun: DRY_RUN });
  const total = Object.values(result.writes).reduce((a, b) => a + b, 0);
  console.log(`지울 예전 예시 문서: ${result.deleted}개`);
  console.log(`쓸 문서: ${total}개`, result.writes);
  console.log(`시드 계정(Auth, ${WITH_PASSWORDS ? "이메일 · 비밀번호 · 이름" : "이름만"}): ${result.users}명`);

  if (DRY_RUN) {
    console.log("미리 보기라 아무것도 쓰지 않았어요.");
  } else {
    const code = await prod.setDemoInvite(prod.TEAM_ID.web3, INVITE_EXPIRES_AT, keepCode);
    const after = await prod.snapshotOtherTeams();
    const same = JSON.stringify(before) === JSON.stringify(after);
    for (const id of Object.values(prod.TEAM_ID)) console.log(`teams/${id}:`, await prod.summarizeTeam(id));
    console.log(`예시가 아닌 팀: 전 ${Object.keys(before).length}개 → 후 ${Object.keys(after).length}개, 수정 시각까지 ${same ? "그대로" : "달라짐!"}`);
    console.log(`초대 링크(만료 2027-02-28): ${SITE}/join/${code}`);
    if (!same) process.exitCode = 1;
  }
} finally {
  await vite.close();
}
