// 앱 전체 순회 (통합 점검): 예시 데이터를 넣고 5개 계정으로 모든 화면을 1440×900으로 찍는다.
// 콘솔 오류 · 실패한 요청 · 깨진 내부 링크(사이드바 클릭 + 화면에 보이는 모든 내부 링크)를 모아 출력한다.
//
// 준비: 에뮬레이터(firebase.integ.json: auth 9301 · firestore 8301)와 dev 서버(3301)
//   FIRESTORE_EMULATOR_HOST=127.0.0.1:8301 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9301
//   NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8301 NEXT_PUBLIC_AUTH_EMULATOR_HOST=127.0.0.1:9301
//   MOYEO_DISABLE_RATE_LIMIT=1 npx next dev -p 3301
// 시각: /api/dev/seed가 서버 시계를 원고의 "오늘"(2026-11-26 14:30)로 맞추고, 브라우저는 /api/health로 그 시계를 따른다
//   (그래서 이 스크립트는 브라우저 시계를 따로 고정하지 않는다).
// 사용: node scripts/e2e-tour.mjs [기본 주소]   결과: docs/screens/tour-*.png, 끝에 요약. 문제가 있으면 종료 코드 1
import { mkdirSync } from "node:fs";
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3301";
const OUT = process.env.TOUR_OUT ?? "docs/screens";
mkdirSync(OUT, { recursive: true });

const consoleErrors = [];
const failedRequests = [];
const brokenLinks = [];
const shots = [];
/** 일부러 찾는 없는 주소 (404가 정상) */
const EXPECTED_404 = new Set(["/this-page-does-not-exist", "/teams/t1/no-such-menu"]);

const seed = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
if (!seed.ok) throw new Error(`seed ${seed.status} ${await seed.text()}`);
console.log("seed", JSON.stringify((await seed.json()).data?.modules ?? {}));

const browser = await chromium.launch({ channel: "chrome" });
browser.on("disconnected", () => console.log("브라우저 끊김"));

async function newSession(who) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  const tag = who ?? "손님";
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const text = m.text();
    // 일부러 여는 404 화면의 리소스 404는 오류가 아님
    if (/status of 404/.test(text) && EXPECTED_404.has(new URL(page.url()).pathname)) return;
    consoleErrors.push(`[${tag}] ${new URL(page.url()).pathname} ${text}`);
  });
  page.on("pageerror", (e) => consoleErrors.push(`[${tag}] ${new URL(page.url()).pathname} pageerror: ${e.message}`));
  page.on("requestfailed", (r) => {
    const err = r.failure()?.errorText ?? "";
    // 화면을 옮길 때 끊기는 Firestore 실시간 연결 · 미리 불러오기는 정상
    if (/ERR_ABORTED|NS_BINDING_ABORTED/.test(err)) return;
    failedRequests.push(`[${tag}] ${r.method()} ${r.url()} ${err}`);
  });
  page.on("response", (r) => {
    const url = new URL(r.url());
    if (r.status() < 400) return;
    if (url.origin === new URL(BASE).origin && EXPECTED_404.has(url.pathname)) return;
    failedRequests.push(`[${tag}] ${r.status()} ${r.request().method()} ${r.url()}`);
  });
  return { ctx, page, who: tag };
}

async function login(s, who, next = "/teams") {
  await s.page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await s.page.getByRole("button", { name: new RegExp(`^${who} · `) }).click();
  await s.page.waitForURL((u) => u.pathname === next.split("?")[0], { timeout: 20_000 });
}

/** 화면이 자리 잡을 때까지 (뼈대가 사라지고 네트워크가 잠잠해질 때까지) */
async function settle(page) {
  // Firestore 실시간 연결이 계속 열려 있어 networkidle이 오지 않을 수 있다 → 짧게만 기다린다
  await page.waitForLoadState("networkidle", { timeout: 4_000 }).catch(() => {});
  await page
    .waitForFunction(() => !document.querySelector('[aria-busy="true"], [data-skeleton]'), null, { timeout: 8_000 })
    .catch(() => {});
  await page.waitForTimeout(700);
}

const seenHrefs = new Map(); // href → 처음 본 화면

async function collectLinks(page) {
  const hrefs = await page.$$eval("a[href]", (as) => as.map((a) => a.getAttribute("href") ?? ""));
  for (const h of hrefs) {
    if (!h.startsWith("/") || h.startsWith("//")) continue;
    if (!seenHrefs.has(h)) seenHrefs.set(h, new URL(page.url()).pathname);
  }
}

async function visit(s, path, name, opts = {}) {
  const res = await s.page.goto(`${BASE}${path}`);
  await settle(s.page);
  if (opts.waitFor) await opts.waitFor(s.page).catch((e) => consoleErrors.push(`[${s.who}] ${path} 기다린 요소 없음: ${e.message.split("\n")[0]}`));
  const file = `${OUT}/tour-${name}.png`;
  await s.page.screenshot({ path: file, fullPage: opts.fullPage ?? false });
  shots.push(`${file}  (${s.who} ${path}${res ? ` ${res.status()}` : ""})`);
  console.log("찍음", name);
  await collectLinks(s.page);
}

const h1 = (text) => (page) => page.getByRole("heading", { level: 1, name: text }).first().waitFor({ timeout: 10_000 });

/* ── 1. 로그인 전 ───────────────────────────────────── */
{
  const s = await newSession(null);
  await visit(s, "/", "01-landing", { fullPage: true });
  await visit(s, "/login", "02-login");
  await visit(s, "/join/WEB3-7KQ2", "03-invite", { waitFor: (p) => p.getByText("웹프 3조").first().waitFor({ timeout: 10_000 }) });
  await visit(s, "/privacy", "04-privacy");
  await visit(s, "/this-page-does-not-exist", "05-404");
  await s.ctx.close();
}

/* ── 2. 윤서 (일반 팀원 · 모든 메뉴) ──────────────────────── */
{
  const s = await newSession("윤서");
  await login(s, "윤서", "/teams");
  await visit(s, "/teams", "10-teams", { waitFor: (p) => p.getByRole("link", { name: /웹프 3조/ }).first().waitFor({ timeout: 10_000 }) });
  await visit(s, "/teams/new", "11-team-new");
  await visit(s, "/teams/t1", "12-dashboard", { waitFor: h1("웹프 3조 대시보드"), fullPage: true });
  await visit(s, "/teams/t1/tasks", "13-tasks");
  await visit(s, "/teams/t1/tasks/k7", "14-task-detail");
  await visit(s, "/teams/t1/schedule", "15-schedule", { fullPage: true });
  await visit(s, "/teams/t1/votes", "16-votes");
  await visit(s, "/teams/t1/votes/v4", "17-vote-detail");
  await visit(s, "/teams/t1/meetings", "18-meetings");
  await visit(s, "/teams/t1/meetings/m4", "19-meeting-detail", { fullPage: true });
  await visit(s, "/teams/t1/report", "20-report", { fullPage: true });
  await visit(s, "/teams/t1/report/print", "21-print", { fullPage: true });
  await visit(s, "/teams/t1/settings", "22-settings", { fullPage: true });
  await visit(s, "/me", "23-me", { fullPage: true });
  await visit(s, "/teams/t1/no-such-menu", "24-404-in-app");

  // 사이드바 링크를 실제로 눌러 본다 (모든 메뉴 · 내 계정)
  await s.page.goto(`${BASE}/teams/t1`);
  await settle(s.page);
  const nav = s.page.getByRole("navigation").first();
  const items = await nav.getByRole("link").evaluateAll((as) => as.map((a) => ({ href: a.getAttribute("href"), text: a.textContent?.trim() })));
  for (const it of items) {
    if (!it.href?.startsWith("/")) continue;
    await s.page.goto(`${BASE}/teams/t1`);
    await settle(s.page);
    await s.page.getByRole("navigation").first().locator(`a[href="${it.href}"]`).first().click();
    await s.page.waitForURL((u) => u.pathname === it.href.split("?")[0].split("#")[0], { timeout: 15_000 }).catch(() => {
      brokenLinks.push(`[사이드바 클릭] "${it.text}" ${it.href} → ${s.page.url()}`);
    });
    await settle(s.page);
    const title = await s.page.title();
    if (/찾을 수 없/.test(title)) brokenLinks.push(`[사이드바 클릭] "${it.text}" ${it.href} → 404`);
  }

  // 화면에서 모은 모든 내부 링크를 열어 본다 (나 계정으로)
  for (const [href, from] of seenHrefs) {
    const path = href.split("#")[0];
    if (!path || EXPECTED_404.has(path) || path.startsWith("/api/")) continue;
    const res = await s.page.goto(`${BASE}${path}`).catch(() => null);
    await s.page.waitForLoadState("domcontentloaded").catch(() => {});
    const status = res?.status() ?? 0;
    console.log("링크", status, path);
    const title = await s.page.title().catch(() => "");
    if (status >= 400 || /찾을 수 없/.test(title)) brokenLinks.push(`${href} (${from}에서) → ${status} ${title}`);
  }
  await s.ctx.close();
}

/* ── 3. 사건: 발의자 민지 · 일반 팀원 하은 · 재청자 서준 · 대상자 도윤 ── */
for (const [who, tag] of [
  ["민지", "30-case-proposer"],
  ["서준", "31-case-seconder"],
  ["하은", "32-case-member"],
]) {
  const s = await newSession(who);
  await login(s, who, "/teams/t1/cases/c1");
  await visit(s, "/teams/t1/cases/c1", tag, { waitFor: h1("도윤님에 대한 경고"), fullPage: true });
  if (who === "민지") await visit(s, "/teams/t1", "33-dashboard-leader", { waitFor: h1("웹프 3조 대시보드"), fullPage: true });
  await s.ctx.close();
}
{
  const s = await newSession("도윤");
  await login(s, "도윤", "/teams/t1/cases/c1");
  await visit(s, "/teams/t1/cases/c1", "34-case-target", { waitFor: h1("나에 대한 경고가 진행 중이에요"), fullPage: true });
  await visit(s, "/teams/t1", "35-dashboard-target", { fullPage: true });
  await visit(s, "/me", "36-me-target", { fullPage: true });
  await visit(s, "/me/cases/c1?teamId=t1", "37-my-case", { fullPage: true });
  await s.ctx.close();
}

await browser.close();

const uniq = (a) => [...new Set(a)];
console.log(`\n스크린샷 ${shots.length}장`);
shots.forEach((x) => console.log("  " + x));
console.log(`\n내부 링크 ${seenHrefs.size}개 확인`);
console.log(`\n콘솔 오류 ${uniq(consoleErrors).length}건`);
uniq(consoleErrors).forEach((x) => console.log("  " + x));
console.log(`\n실패한 요청 ${uniq(failedRequests).length}건`);
uniq(failedRequests).forEach((x) => console.log("  " + x));
console.log(`\n깨진 링크 ${uniq(brokenLinks).length}건`);
uniq(brokenLinks).forEach((x) => console.log("  " + x));
process.exit(consoleErrors.length + failedRequests.length + brokenLinks.length > 0 ? 1 : 0);
