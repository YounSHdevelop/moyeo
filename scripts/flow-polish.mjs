// UI/UX 다듬기(fix/ux-polish) 화면 점검 (Chrome 1440×900): 주요 화면을 찍어 docs/screens/polish-*.png로 저장하고
// 초대 가입 흐름(로그아웃 → 이름 입력 → 로그인 → 이름 유지)을 실제로 돌린다.
// 사용: node scripts/flow-polish.mjs [기본 주소]   (dev 서버 + 에뮬레이터. 시작할 때 시드를 다시 넣는다)
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3000";
const OUT = "docs/screens";
const errors = [];
const check = (ok, msg) => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) process.exitCode = 1;
};

const seed = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
if (!seed.ok) throw new Error(`seed ${seed.status}`);

const browser = await chromium.launch({ channel: "chrome" });
async function context() {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  return page;
}
async function login(page, name, path) {
  await page.goto(`${BASE}/login?next=${encodeURIComponent(path)}`);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.pathname === path, { timeout: 20000 });
  await page.waitForLoadState("networkidle").catch(() => {});
}
const shot = async (page, name, fullPage = false) => {
  await page.waitForTimeout(800);
  await page.screenshot({ path: `${OUT}/polish-${name}.png`, fullPage });
};

/* 1) 랜딩 · 로그인 (로그아웃) */
{
  const page = await context();
  await page.goto(BASE);
  await shot(page, "01-landing", true);
  await page.goto(`${BASE}/login`);
  await shot(page, "02-login");
  await page.context().close();
}

/* 2) 민지: 대시보드 · 역할분담 + 패널 · 일정 · 투표 만들기 · 회의 · 경고 · 리포트 · 인쇄 */
{
  const page = await context();
  await login(page, "민지", "/teams/t1");
  await shot(page, "04-dashboard", true);
  check((await page.getByText("시작하기").count()) === 0, "시드 팀 대시보드에는 시작하기 카드가 없다");
  await page.goto(`${BASE}/teams/t1/tasks`);
  await shot(page, "05-tasks");
  await page.goto(`${BASE}/teams/t1/tasks/k6`);
  await shot(page, "06-task-panel");
  await page.goto(`${BASE}/teams/t1/schedule`);
  await shot(page, "07-schedule");
  await page.goto(`${BASE}/teams/t1/votes?new=agenda`);
  await shot(page, "08-vote-create");
  await page.goto(`${BASE}/teams/t1/meetings/m3`);
  await shot(page, "09-meeting");
  await page.goto(`${BASE}/teams/t1/cases/c1`);
  await shot(page, "10-case", true);
  await page.goto(`${BASE}/teams/t1/report`);
  await shot(page, "11-report", true);
  await page.goto(`${BASE}/teams/t1/report/print`);
  await shot(page, "12-print", true);
  await page.context().close();
}

/* 3) 하은: 새 팀 만들기 → 직후 화면 → 빈 대시보드 */
let inviteUrl = null;
{
  const page = await context();
  await login(page, "하은", "/teams");
  await page.goto(`${BASE}/teams/new`);
  await page.getByLabel("팀 이름").fill("점검 1조");
  await page.getByLabel("내 이름").fill("하은");
  await page.getByRole("button", { name: "팀 만들기" }).click();
  await page.getByRole("button", { name: "초대 링크 복사" }).waitFor();
  await shot(page, "03a-team-created");
  inviteUrl = await page.evaluate(() => [...document.querySelectorAll("span, input, code, a, p")].map((e) => e.value || e.textContent || "").find((t) => /\/join\/[A-Z0-9-]+/.test(t)) ?? null);
  await page.getByRole("link", { name: "팀으로 가기" }).click();
  await page.waitForURL(/\/teams\/[^/]+$/);
  await page.waitForLoadState("networkidle").catch(() => {});
  await shot(page, "03b-dashboard-empty", true);
  check((await page.getByText("시작하기").count()) > 0, "새 팀 대시보드에 시작하기 카드가 보인다");
  await page.context().close();
}

/* 4) 초대 가입: 로그아웃 상태에서 이름 입력 → 시연용 계정 로그인 → 이름 유지 */
{
  const code = inviteUrl?.match(/\/join\/([A-Z0-9-]+)/)?.[1];
  check(Boolean(code), `초대 코드 찾음 (${code})`);
  if (code) {
    const page = await context();
    await page.goto(`${BASE}/join/${code}`);
    const name = page.getByLabel("이름");
    await name.fill("도윤이");
    await shot(page, "13a-join-loggedout");
    await page.getByRole("link", { name: /로그인/ }).first().click();
    await page.getByRole("button", { name: /도윤/ }).click();
    await page.waitForURL((u) => u.pathname === `/join/${code}`, { timeout: 20000 });
    await page.waitForTimeout(1200);
    const kept = await page.getByLabel("이름").inputValue();
    await shot(page, "13b-join-after-login");
    check(kept === "도윤이", `로그인 뒤 이름 유지 (${kept})`);
    await page.context().close();
  }
}

await browser.close();
check(errors.length === 0, `페이지 오류 ${errors.length}개 ${errors.slice(0, 3).join(" | ")}`);
