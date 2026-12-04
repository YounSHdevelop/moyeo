// 보안 수정 뒤 두 계정 점검: 쓰기가 서버 API로 바뀐 뒤에도 화면이 그대로 동작하는지 (민지 · 도윤, Chrome).
// 할 일 만들기 · 수락 · 이동 · 완료 되돌리기(이유 창) · 남의 카드 이동 거부 · 의견 · 회의 참석 · 가능한 시간 칠하기 · 확정.
// 사용: node scripts/flow-security.mjs [기본 주소]   (dev 서버 + 에뮬레이터)   결과: docs/screens/sec-*.png
import { chromium } from "@playwright/test";

const BASE = process.argv[2] ?? "http://localhost:3501";
const OUT = "docs/screens";
const errors = [];
const check = (ok, msg) => {
  console.log(ok ? "OK  " : "FAIL", msg);
  if (!ok) process.exitCode = 1;
};

const seed = await fetch(`${BASE}/api/dev/seed`, { method: "POST" });
if (!seed.ok) throw new Error(`seed ${seed.status} ${await seed.text()}`);

const browser = await chromium.launch({ channel: "chrome" });

async function open(name, path) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: "ko-KR", timezoneId: "Asia/Seoul" });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    if (/Content Security Policy|Refused to/.test(t)) errors.push(`[${name} CSP] ${t}`);
    else errors.push(`[${name} console] ${t}`);
  });
  page.on("response", (r) => {
    if (r.status() >= 400 && r.url().includes("/api/")) errors.push(`[${name} ${r.status()}] ${r.request().method()} ${new URL(r.url()).pathname}`);
  });
  await page.goto(`${BASE}/login?next=${encodeURIComponent(path)}`);
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await page.waitForURL((u) => u.pathname === path);
  return page;
}
const col = (page, name) => page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: new RegExp(`^${name}`) }) });
const menuMove = async (page, title, to) => {
  await page.getByRole("button", { name: `"${title}" 메뉴` }).click();
  await page.getByRole("menuitem", { name: to }).click();
};

const minji = await open("민지", "/teams/t1/tasks");
const doyun = await open("도윤", "/teams/t1/tasks");
await minji.getByText("발표 자료 디자인").first().waitFor();
await doyun.getByText("발표 자료 디자인").first().waitFor();

// 1) 민지가 도윤에게 배정해 만든다(서버 API) → 도윤 화면에 실시간 → 도윤 수락
await minji.getByRole("button", { name: "할 일 추가" }).first().click();
await minji.getByLabel("제목").fill("시연 영상 편집");
await minji.locator("#new-task-assignee").selectOption({ label: "도윤" });
await minji.getByRole("button", { name: "만들기" }).click();
await minji.getByRole("dialog").waitFor({ state: "detached" });
await col(minji, "할 일").getByText("시연 영상 편집").waitFor({ timeout: 5000 });
check(true, "민지: 새 카드가 바로 보임(낙관적 반영 → 서버 저장)");
await col(doyun, "할 일").getByText("시연 영상 편집").waitFor({ timeout: 10000 });
check(true, "도윤: 새로고침 없이 새 카드가 나타남");
await doyun.getByRole("link", { name: "시연 영상 편집" }).click();
await doyun.getByRole("button", { name: "수락", exact: true }).click();
await doyun.getByText(/수락함/).first().waitFor({ timeout: 10000 });
check(true, "도윤: 수락(서버 API) 반영");
await doyun.screenshot({ path: `${OUT}/sec-01-accept.png` });

// 2) 민지가 자기 카드(DB 구조 문서화)를 진행 중 → 완료 → 다시 진행 중(이유 창)
await menuMove(minji, "DB 구조 문서화", "진행 중으로");
await col(minji, "진행 중").getByText("DB 구조 문서화").waitFor({ timeout: 5000 });
await menuMove(minji, "DB 구조 문서화", "완료로");
await col(minji, "완료").getByText("DB 구조 문서화").waitFor({ timeout: 5000 });
check(true, "민지: 내 카드를 완료로");
await col(doyun, "완료").getByText("DB 구조 문서화").waitFor({ timeout: 10000 });
check(true, "도윤: 완료가 실시간 반영");
await minji.waitForTimeout(800);
await menuMove(minji, "DB 구조 문서화", "진행 중으로");
const reopen = minji.getByRole("dialog", { name: "완료를 취소할까요?" });
await reopen.waitFor({ timeout: 5000 });
check(true, "민지: 완료에서 되돌리면 이유 창이 뜬다");
await reopen.getByRole("button", { name: "되돌리기" }).click();
check(await reopen.getByText("완료에서 되돌리는 이유를 적어 주세요.").isVisible(), "민지: 이유 없이 되돌리기 → 안내");
await reopen.getByLabel("되돌리는 이유").fill("검토에서 표 이름을 고쳐야 해요");
await minji.screenshot({ path: `${OUT}/sec-02-reopen-reason.png` });
await reopen.getByRole("button", { name: "되돌리기" }).click();
await col(minji, "진행 중").getByText("DB 구조 문서화").waitFor({ timeout: 5000 });
check(true, "민지: 이유를 적고 진행 중으로 되돌림");

// 3) 도윤이 남(하은)의 카드를 옮기려 하면 안내만, 카드는 그대로
await menuMove(doyun, "발표 자료 디자인", "완료로");
await doyun.getByText("담당자가 정해진 할 일은 담당자만 옮길 수 있어요.").first().waitFor({ timeout: 5000 });
check(await col(doyun, "진행 중").getByText("발표 자료 디자인").isVisible(), "도윤: 하은의 카드는 옮겨지지 않고 안내");
await doyun.screenshot({ path: `${OUT}/sec-03-move-denied.png` });

// 4) 의견: 도윤이 k7에 의견 → 민지 패널에 실시간
await doyun.goto(`${BASE}/teams/t1/tasks/k7`);
await doyun.getByLabel("의견 쓰기").fill("표지에 팀 이름도 넣어 주세요.");
await doyun.getByRole("button", { name: "등록" }).click();
await doyun.getByText("표지에 팀 이름도 넣어 주세요.").waitFor({ timeout: 5000 });
await minji.goto(`${BASE}/teams/t1/tasks/k7`);
await minji.getByText("표지에 팀 이름도 넣어 주세요.").waitFor({ timeout: 10000 });
check(true, "민지: 도윤의 의견이 보임");
await minji.screenshot({ path: `${OUT}/sec-04-comment.png` });

// 5) 회의: 민지가 방금 시작한 회의를 만들고 참석 체크 → 도윤 화면에 반영
await minji.goto(`${BASE}/teams/t1/meetings`);
await minji.getByRole("button", { name: "회의 추가" }).click();
await minji.locator("#new-meeting-title").fill("5차 회의 · 점검");
await minji.locator("#new-meeting-date").fill("2026-11-26");
await minji.locator("#new-meeting-startTime").fill("14:00");
await minji.getByRole("button", { name: "만들기" }).click();
await minji.getByRole("heading", { name: "5차 회의 · 점검" }).first().waitFor({ timeout: 10000 });
check(true, "민지: 회의 만들기(서버 API)");
const meetingUrl = minji.url();
await minji.getByRole("radiogroup", { name: "도윤 참석 여부" }).getByText("참석").click();
await minji.getByRole("radiogroup", { name: "민지 참석 여부" }).getByText("참석").click();
await doyun.goto(meetingUrl);
await doyun.getByRole("radiogroup", { name: "도윤 참석 여부" }).waitFor({ timeout: 10000 });
await doyun.waitForFunction(() => /2\/\d/.test(document.querySelector("#att-h")?.textContent ?? ""), null, { timeout: 10000 });
check(
  await doyun.getByRole("radiogroup", { name: "도윤 참석 여부" }).getByRole("radio", { name: "참석" }).isChecked(),
  "도윤: 민지가 체크한 내 참석이 보임",
);
await doyun.screenshot({ path: `${OUT}/sec-05-attendance.png` });

// 6) 일정: 도윤이 가능한 시간 칠하기 → 민지가 겹쳐 보고 확정 → 회의가 생김
await doyun.goto(`${BASE}/teams/t1/schedule`);
await doyun.getByRole("button", { name: "내 시간 칠하기" }).click();
const grid = doyun.getByRole("grid").first();
await grid.waitFor({ timeout: 10000 });
const cells = grid.locator("[data-slot]");
const target = cells.nth(40);
const box = await target.boundingBox();
const end = await cells.nth(40 + 7 * 2).boundingBox();
await doyun.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
await doyun.mouse.down();
await doyun.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 8 });
await doyun.mouse.up();
await doyun.waitForTimeout(1500);
check((await grid.locator('[aria-label$="· 가능"]').count()) > 0, "도윤: 내 시간 칠하기(서버 저장)");
await doyun.screenshot({ path: `${OUT}/sec-06-paint.png` });

await minji.goto(`${BASE}/teams/t1/schedule`);
await minji.getByRole("button", { name: "모두 겹쳐 보기" }).click().catch(() => undefined);
await minji.getByRole("button", { name: "이 시간으로 확정" }).first().click();
await minji.getByRole("dialog", { name: "이 시간으로 확정할까요?" }).getByRole("button", { name: "확정" }).click();
await minji.getByText(/확정했어요/).first().waitFor({ timeout: 10000 });
check(true, "민지: 일정 확정(서버 API) → 회의 만들어짐");
await minji.screenshot({ path: `${OUT}/sec-07-confirmed.png` });

await browser.close();
const csp = errors.filter((e) => e.includes("CSP"));
check(csp.length === 0, `CSP 위반 없음 (${csp.length})`);
if (errors.length) {
  console.log("--- 브라우저 오류 ---");
  for (const e of errors) console.log(e);
}
