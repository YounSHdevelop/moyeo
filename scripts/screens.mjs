// 화면 점검용 스크린샷 (에뮬레이터 + dev 서버가 떠 있어야 함). 사용: node scripts/screens.mjs [기본 주소]
// 결과: docs/screens/foundation-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3000";
const OUT = "docs/screens";
const errors = [];

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
const page = await ctx.newPage();
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`[console] ${page.url()} ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`[pageerror] ${page.url()} ${e.message}`));

async function shot(name, opts = {}) {
  await page.waitForTimeout(opts.wait ?? 800);
  await page.screenshot({ path: `${OUT}/foundation-${name}.png`, fullPage: opts.fullPage ?? true });
  console.log("saved", name, page.url());
}

await page.goto(`${BASE}/`);
await shot("01-landing");

await page.goto(`${BASE}/join/WEB3-7KQ2`);
await shot("02-join-loggedout");
await page.goto(`${BASE}/join/ZZZZ-ZZZZ`);
await shot("03-join-notfound");

await page.goto(`${BASE}/teams`);
await page.waitForURL(/\/login/);
await shot("04-login");

// 테스트 계정(나)으로 로그인 → next=/teams 로 돌아온다
await page.getByRole("button", { name: /나 · 프론트/ }).click();
await page.waitForURL(/\/teams$/);
await page.getByRole("link", { name: /웹프 3조/ }).waitFor();
await shot("05-teams");

await page.getByRole("link", { name: /웹프 3조/ }).click();
await page.waitForURL(/\/teams\/t1$/);
await page.getByRole("heading", { name: "웹프 3조 대시보드" }).waitFor();
await shot("06-dashboard");

await page.getByRole("link", { name: "팀 설정" }).click();
await page.waitForURL(/\/settings$/);
await page.getByRole("heading", { name: "팀 설정", level: 1 }).waitFor();
await shot("07-settings-member");

await page.getByRole("link", { name: "역할분담" }).click();
await page.waitForURL(/\/tasks$/);
await shot("08-placeholder", { fullPage: false });

// 이미 팀원인 사람이 초대 링크를 다시 열면
await page.goto(`${BASE}/join/WEB3-7KQ2`);
await page.getByText("이미 웹프 3조의 팀원이에요").waitFor();
await shot("09-join-already");

await page.goto(`${BASE}/teams/new`);
await shot("10-teams-new");
await page.goto(`${BASE}/me`);
await page.getByRole("heading", { name: "참여 중인 팀" }).waitFor();
await shot("11-me");
await page.goto(`${BASE}/teams/no-such-team`);
await page.getByText("찾을 수 없는 화면이에요").waitFor();
await shot("12-team-notfound", { fullPage: false });

// 팀장(민지)으로 다시 로그인해 설정 화면
await page.goto(`${BASE}/me`);
await page.getByRole("button", { name: "로그아웃" }).click();
await page.waitForURL((u) => u.pathname === "/");
await page.goto(`${BASE}/login?next=/teams/t1/settings`);
await page.getByRole("button", { name: /민지 · 팀장/ }).click();
await page.waitForURL(/\/teams\/t1\/settings$/);
await page.getByRole("heading", { name: "팀 정보" }).waitFor();
await shot("13-settings-leader");

// 좁은 화면 (보조)
await page.setViewportSize({ width: 900, height: 900 });
await page.goto(`${BASE}/teams/t1`);
await page.getByRole("heading", { name: "웹프 3조 대시보드" }).waitFor();
await shot("14-dashboard-900", { fullPage: false });
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/teams/t1`);
await page.getByRole("heading", { name: "웹프 3조 대시보드" }).waitFor();
await shot("15-dashboard-390", { fullPage: false });

await browser.close();
if (errors.length) {
  console.log("--- 브라우저 오류 ---");
  for (const e of errors) console.log(e);
}
