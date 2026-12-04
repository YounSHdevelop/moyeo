// 역할분담 · 회의록 화면 점검 스크린샷 (에뮬레이터 + dev 서버 + 예시 데이터 필요)
// 사용: node scripts/screens-tasks.mjs [기본 주소]   결과: docs/screens/tasks-*.png
// 브라우저 시계를 원고의 "오늘"(2026-11-26 (목) 14:30 KST)로 고정해 원고 4.4와 같은 D-day · 배지가 보이게 한다.
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3201";
const OUT = "docs/screens";
const errors = [];

const browser = await chromium.launch({ channel: "chrome" });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
const page = await ctx.newPage();
await page.clock.setFixedTime(new Date("2026-11-26T14:30:00+09:00"));
page.on("console", (m) => {
  if (m.type() === "error") errors.push(`[console] ${page.url()} ${m.text()}`);
});
page.on("pageerror", (e) => errors.push(`[pageerror] ${page.url()} ${e.message}`));

async function shot(name, opts = {}) {
  await page.waitForTimeout(opts.wait ?? 700);
  await page.screenshot({ path: `${OUT}/tasks-${name}.png`, fullPage: opts.fullPage ?? false });
  console.log("saved", name, page.url());
}

async function login(button, next) {
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: button }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
}

await login(/나 · 프론트/, "/teams/t1/tasks");
await page.getByRole("heading", { name: "역할분담", level: 1 }).waitFor();
await page.getByText("발표 자료 디자인").first().waitFor();
await shot("01-board");

await page.getByRole("link", { name: "발표 자료 디자인" }).click();
await page.waitForURL(/\/tasks\/k7/);
await page.getByRole("heading", { name: "발표 자료 디자인", level: 2 }).waitFor();
await page.getByText("둘 다 반영할게요!").waitFor();
await shot("02-detail-k7");
await page.getByText(/^기록 \d+건$/).click();
await page.getByRole("complementary", { name: "할 일 상세" }).evaluate((el) => el.scrollTo(0, el.scrollHeight));
await shot("03-detail-k7-history");

// 카드 메뉴 (드래그 대안)
await page.getByRole("button", { name: '"발표 대본 초안" 메뉴' }).click();
await shot("04-card-menu");
await page.keyboard.press("Escape");

// 검색 · 필터
await page.goto(`${BASE}/teams/t1/tasks?q=${encodeURIComponent("대본")}`);
await page.getByText("발표 대본 초안").first().waitFor();
await shot("05-search");
await page.goto(`${BASE}/teams/t1/tasks?q=${encodeURIComponent("영상")}`);
await page.getByText("'영상'에 맞는 할 일이 없어요").waitFor();
await shot("06-search-empty");
await page.goto(`${BASE}/teams/t1/tasks?assignee=me`);
await page.getByText("로그인 화면 구현").first().waitFor();
await shot("07-filter-me");

// 할 일 추가: 빈 제목 오류 → 과거 마감 확인
await page.goto(`${BASE}/teams/t1/tasks`);
await page.getByRole("button", { name: "할 일 추가" }).first().click();
await page.getByRole("dialog").waitFor();
await page.getByRole("button", { name: "만들기" }).click();
await shot("08-create-error");
await page.getByLabel("제목").fill("회의록 정리");
await page.getByLabel(/마감/).fill("2026-11-20");
await page.getByRole("button", { name: "만들기" }).click();
await page.getByText("이미 지난 날짜예요. 그래도 저장할까요?").waitFor();
await shot("09-create-pastdue");
await page.keyboard.press("Escape");

// 완료 열 더 보기 + 보관함
await page.getByRole("button", { name: /외 3개 더 보기/ }).click();
await shot("10-done-expanded", { fullPage: true });
await page.getByRole("button", { name: /보관함/ }).click();
await shot("11-archive-empty");
await page.keyboard.press("Escape");

// 사건 근거 카드 (k6)
await page.goto(`${BASE}/teams/t1/tasks/k6`);
await page.getByText("경고 사건의 근거가 된 카드예요").waitFor();
await shot("12-detail-caselock");

// 없는 카드
await page.goto(`${BASE}/teams/t1/tasks/nope`);
await page.getByText("지워졌거나 없는 할 일이에요").waitFor();
await shot("13-detail-notfound");

// 회의록
await page.goto(`${BASE}/teams/t1/meetings/m4`);
await page.getByRole("heading", { name: "4차 회의 · 중간 점검" }).waitFor();
await shot("20-meeting-m4");
await shot("21-meeting-m4-full", { fullPage: true });
await page.goto(`${BASE}/teams/t1/meetings`);
await page.getByText("왼쪽에서 회의를 고르면 회의록이 보여요").waitFor();
await shot("22-meetings-index");
await page.getByRole("button", { name: "회의 추가" }).click();
await page.getByRole("dialog").waitFor();
await shot("23-meeting-create");
await page.keyboard.press("Escape");

// 도윤 계정: 수락 대기 카드
await page.goto(`${BASE}/me`);
await page.getByRole("button", { name: "로그아웃" }).click();
await page.waitForURL((u) => u.pathname === "/");
await login(/도윤/, "/teams/t1/tasks/k1");
await page.getByRole("button", { name: "수락", exact: true }).waitFor();
await shot("30-doyun-pending");

// 좁은 화면 (보조)
await page.setViewportSize({ width: 900, height: 900 });
await page.goto(`${BASE}/teams/t1/tasks/k7`);
await page.getByRole("heading", { name: "발표 자료 디자인", level: 2 }).waitFor();
await shot("40-narrow-900");
await page.setViewportSize({ width: 390, height: 844 });
await page.goto(`${BASE}/teams/t1/tasks`);
await page.getByRole("heading", { name: "역할분담", level: 1 }).waitFor();
await shot("41-narrow-390");
await page.goto(`${BASE}/teams/t1/meetings/m4`);
await page.getByRole("heading", { name: "4차 회의 · 중간 점검" }).waitFor();
await shot("42-meeting-390");

await browser.close();
if (errors.length) {
  console.log("--- 브라우저 오류 ---");
  for (const e of errors) console.log(e);
}
