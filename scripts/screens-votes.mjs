// 투표 · 일정 화면 스크린샷 + 두 계정 흐름 점검 (에뮬레이터 + dev 서버 + /api/dev/seed 후).
// 사용: node scripts/screens-votes.mjs [기본 주소]   결과: docs/screens/votes-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3000";
const OUT = "docs/screens";
const errors = [];
const browser = await chromium.launch({ channel: "chrome" });

async function login(name, next) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR" });
  const page = await ctx.newPage();
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(`[console:${name}] ${page.url()} ${m.text()}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror:${name}] ${page.url()} ${e.message}`));
  await page.goto(`${BASE}/login?next=${encodeURIComponent(next)}`);
  await page.getByRole("button", { name: new RegExp(`^${name} ·`) }).click();
  await page.waitForURL((u) => u.pathname === next.split("?")[0]);
  return page;
}

async function shot(page, name, opts = {}) {
  await page.waitForTimeout(opts.wait ?? 900);
  await page.screenshot({ path: `${OUT}/votes-${name}.png`, fullPage: opts.fullPage ?? false });
  console.log("saved", name, page.url());
}

const me = await login("윤서", "/teams/t1/votes/v6");
await me.getByRole("heading", { name: "이번 주 회의 어디서 할까?", level: 2 }).waitFor();
await shot(me, "01-open-place");

await me.goto(`${BASE}/teams/t1/votes/v4?tab=closed`);
await me.getByText("동점이라 결선 투표가 열렸어요").waitFor();
await shot(me, "02-closed-runoff", { fullPage: true });

await me.goto(`${BASE}/teams/t1/votes/v1?tab=closed`);
await me.getByRole("heading", { name: /프로젝트 주제/, level: 2 }).waitFor();
await shot(me, "03-closed-decided");

await me.goto(`${BASE}/teams/t1/votes?new=place`);
await me.getByRole("heading", { name: "투표 만들기" }).waitFor();
await shot(me, "04-new-place", { fullPage: true });
await me.getByRole("button", { name: "투표 열기" }).click();
await shot(me, "05-new-errors", { fullPage: true, wait: 400 });

// 새 안건 투표를 실제로 열어 본다
await me.goto(`${BASE}/teams/t1/votes?new=agenda`);
await me.getByLabel("제목").fill("시연 영상은 누가 녹화할까?");
await me.getByLabel("선택지 1").fill("민지");
await me.getByLabel("선택지 2").fill("서준");
await me.getByRole("button", { name: "투표 열기" }).click();
await me.waitForURL(/\/votes\/[^/?]+$/);
await me.getByRole("heading", { name: "시연 영상은 누가 녹화할까?", level: 2 }).waitFor();
await shot(me, "06-created-agenda");

// 일정: 겹쳐 보기 → 칠하기(키보드) → 확정 창
await me.goto(`${BASE}/teams/t1/schedule`);
await me.getByRole("grid").waitFor();
await shot(me, "07-schedule-overlap", { fullPage: true });
await me.getByRole("button", { name: "내 시간 칠하기" }).click();
const grid = me.getByRole("grid", { name: /내 시간 칠하기/ });
await grid.waitFor();
await grid.locator('[tabindex="0"]').focus();
await me.keyboard.press("ArrowDown");
await me.keyboard.press("Space");
await me.keyboard.press("ArrowRight");
await me.keyboard.press("Space");
// 마우스로 끌어 칠하기 (토 13~15시)
const a = grid.locator('[data-slot$="T13"]').nth(5);
const b = grid.locator('[data-slot$="T15"]').nth(5);
const ba = await a.boundingBox();
const bb = await b.boundingBox();
if (ba && bb) {
  await me.mouse.move(ba.x + ba.width / 2, ba.y + ba.height / 2);
  await me.mouse.down();
  await me.mouse.move(bb.x + bb.width / 2, bb.y + bb.height / 2, { steps: 6 });
  await me.mouse.up();
}
await me.waitForTimeout(1500);
await shot(me, "08-schedule-paint", { fullPage: true });
await me.getByRole("button", { name: "모두 겹쳐 보기" }).click();
await me.getByRole("button", { name: "이 시간으로 확정" }).first().click();
await me.getByRole("dialog").waitFor();
await shot(me, "09-schedule-confirm");
await me.getByRole("button", { name: "취소" }).click();

// 두 번째 계정(도윤): 장소 투표에 투표 → 윤서의 화면에 바로 반영되는지
await me.goto(`${BASE}/teams/t1/votes/v6`);
await me.getByRole("heading", { name: "이번 주 회의 어디서 할까?", level: 2 }).waitFor();
const doyun = await login("도윤", "/teams/t1/votes/v6");
await doyun.getByRole("heading", { name: "이번 주 회의 어디서 할까?", level: 2 }).waitFor();
await shot(doyun, "10-doyun-before");
await doyun.getByText("정문 앞 스터디카페").click();
await doyun.getByRole("button", { name: "투표하기" }).click();
await doyun.waitForTimeout(2000);
await shot(doyun, "11-doyun-after");
await me.waitForTimeout(1500);
await shot(me, "12-me-sees-result");

// 도윤이 시간을 칠하면 윤서의 일정 화면에서 미입력자가 사라진다
await doyun.goto(`${BASE}/teams/t1/schedule`);
await doyun.getByRole("button", { name: "내 시간 칠하기" }).click();
const g2 = doyun.getByRole("grid", { name: /내 시간 칠하기/ });
await g2.locator('[data-slot$="T15"]').nth(3).click();
await doyun.waitForTimeout(1500);
await me.goto(`${BASE}/teams/t1/schedule`);
await me.getByRole("grid").waitFor();
await shot(me, "13-schedule-all-in", { fullPage: true });

// 확정: 일정 + 기록 + 회의 + 기록이 한 묶음으로 저장되고 두 사람 화면 모두 확정 상태로 바뀐다
await me.getByRole("button", { name: "이 시간으로 확정" }).first().click();
await me.getByRole("dialog").getByRole("button", { name: "확정" }).click();
await me.getByText(/로 확정했어요$/).first().waitFor();
await shot(me, "14-schedule-confirmed", { fullPage: true });
await doyun.goto(`${BASE}/teams/t1/schedule`);
await doyun.getByRole("link", { name: "회의록 보기" }).waitFor();
console.log("doyun sees confirmed schedule");

await browser.close();
if (errors.length) {
  console.log("\n--- errors ---");
  for (const e of errors) console.log(e);
}
