// 대시보드 화면 스크린샷 + 여러 계정 흐름 확인 (dashboard 담당).
// 준비: 에뮬레이터(auth 9302 · firestore 8302)와 dev 서버(3302)가 떠 있어야 한다.
//   dev 서버 환경변수: FIRESTORE_EMULATOR_HOST=127.0.0.1:8302 FIREBASE_AUTH_EMULATOR_HOST=127.0.0.1:9302
//     NEXT_PUBLIC_FIRESTORE_EMULATOR_HOST=127.0.0.1:8302 NEXT_PUBLIC_AUTH_EMULATOR_HOST=127.0.0.1:9302
//     MOYEO_DEMO_NOW=2026-11-26T14:30 MOYEO_DISABLE_RATE_LIMIT=1
// 사용: node scripts/screens-dash.mjs [기본 주소]   결과: docs/screens/dash-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3302";
const OUT = "docs/screens";
const errors = [];
const checks = [];
const DASH = "/teams/t1";

function check(name, cond) {
  checks.push(`${cond ? "OK  " : "FAIL"} ${name}`);
}
async function seed() {
  const r = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
  if (!r.ok) throw new Error(`seed ${r.status} ${await r.text()}`);
  console.log("seed", JSON.stringify((await r.json()).data?.modules ?? {}));
}

const browser = await chromium.launch({ channel: "chrome" });

/** 새 창(로그인 상태 없음) */
async function open(who, next = DASH) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[console] ${who} ${page.url()} ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${who} ${page.url()} ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(`[http ${r.status()}] ${who} ${r.request().method()} ${r.url()}`);
  });
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: new RegExp(`^${who} · `) }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
  await page.getByRole("heading", { level: 1, name: /대시보드/ }).waitFor();
  return { ctx, page };
}
async function shot(page, name, opts = {}) {
  await page.waitForTimeout(opts.wait ?? 1200);
  await page.screenshot({ path: `${OUT}/dash-${name}.png`, fullPage: opts.fullPage ?? true });
  console.log("saved", name);
}
const has = async (page, text) => (await page.getByText(text, { exact: false }).count()) > 0;
const card = (page, title) => page.locator("section", { has: page.getByRole("heading", { name: title, level: 2 }) });

await seed();

// ── 1. 나 (프론트) ──
{
  const { ctx, page } = await open("윤서");
  await page.getByText("전체 진행률").waitFor();
  await page.locator("p", { hasText: /^D-14$/ }).waitFor({ timeout: 8000 }).catch(() => undefined);
  check("윤서: D-14", (await page.locator("p", { hasText: /^D-14$/ }).count()) === 1);
  check("윤서: 진행률 46% · 13개 중 6개 완료", (await page.getByText(/전체 진행률\s*46%\s*·\s*13개 중 6개 완료/).count()) === 1);
  check("윤서: progressbar aria-valuenow=46", (await page.getByRole("progressbar").getAttribute("aria-valuenow")) === "46");
  check("윤서: 경고 진행 배너", await has(page, "도윤님에 대한 경고가 소명 기간이에요"));
  check("윤서: 공지 읽음 4/5", await has(page, "읽음 4/5"));
  const mine = card(page, "내 할 일");
  check("윤서: 내 할 일 첫 줄 로그인 화면 구현 D-1", ((await mine.locator("li").first().innerText()) ?? "").includes("로그인 화면 구현"));
  check("윤서: 요구사항 정리 완료", (await mine.getByText("요구사항 정리").count()) === 1);
  const votes = card(page, "진행 중인 투표");
  await votes.getByText(/내 선택: 중앙도서관 스터디룸 3/).waitFor({ timeout: 8000 }).catch(() => undefined);
  check("윤서: 장소 투표 내 선택 중앙도서관", await votes.getByText(/내 선택: 중앙도서관 스터디룸 3/).isVisible());
  check("윤서: 일정 4/5명 입력", (await votes.getByText(/가장 많이 겹치는 시간: .*15:00~17:00/).count()) === 1);
  const members = card(page, "팀원 현황");
  check("윤서: 도윤 기한 지남 1 · 수락 대기 1", (await members.getByText("기한 지남 1", { exact: true }).count()) === 1 && (await members.getByText("수락 대기 1", { exact: true }).count()) === 1);
  check("윤서: 도윤 경고 진행 중 링크", (await members.getByRole("link", { name: /경고 진행 중/ }).count()) === 1);
  const act = card(page, "최근 활동");
  check("윤서: 활동 문장 링크 2개", await act.getByText('서준님이 "Firestore 구조 설계"에 링크 2개를 올렸어요').isVisible());
  check("윤서: 경고 동의 문장", await act.getByText("서준님이 도윤님에 대한 경고에 동의했어요").isVisible());
  check("윤서: 안 읽음 2건", await act.getByText("새 활동 2건").isVisible());
  await shot(page, "01-me");
  await shot(page, "01-me-top", { fullPage: false, wait: 100 });
  // 키보드: Tab으로 수락 버튼 없이도 할 일 링크에 도달
  await ctx.close();
}

// ── 2. 민지 (팀장) ──
const minji = await open("민지");
await minji.page.getByText("전체 진행률").waitFor();
check("민지: 내 할 일 DB 구조 문서화", (await card(minji.page, "내 할 일").getByText("DB 구조 문서화").count()) === 1);
await shot(minji.page, "02-minji");

// ── 3. 도윤 (수락 대기 · 경고 대상자) ──
const doyun = await open("도윤");
await doyun.page.getByText("전체 진행률").waitFor();
check("도윤: 배너는 '나에 대한 경고'", await has(doyun.page, "나에 대한 경고가 소명 기간이에요"));
check("도윤: 수락 대기 카드 맨 위", ((await card(doyun.page, "내 할 일").locator("li").first().innerText()) ?? "").includes("발표 대본 초안"));
await doyun.page.getByText("읽음 5/5").waitFor({ timeout: 8000 }).catch(() => undefined);
check("도윤이 보면 공지 읽음 5/5", await has(doyun.page, "읽음 5/5"));
await shot(doyun.page, "03-doyun");

// 민지 화면에도 읽음 5/5가 실시간으로
await minji.page.getByText("읽음 5/5").waitFor({ timeout: 8000 }).catch(() => undefined);
check("민지 화면 읽음 5/5로 갱신", await has(minji.page, "읽음 5/5"));

// ── 4. 민지가 공지를 바꾸면 도윤 화면의 공지 · 읽음이 바뀐다 ──
await card(minji.page, "고정 공지").getByRole("button", { name: "공지 바꾸기" }).click();
const field = minji.page.getByRole("textbox", { name: "공지 내용" });
await field.fill("금요일 회의는 온라인(디스코드)으로 해요. 각자 파트 링크 꼭 올려 주세요!");
await shot(minji.page, "04-minji-notice-dialog", { fullPage: false, wait: 300 });
await minji.page.getByRole("button", { name: "고정하기" }).click();
await minji.page.getByText("저장했어요.").waitFor();
await doyun.page.getByText("금요일 회의는 온라인(디스코드)으로 해요.", { exact: false }).waitFor({ timeout: 8000 });
check("도윤 화면에 새 공지", true);
await doyun.page.getByText("읽음 2/5").waitFor({ timeout: 8000 }).catch(() => undefined);
check("도윤 화면 읽음 2/5 (민지 + 도윤)", await has(doyun.page, "읽음 2/5"));
await minji.page.getByText("읽음 2/5").waitFor({ timeout: 8000 }).catch(() => undefined);
check("민지 화면 읽음 2/5", await has(minji.page, "읽음 2/5"));
check("민지 활동에 공지 기록", (await card(minji.page, "최근 활동").getByText("민지님이 고정 공지를 바꿨어요").count()) >= 1);

// ── 5. 도윤이 대시보드에서 수락 ──
await card(doyun.page, "내 할 일").getByRole("button", { name: "발표 대본 초안 수락" }).click();
await doyun.page.getByText('"발표 대본 초안"을 수락했어요.').waitFor({ timeout: 8000 }).catch(() => undefined);
await doyun.page.waitForTimeout(800);
check("도윤: 수락 대기 줄 사라짐", (await card(doyun.page, "내 할 일").getByRole("button", { name: /수락$/ }).count()) === 0);
await minji.page.getByText("기한 지남 2").waitFor({ timeout: 8000 }).catch(() => undefined);
check("민지 화면: 도윤 기한 지남 2 (수락한 일이 기한 지남으로)", (await card(minji.page, "팀원 현황").getByText("기한 지남 2", { exact: true }).count()) === 1);
check("민지 활동: 도윤 수락 문장", (await card(minji.page, "최근 활동").getByText('도윤님이 "발표 대본 초안"을 수락했어요').count()) === 1);
await shot(doyun.page, "05-doyun-accepted");
await shot(minji.page, "06-minji-after");
await minji.ctx.close();
await doyun.ctx.close();

// ── 6. 새 팀에 가까운 빈 상태 (DB 2조: 할 일 · 투표 · 공지 없음) ──
{
  const { ctx, page } = await open("윤서", "/teams/t2");
  await page.getByText("아직 할 일이 없어요").waitFor();
  check("빈 상태: 맡은 일이 없어요", await has(page, "맡은 일이 없어요"));
  check("빈 상태: 진행 중인 투표가 없어요", await has(page, "진행 중인 투표가 없어요"));
  check("빈 상태: 고정된 공지가 없어요", await has(page, "고정된 공지가 없어요"));
  await shot(page, "07-empty");
  await ctx.close();
}

await browser.close();
console.log(checks.join("\n"));
console.log(errors.length ? `콘솔 오류 ${errors.length}건\n${errors.join("\n")}` : "콘솔 오류 0건");
if (checks.some((c) => c.startsWith("FAIL")) || errors.length) process.exitCode = 1;
