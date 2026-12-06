// 사건 · 리포트 화면 스크린샷 + 여러 계정 흐름 확인 (cases 담당).
// 준비: 에뮬레이터(firebase.cases.json: auth 9203 · firestore 8203)와 dev 서버(3203)가 떠 있어야 한다.
//   dev 서버 환경변수: FIRESTORE_EMULATOR_HOST=127.0.0.1:8203 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9203
//     NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8203 NEXT_PUBLIC_AUTH_EMULATOR_HOST=127.0.0.1:9203
//     MOYEO_DEMO_NOW=2026-11-26T14:30 MOYEO_DISABLE_RATE_LIMIT=1
// 사용: node scripts/screens-cases.mjs [기본 주소]   결과: docs/screens/cases-*.png
import { execSync } from "node:child_process";
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3203";
const OUT = "docs/screens";
const errors = [];
const checks = [];

function fixtures(mode) {
  execSync("npx vitest run --config scripts/screens-cases/vitest.config.ts", {
    stdio: "pipe",
    env: { ...process.env, FIXTURE_MODE: mode, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8203", FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9203", GCLOUD_PROJECT: "demo-moyeo" },
  });
  console.log("fixtures", mode);
}
async function seed() {
  const r = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
  if (!r.ok) throw new Error(`seed ${r.status} ${await r.text()}`);
  console.log("seed", JSON.stringify((await r.json()).data?.modules ?? {}));
  fixtures("base");
}
function check(name, cond) {
  checks.push(`${cond ? "OK  " : "FAIL"} ${name}`);
}

const browser = await chromium.launch({ channel: "chrome" });
let ctx;
let page;
/** 새 창(로그인 상태 없음) + 화면 시계 고정 */
async function fresh(kstIso) {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  await ctx.clock.setFixedTime(new Date(`${kstIso}:00+09:00`));
  page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[console] ${page.url()} ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${page.url()} ${e.message}`));
}
async function login(who, next) {
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: new RegExp(`^${who} · `) }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
}
async function shot(name, opts = {}) {
  await page.waitForTimeout(opts.wait ?? 900);
  await page.screenshot({ path: `${OUT}/cases-${name}.png`, fullPage: opts.fullPage ?? true });
  console.log("saved", name, page.url());
}
const caseUrl = "/teams/t1/cases/c1";

await seed();

// ── 1. 소명 기간: 발의자(민지) · 일반 팀원(하은) · 대상자(도윤) ──
await fresh("2026-11-26T14:30");
await login("민지", caseUrl);
await page.getByRole("heading", { name: "도윤님에 대한 경고", level: 1 }).waitFor();
check("발의자: 투표 열기 꺼짐 문구", await page.getByText("11/29 (일) 00:00부터 가능").isVisible().catch(() => false) || (await page.getByText(/00:00부터 가능/).count()) > 0);
check("발의자: 경고 철회 버튼", (await page.getByRole("button", { name: "경고 철회" }).count()) === 1);
check("상태 배지 남은 시간", (await page.getByText(/소명 기간 · 2일 9시간 남음/).count()) > 0);
await shot("01-proposer");

await fresh("2026-11-26T14:30");
await login("하은", caseUrl);
await page.getByRole("heading", { name: "도윤님에 대한 경고", level: 1 }).waitFor();
check("일반 팀원: 안내 문구", (await page.getByText("발의자와 재청자만 다음 단계를 진행할 수 있어요").count()) === 1);
check("일반 팀원: 버튼 없음", (await page.getByRole("button", { name: /경고 철회|투표 열기|종결하기/ }).count()) === 0);
await shot("02-member");

await fresh("2026-11-26T14:30");
await login("도윤", caseUrl);
await page.getByRole("heading", { name: "나에 대한 경고가 진행 중이에요", level: 1 }).waitFor();
await shot("03-target");
await page.getByRole("textbox", { name: "소명" }).fill("알바 일정이 겹쳐 연락이 늦었습니다. 자료 조사는 11/27 (금)까지 올리겠습니다.");
await page.getByRole("button", { name: "소명 저장" }).click();
await page.getByText("소명을 저장했어요.").waitFor();
await shot("04-target-saved", { fullPage: false });

// 다른 계정(민지)에서 소명이 보이는가 + 리포트 · 인쇄
await fresh("2026-11-26T14:30");
await login("민지", caseUrl);
await page.getByText("알바 일정이 겹쳐 연락이 늦었습니다.", { exact: false }).first().waitFor();
check("민지 화면에 도윤 소명 표시", true);
await page.goto(`${BASE}/teams/t1/report`);
await page.getByRole("heading", { name: "팀원별 기록" }).waitFor();
await page.getByText("도윤 ·", { exact: false }).first().waitFor({ timeout: 2000 }).catch(() => undefined);
await page.getByRole("button", { name: /^도윤/ }).click();
await page.getByRole("button", { name: /^윤서/ }).click();
await page.waitForTimeout(1500);
check("리포트 도윤 행 0 / 1", (await page.locator("tr", { hasText: "도윤" }).first().innerText()).includes("0 / 1"));
await shot("05-report");
await page.goto(`${BASE}/teams/t1/report/print`);
await page.getByRole("heading", { name: /팀 활동 기록/ }).waitFor();
await page.getByLabel("학번").fill("20240000");
await page.getByLabel("이름").fill("홍길동");
await page.getByLabel("이름").blur();
await shot("06-print-screen");
await page.emulateMedia({ media: "print" });
await shot("07-print-media");
check("인쇄 시 사이드바 숨김", !(await page.getByRole("navigation").first().isVisible().catch(() => false)));
await page.pdf({ path: `${OUT}/cases-print.pdf`, format: "A4", printBackground: true }).catch((e) => errors.push(`[pdf] ${e.message}`));
await page.emulateMedia({ media: "screen" });
await page.reload();
await page.getByRole("heading", { name: /팀 활동 기록/ }).waitFor();
check("새로고침하면 학번 사라짐", (await page.getByLabel("학번").inputValue()) === "");

// ── 2. 추방 투표 중 (나 = 아직 투표 안 함) ──
fixtures("voting");
await fresh("2026-11-30T14:30");
await login("윤서", caseUrl);
await page.getByRole("heading", { name: "추방 투표 진행 중" }).waitFor();
await shot("08-voting");

// ── 3. 가결 → 도윤은 팀에서 제외, /me에서 자기 기록 ──
fixtures("passed");
await fresh("2026-12-01T10:00");
await login("도윤", "/me");
await page.getByRole("heading", { name: "나에 대한 경고 기록" }).waitFor();
await shot("09-me-list", { fullPage: false });
await page.getByRole("link", { name: /웹프 3조 ·/ }).click();
await page.getByRole("heading", { name: "나에 대한 경고 기록", level: 1 }).waitFor();
await shot("10-me-record");
await page.goto(`${BASE}${caseUrl}`);
await page.waitForTimeout(2500);
check("제외된 도윤은 팀 사건 화면 못 봄", (await page.getByText("찾을 수 없는 화면이에요").count()) > 0);

// ── 4. 화면에서 경고 올리기(민지) → 재청(서준) → 철회(민지) ──
await seed();
fixtures("nocase");
await fresh("2026-11-26T14:30");
await login("민지", "/teams/t1/report");
await page.getByRole("heading", { name: "팀원별 기록" }).waitFor();
await page.waitForTimeout(1200);
await page.getByRole("button", { name: /^윤서/ }).click();
await page.getByText("경고를 올릴 수 있는 기록이 없어요", { exact: false }).waitFor();
check("근거 없는 사람: 꺼진 이유 문구", true);
await page.getByRole("button", { name: /^도윤/ }).click();
await page.getByRole("button", { name: "도윤님에게 경고 올리기" }).click();
await page.getByRole("dialog").waitFor();
await page.getByLabel("사유").fill("짧은 사유");
await page.getByRole("button", { name: "경고 올리기", exact: true }).click();
check("사유 20자 미만 안내", (await page.getByText(/20자 이상이에요/).count()) > 0);
await page.getByLabel("사유").fill("맡은 자료 조사가 기한을 넘겼고, 단톡 연락에도 이틀째 답이 없어요.");
await shot("11-propose-dialog", { fullPage: false });
await page.getByRole("button", { name: "경고 올리기", exact: true }).click();
await page.waitForURL(/\/cases\/(?!c1)[^/]+$/);
const newCase = new URL(page.url()).pathname;
await page.getByText("발의자 · 대상자가 아닌 팀원 1명이", { exact: false }).first().waitFor();
await shot("12-proposed");

await fresh("2026-11-26T15:00");
await login("서준", newCase);
await page.getByRole("button", { name: "동의(재청)하기" }).click();
await page.getByRole("button", { name: "동의하기" }).click();
await page.getByText("동의했어요. 소명 기간이 시작됐어요.").waitFor();
await page.waitForTimeout(1200);
check("재청 뒤 소명 기간", (await page.getByText(/소명 기간 ·/).count()) > 0);
await shot("13-seconded");

await fresh("2026-11-26T15:10");
await login("민지", newCase);
await page.getByRole("button", { name: "경고 철회" }).click();
await page.getByRole("button", { name: "철회하기" }).click();
await page.getByText("경고를 철회했어요.").waitFor();
await page.waitForTimeout(1200);
await shot("14-withdrawn");

await browser.close();
console.log("--- 확인 ---");
for (const c of checks) console.log(c);
if (errors.length) {
  console.log("--- 브라우저 오류 ---");
  for (const e of errors) console.log(e);
}
