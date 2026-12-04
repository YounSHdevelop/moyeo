// 두 계정 실시간 점검: 민지(팀장)와 도윤이 같은 팀 보드 · 회의록을 동시에 연다.
// 사용: node scripts/flow-tasks.mjs [기본 주소]  (예시 데이터를 방금 넣은 상태에서)  결과: docs/screens/tasks-5x-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3201";
const OUT = "docs/screens";
const errors = [];
const browser = await chromium.launch({ channel: "chrome" });

async function open(name) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  await page.clock.setFixedTime(new Date("2026-11-26T14:30:00+09:00"));
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`[${name} console] ${m.text()}`));
  await page.goto(`${BASE}/login?next=${encodeURIComponent("/teams/t1/tasks")}`);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.pathname === "/teams/t1/tasks");
  await page.getByText("발표 자료 디자인").first().waitFor();
  return page;
}
const col = (page, name) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });
const check = (ok, msg) => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) process.exitCode = 1;
};

const minji = await open("민지");
const doyun = await open("도윤");

// 1) 민지가 도윤에게 배정해 만든다 → 도윤 화면에 새로고침 없이 나타난다
await minji.getByRole("button", { name: "할 일 추가" }).first().click();
await minji.getByLabel("제목").fill("시연 영상 편집");
await minji.locator("#new-task-assignee").selectOption({ label: "도윤" });
await minji.getByRole("button", { name: "만들기" }).click();
await minji.getByRole("dialog").waitFor({ state: "detached" });
const newCardA = col(minji, "할 일").locator("article, li, div").filter({ hasText: "시연 영상 편집" }).first();
await newCardA.waitFor();
check(await col(minji, "할 일").getByText("시연 영상 편집").isVisible(), "민지: 새 카드가 '할 일' 열에 보임");
await col(doyun, "할 일").getByText("시연 영상 편집").waitFor({ timeout: 10000 });
check(true, "도윤: 새로고침 없이 새 카드가 나타남(실시간)");
await doyun.screenshot({ path: `${OUT}/tasks-50-doyun-realtime.png` });

// 2) 도윤이 수락 → 민지 화면의 '수락 대기'가 사라진다
await doyun.getByRole("link", { name: "시연 영상 편집" }).click();
await doyun.getByRole("button", { name: "수락", exact: true }).click();
await doyun.getByText(/수락함/).first().waitFor();
await minji.getByRole("link", { name: "시연 영상 편집" }).click();
await minji.getByText(/수락함/).first().waitFor({ timeout: 10000 });
check(true, "민지: 도윤의 수락이 패널에 바로 반영");
await minji.screenshot({ path: `${OUT}/tasks-51-minji-sees-accept.png` });

// 3) 드래그: 민지가 'DB 구조 문서화'를 '진행 중' 열로
const card = minji.getByRole("link", { name: "DB 구조 문서화" });
const from = await card.boundingBox();
const to = await col(minji, "진행 중").boundingBox();
await minji.mouse.move(from.x + 40, from.y + 30);
await minji.mouse.down();
await minji.mouse.move(from.x + 60, from.y + 40, { steps: 5 });
await minji.mouse.move(to.x + to.width / 2, to.y + 120, { steps: 15 });
await minji.screenshot({ path: `${OUT}/tasks-52-dragging.png` });
await minji.mouse.up();
await col(minji, "진행 중").getByText("DB 구조 문서화").waitFor({ timeout: 5000 });
check(true, "민지: 드래그로 '진행 중'으로 옮김");
await col(doyun, "진행 중").getByText("DB 구조 문서화").waitFor({ timeout: 10000 });
check(true, "도윤: 옮긴 결과가 실시간 반영");

// 4) 드래그 대안: 키보드로 메뉴 열고 '완료로'
await minji.getByRole("button", { name: '"DB 구조 문서화" 메뉴' }).focus();
await minji.keyboard.press("Enter");
await minji.getByRole("menuitem", { name: "완료로" }).waitFor();
await minji.keyboard.press("ArrowDown");
const focused = await minji.evaluate(() => document.activeElement?.textContent ?? "");
if (!focused.includes("완료로")) await minji.getByRole("menuitem", { name: "완료로" }).focus();
await minji.keyboard.press("Enter");
await col(minji, "완료").getByText("DB 구조 문서화").waitFor({ timeout: 5000 });
check(true, "민지: 키보드 메뉴로 '완료'로 옮김");
await minji.screenshot({ path: `${OUT}/tasks-53-menu-moved.png` });

// 5) 의견: 도윤이 k7에 의견 → 민지 패널에 실시간
await doyun.goto(`${BASE}/teams/t1/tasks/k7`);
await doyun.getByLabel("의견 쓰기").fill("표지에 팀 이름도 넣어 주세요.");
await doyun.getByRole("button", { name: "등록" }).click();
await minji.goto(`${BASE}/teams/t1/tasks/k7`);
await minji.getByText("표지에 팀 이름도 넣어 주세요.").waitFor({ timeout: 10000 });
check(true, "민지: 도윤의 의견이 보임");

// 6) 메모 충돌: 둘이 4차 회의 메모를 동시에 고치고 도윤이 먼저 저장
await minji.goto(`${BASE}/teams/t1/meetings/m4`);
await doyun.goto(`${BASE}/teams/t1/meetings/m4`);
await minji.getByRole("textbox", { name: "메모" }).waitFor();
await doyun.getByRole("textbox", { name: "메모" }).waitFor();
await minji.getByRole("textbox", { name: "메모" }).fill("· 민지가 고친 메모");
await doyun.getByRole("textbox", { name: "메모" }).fill("· 도윤이 고친 메모");
await doyun.getByRole("button", { name: "메모 저장" }).click();
await doyun.getByText("저장됨").waitFor();
await minji.getByRole("button", { name: "메모 저장" }).click();
await minji.getByText(/먼저 수정했어요/).waitFor({ timeout: 10000 });
check((await minji.getByRole("textbox", { name: "메모" }).inputValue()) === "· 민지가 고친 메모", "민지: 충돌 안내 + 내 글은 그대로(덮어쓰지 않음)");
await minji.screenshot({ path: `${OUT}/tasks-54-notes-conflict.png` });
await minji.getByRole("button", { name: "최신 내용 불러오기" }).click();
check((await minji.getByRole("textbox", { name: "메모" }).inputValue()) === "· 도윤이 고친 메모", "민지: 최신 내용 불러오기");

// 7) 결정 사항 → 할 일
await minji.getByRole("button", { name: "할 일로 만들기" }).click();
await minji.getByRole("link", { name: /연결됨 · "시연 영상 녹화"/ }).waitFor({ timeout: 10000 });
check(true, "민지: '시연 영상 녹화' → 할 일, 연결됨 표시");
await minji.screenshot({ path: `${OUT}/tasks-55-decision-linked.png`, fullPage: true });
await doyun.goto(`${BASE}/teams/t1/tasks`);
await col(doyun, "할 일").getByText("시연 영상 녹화").waitFor({ timeout: 10000 });
check(true, "도윤: 보드 '할 일' 열에 결정 사항 카드");

await browser.close();
if (errors.length) {
  console.log("--- 브라우저 오류 ---");
  for (const e of errors) console.log(e);
}
